//! Files between the phone and a session (`files_v1`): documents the owner
//! sends to the agent, and documents the agent made, for the phone to keep.
//! They travel in pieces, so neither side holds a large frame and the phone
//! can show how far it is. The contract: docs/mobile/files.md.
//!
//! What the phone may read is narrow: a file in the session's workspace, or
//! one this session's agent wrote; never keys or credentials. Names that an
//! agent's text carries are only looked up on local drives: asking for a
//! network path would already hand the PC's login to that host.

use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};

use super::{blocking, transcript, Request};
use crate::domains::session::sessions;
use crate::domains::workspace::files::plain_path;
use crate::infra::platform::refused;

const MAX_SEND: u64 = 25 * 1024 * 1024;
const MAX_FETCH: u64 = 200 * 1024 * 1024;
/// One piece, before base64.
const PIECE: usize = 384 * 1024;
/// How the phone names a file it sent, in the message.
const MARKER: &str = "File terlampir dari HP: \"";

/// Documents: a card in the chat as soon as a reply names one that exists.
const DOCUMENTS: &[&str] = &["doc", "docx", "odt", "rtf", "pdf", "xls", "xlsx", "ods", "csv", "tsv", "ppt", "pptx", "odp", "epub", "zip"];
/// What an agent hands over but never needs from the phone: an app to install, a recording.
const RESULTS: &[&str] = &["apk", "mp4"];
/// Text an agent also reads and names all day: a card only when it wrote it.
const NOTES: &[&str] = &["md", "markdown", "txt", "html"];
/// Also welcome from the phone: data, settings and source as text. Nothing that Windows itself runs when opened.
const TEXT: &[&str] = &["htm", "log", "json", "jsonl", "xml", "yaml", "yml", "toml", "ini", "sql", "css", "ts", "tsx", "jsx", "py", "rs", "dart", "kt", "java", "go", "c", "h", "cpp", "php", "rb", "svg", "ics", "vcf", "srt"];
const PICTURES: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp", "heic"];

pub async fn route(kind: &str, req: &Request) -> Option<Vec<Value>> {
    let (id, body, request_id) = (req.id.clone(), req.body.clone(), req.request_id.clone());
    let work: fn(&str, &Value) -> Result<Value, String> = match kind {
        "file_put" => put,
        "file_get" => get,
        "file_list" => list,
        _ => return None,
    };
    let kind = kind.to_owned();
    Some(vec![blocking(&req.request_id, move || {
        let mut reply = work(&id, &body)?;
        reply["type"] = json!(kind);
        reply["request_id"] = json!(request_id);
        Ok(reply)
    }).await])
}

fn extension(name: &str) -> String {
    Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or_default().to_lowercase()
}

// ---------------------------------------------------------------- phone → PC

struct Upload {
    session: String,
    part: PathBuf,
    target: PathBuf,
    size: u64,
    got: u64,
    touched: Instant,
}

static UPLOADS: Mutex<Option<HashMap<String, Upload>>> = Mutex::new(None);
const MAX_UPLOADS: usize = 8;
/// A phone that went away leaves its piece behind this long.
const ABANDONED: Duration = Duration::from_secs(600);

/// A piece of a file. The first carries `name` and `size` and gets the key
/// for the next ones; the last answers with the `path` the agent is told.
fn put(id: &str, r: &Value) -> Result<Value, String> {
    let mut guard = UPLOADS.lock().map_err(|e| e.to_string())?;
    let all = guard.get_or_insert_with(HashMap::new);
    all.retain(|_, u| {
        let keep = u.touched.elapsed() < ABANDONED;
        if !keep { let _ = std::fs::remove_file(&u.part); }
        keep
    });
    let key = r["upload"].as_str().unwrap_or_default().to_owned();
    if r["cancel"] == true {
        if all.get(&key).is_some_and(|u| u.session == id) {
            if let Some(u) = all.remove(&key) { let _ = std::fs::remove_file(u.part); }
        }
        return Ok(json!({ "cancelled": true }));
    }
    let session = sessions::get(id).ok_or("Sesi tidak ditemukan.")?;
    if !session.alive { return Err("Sesi tidak berjalan.".into()); }
    let data = r["data"].as_str().unwrap_or_default();
    if data.len() > PIECE.div_ceil(3) * 4 { return Err("Potongan file terlalu besar.".into()); }
    let bytes = STANDARD.decode(data).map_err(|_| "Data file tidak valid.")?;
    let key = if key.is_empty() {
        if all.len() >= MAX_UPLOADS { return Err("Terlalu banyak file sedang dikirim. Tunggu sebentar.".into()); }
        let (key, upload) = begin(id, Path::new(&session.cwd), r["name"].as_str().unwrap_or_default(), r["size"].as_u64().unwrap_or(0))?;
        all.insert(key.clone(), upload);
        key
    } else { key };
    let upload = all.get_mut(&key).filter(|u| u.session == id).ok_or("Pengiriman file terputus. Kirim ulang.")?;
    match append(upload, r["offset"].as_u64().unwrap_or(0), &bytes) {
        Ok(false) => Ok(json!({ "upload": key, "got": upload.got })),
        Ok(true) => {
            let done = json!({ "upload": key, "got": upload.got, "path": upload.target.to_string_lossy() });
            all.remove(&key);
            Ok(done)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&upload.part);
            all.remove(&key);
            Err(e)
        }
    }
}

fn begin(id: &str, cwd: &Path, name: &str, size: u64) -> Result<(String, Upload), String> {
    let name = safe_name(name).ok_or("Jenis file ini tidak bisa dikirim ke agen.")?;
    if size == 0 { return Err("File kosong.".into()); }
    if size > MAX_SEND { return Err("Ukuran file maksimal 25 MB.".into()); }
    let folder = cwd.join(".jarwo").join("attachments");
    std::fs::create_dir_all(&folder).map_err(|e| format!("Folder lampiran tidak bisa dibuat: {e}"))?;
    let key = format!("{:016x}", rand::random::<u64>());
    let mut at = crate::helpers::time::now_ms();
    while folder.join(format!("{at}-{name}")).exists() { at += 1; }
    let target = folder.join(format!("{at}-{name}"));
    let part = folder.join(format!("{key}.part"));
    std::fs::File::create_new(&part).map_err(|e| format!("File tidak bisa disimpan: {e}"))?;
    Ok((key, Upload { session: id.into(), part, target, size, got: 0, touched: Instant::now() }))
}

/// True once the file is whole and stands under its own name.
fn append(u: &mut Upload, offset: u64, bytes: &[u8]) -> Result<bool, String> {
    if offset != u.got || bytes.is_empty() || u.got + bytes.len() as u64 > u.size {
        return Err("Pengiriman file terputus. Kirim ulang.".into());
    }
    let mut file = std::fs::OpenOptions::new().append(true).open(&u.part).map_err(|e| format!("File tidak bisa disimpan: {e}"))?;
    file.write_all(bytes).map_err(|e| format!("File tidak bisa disimpan: {e}"))?;
    drop(file);
    u.got += bytes.len() as u64;
    u.touched = Instant::now();
    if u.got < u.size { return Ok(false); }
    std::fs::rename(&u.part, &u.target).map_err(|e| format!("File tidak bisa disimpan: {e}"))?;
    Ok(true)
}

/// The owner's name for the file, as one part of a path that can stand
/// between quotes in the message; None for a kind that is not accepted.
fn safe_name(name: &str) -> Option<String> {
    let name = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let ext = extension(name);
    if ![DOCUMENTS, NOTES, TEXT, PICTURES].iter().any(|kinds| kinds.contains(&ext.as_str())) { return None; }
    let stem = name[..name.len() - ext.len() - 1].chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.' | '(' | ')') { c } else { '_' })
        .take(80).collect::<String>();
    let stem = stem.trim_matches([' ', '.']);
    Some(format!("{}.{ext}", if stem.is_empty() { "file-hp" } else { stem }))
}

// ---------------------------------------------------------------- PC → phone

/// Where a session's files may come from.
struct Reach {
    cwd: PathBuf,
    folders: Vec<PathBuf>,
    /// What its agent wrote, also outside the workspace.
    written: HashSet<PathBuf>,
}

impl Reach {
    fn of(id: &str, items: &[Value]) -> Option<Self> {
        let cwd = PathBuf::from(sessions::get(id)?.cwd);
        let root = crate::domains::design::tool::session_root(&json!({ "jarwo_terminal": id })).ok().map(|(_, root)| root);
        Some(Self::new(cwd, root, items))
    }

    fn new(cwd: PathBuf, root: Option<PathBuf>, items: &[Value]) -> Self {
        let folders = [Some(cwd.clone()), root].into_iter().flatten().filter_map(|p| p.canonicalize().ok()).collect();
        let mut reach = Self { cwd, folders, written: HashSet::new() };
        reach.written = items.iter().filter_map(transcript::written_path).filter_map(|p| reach.find(&p)).collect();
        reach
    }

    /// An existing file on a local drive.
    fn find(&self, path: &str) -> Option<PathBuf> {
        let full = self.cwd.join(local(path)?).canonicalize().ok()?;
        full.is_file().then_some(full)
    }

    fn open(&self, path: &str) -> Option<PathBuf> {
        let full = self.find(path)?;
        let known = self.folders.iter().any(|f| full.starts_with(f)) || self.written.contains(&full);
        (known && !refused(&full)).then_some(full)
    }
}

/// `path` as it may be looked up: no other computer, device or stream.
fn local(path: &str) -> Option<&str> {
    let path = path.trim();
    let bytes = path.as_bytes();
    // `/D:/x`, as a link writes it.
    let path = if cfg!(windows) && matches!(bytes, [b'/', d, b':', b'/' | b'\\', ..] if d.is_ascii_alphabetic()) { &path[1..] } else { path };
    let bytes = path.as_bytes();
    if path.is_empty() || path.contains(['\0', '\n', '\r']) || matches!(bytes, [b'/' | b'\\', b'/' | b'\\', ..]) { return None; }
    let rest = if matches!(bytes, [d, b':', b'/' | b'\\', ..] if d.is_ascii_alphabetic()) { &path[2..] } else { path };
    (!cfg!(windows) || !rest.contains(':')).then_some(path)
}

/// Files outside the workspace this session was already found to have
/// written: the conversation is not read again for every piece.
static GRANTED: Mutex<Option<HashSet<(String, PathBuf)>>> = Mutex::new(None);

fn readable(id: &str, path: &str) -> Result<PathBuf, String> {
    const GONE: &str = "File tidak ada lagi di PC, atau di luar workspace sesi.";
    let reach = Reach::of(id, &[]).ok_or("Sesi tidak ditemukan.")?;
    if let Some(full) = reach.open(path) { return Ok(full); }
    let full = reach.find(path).filter(|f| !refused(f)).ok_or(GONE)?;
    let entry = (id.to_owned(), full.clone());
    if GRANTED.lock().is_ok_and(|g| g.as_ref().is_some_and(|g| g.contains(&entry))) { return Ok(full); }
    let conversation = transcript::reply(id, "", "");
    let items = conversation["items"].as_array().cloned().unwrap_or_default();
    Reach::of(id, &items).and_then(|r| r.open(path)).ok_or(GONE)?;
    if let Ok(mut guard) = GRANTED.lock() {
        let granted = guard.get_or_insert_with(HashSet::new);
        if granted.len() >= 256 { granted.clear(); }
        granted.insert(entry);
    }
    Ok(full)
}

/// A piece of a file from `offset`. `stamp` is the version of the first
/// piece: a file saved anew in between is refused, never mixed.
fn get(id: &str, r: &Value) -> Result<Value, String> {
    piece(&readable(id, r["path"].as_str().unwrap_or_default())?, r["offset"].as_u64().unwrap_or(0), r["stamp"].as_str().unwrap_or_default())
}

fn piece(full: &Path, offset: u64, stamp: &str) -> Result<Value, String> {
    let unreadable = |e: std::io::Error| format!("File tidak bisa dibaca: {e}");
    let mut file = std::fs::File::open(full).map_err(unreadable)?;
    let meta = file.metadata().map_err(unreadable)?;
    if meta.len() > MAX_FETCH { return Err("File lebih dari 200 MB. Ambil di PC.".into()); }
    let now = format!("{}-{}", modified(&meta), meta.len());
    if !stamp.is_empty() && stamp != now { return Err("File berubah saat diunduh. Coba lagi.".into()); }
    if offset > meta.len() { return Err("Potongan file tidak ada.".into()); }
    file.seek(SeekFrom::Start(offset)).map_err(unreadable)?;
    let mut bytes = Vec::with_capacity(PIECE);
    file.take(PIECE as u64).read_to_end(&mut bytes).map_err(unreadable)?;
    Ok(json!({ "offset": offset, "size": meta.len(), "stamp": now, "data": STANDARD.encode(bytes) }))
}

fn modified(meta: &std::fs::Metadata) -> u64 {
    meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)
}

fn describe(full: &Path) -> Option<Value> {
    let meta = full.metadata().ok()?;
    let name = full.file_name()?.to_string_lossy().into_owned();
    // Files from the phone carry the time they came in front of their name.
    let sent = uploaded(full);
    let shown = match name.split_once('-') {
        Some((at, rest)) if sent && at.len() > 9 && at.bytes().all(|b| b.is_ascii_digit()) => rest.to_owned(),
        _ => name,
    };
    let at = modified(&meta);
    Some(json!({ "path": plain_path(&full.to_string_lossy()), "name": shown, "size": meta.len(), "at": at, "stamp": format!("{at}-{}", meta.len()) }))
}

/// `{ agent: [...], sent: [...] }`, newest first.
fn list(id: &str, _: &Value) -> Result<Value, String> {
    sessions::get(id).ok_or("Sesi tidak ditemukan.")?;
    let conversation = transcript::reply(id, "", "");
    let items = conversation["items"].as_array().cloned().unwrap_or_default();
    let reach = Reach::of(id, &items).ok_or("Sesi tidak ditemukan.")?;
    Ok(shelves(&reach, &items))
}

fn shelves(reach: &Reach, items: &[Value]) -> Value {
    let of = |kind: &str| -> Vec<Value> {
        items.iter().filter(|i| i["k"] == kind).filter_map(|i| i["files"].as_array()).flatten().cloned().collect()
    };
    let mut agent = of("agent");
    agent.extend(reach.written.iter().filter(|p| is_document(p, true) && !refused(p)).filter_map(|p| describe(p)));
    // A file the agent made and the owner used again stays with the agent's.
    let mut sent = of("user");
    agent.extend(sent.extract_if(.., |f| !uploaded(Path::new(f["path"].as_str().unwrap_or_default()))));
    let mut seen: HashSet<String> = sent.iter().map(key).collect();
    agent.retain(|f| seen.insert(key(f)));
    seen.clear();
    sent.retain(|f| seen.insert(key(f)));
    for shelf in [&mut agent, &mut sent] {
        shelf.sort_by_key(|f| std::cmp::Reverse(f["at"].as_u64()));
        shelf.truncate(200);
    }
    json!({ "agent": agent, "sent": sent })
}

fn uploaded(path: &Path) -> bool {
    path.parent().is_some_and(|p| p.ends_with(".jarwo/attachments"))
}

fn key(file: &Value) -> String {
    file["path"].as_str().unwrap_or_default().to_lowercase()
}

fn is_document(path: &Path, notes: bool) -> bool {
    let ext = extension(&path.to_string_lossy());
    DOCUMENTS.contains(&ext.as_str()) || RESULTS.contains(&ext.as_str()) || notes && NOTES.contains(&ext.as_str())
}

/// At most this many files under one message.
const MAX_CARDS: usize = 6;

/// `files` on the messages of a conversation: what the owner sent with one,
/// and the documents a reply names, once per turn at its last mention.
pub fn attach(id: &str, items: &mut [Value]) {
    if let Some(reach) = Reach::of(id, items) { attach_with(&reach, items); }
}

fn attach_with(reach: &Reach, items: &mut [Value]) {
    let mut turn: HashSet<PathBuf> = HashSet::new();
    for item in items.iter_mut().rev() {
        let text = item["text"].as_str().unwrap_or_default();
        let mut files = Vec::new();
        if item["k"] == "user" {
            turn.clear();
            files.extend(sent(text).iter().filter_map(|p| describe(&reach.open(p)?)));
        } else if item["k"] == "agent" {
            for full in mentioned(text).iter().filter_map(|p| reach.open(p)) {
                if files.len() < MAX_CARDS && is_document(&full, reach.written.contains(&full)) && turn.insert(full.clone()) {
                    files.extend(describe(&full));
                }
            }
        }
        if !files.is_empty() { item["files"] = json!(files); }
    }
}

fn sent(text: &str) -> Vec<&str> {
    text.split(MARKER).skip(1).filter_map(|rest| rest.split('"').next()).collect()
}

/// What in a reply could be the name of a document: in code, bold, quotes or
/// a link (these may hold spaces), or a plain word.
fn mentioned(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut take = |raw: &str| {
        let raw = raw.trim_start_matches(['(', '[', '<', '"', '\'', '`', '*', '_']).trim_end_matches([')', ']', '>', '"', '\'', '`', '*', '_', '.', ',', ';', ':', '!', '?']);
        let raw = raw.strip_prefix("file:///").unwrap_or(raw).replace("%20", " ");
        if raw.len() <= 400 && !raw.contains("://") && !raw.contains(['*', '?', '|', '<', '>', '"']) && is_document(Path::new(&raw), true) && !out.contains(&raw) {
            out.push(raw);
        }
    };
    for line in text.lines() {
        for mark in ["`", "**", "\""] {
            line.split(mark).skip(1).step_by(2).for_each(&mut take);
        }
        line.split("](").skip(1).filter_map(|rest| rest.split(')').next()).for_each(&mut take);
        line.split_whitespace().for_each(&mut take);
    }
    out.sort_by_key(|name| text.find(name.as_str()).unwrap_or(usize::MAX));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir().join(format!("jarwo-files-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            std::fs::create_dir_all(root.join("ws/out")).unwrap();
            Self(root)
        }
        fn put(&self, name: &str, text: &str) -> String {
            let path = self.0.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, text).unwrap();
            path.to_string_lossy().into_owned()
        }
        fn reach(&self, items: &[Value]) -> Reach { Reach::new(self.0.join("ws"), None, items) }
    }

    impl Drop for Folder {
        fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); }
    }

    fn names(item: &Value) -> Vec<&str> {
        item["files"].as_array().into_iter().flatten().filter_map(|f| f["name"].as_str()).collect()
    }

    #[test]
    fn a_file_arrives_whole_from_its_pieces() {
        let f = Folder::new("put");
        let (_, mut u) = begin("s", &f.0.join("ws"), "Data toko.xlsx", 6).unwrap();
        assert!(!append(&mut u, 0, b"abc").unwrap());
        assert!(!u.target.exists());
        assert!(append(&mut u, 2, b"xyz").is_err(), "a piece out of place");
        assert!(append(&mut u, 3, b"defg").is_err(), "more than was announced");
        assert!(append(&mut u, 3, b"def").unwrap());
        assert_eq!(std::fs::read(&u.target).unwrap(), b"abcdef");
        assert!(!u.part.exists());
        assert_eq!(describe(&u.target).unwrap()["name"], "Data toko.xlsx");
    }

    #[test]
    fn only_documents_and_text_within_the_limit_come_in() {
        let f = Folder::new("kinds");
        let ws = f.0.join("ws");
        for bad in ["setup.exe", "a.bat", "x.ps1", "run.sh", "noext", "a.lnk", "a.docx.js", "a.apk"] { assert!(begin("s", &ws, bad, 5).is_err(), "{bad}"); }
        assert!(begin("s", &ws, "a.pdf", 0).is_err());
        assert!(begin("s", &ws, "a.pdf", MAX_SEND + 1).is_err());
        assert_eq!(safe_name(r#"..\..\a"b: c.MD"#).unwrap(), "a_b_ c.md");
        assert_eq!(safe_name("Laporan é (1).docx").unwrap(), "Laporan é (1).docx");
        assert_eq!(safe_name(".pdf"), None);
        assert_eq!(safe_name("...pdf").unwrap(), "file-hp.pdf");
    }

    #[test]
    fn pieces_make_the_same_file_and_a_change_is_noticed() {
        let f = Folder::new("get");
        let text = "0123456789".repeat(50_000);
        let path = PathBuf::from(f.put("ws/besar.csv", &text));
        let first = piece(&path, 0, "").unwrap();
        let mut whole = STANDARD.decode(first["data"].as_str().unwrap()).unwrap();
        assert_eq!(whole.len(), PIECE);
        let stamp = first["stamp"].as_str().unwrap();
        let second = piece(&path, PIECE as u64, stamp).unwrap();
        whole.extend(STANDARD.decode(second["data"].as_str().unwrap()).unwrap());
        assert_eq!(whole, text.as_bytes());
        std::fs::write(&path, "baru").unwrap();
        assert!(piece(&path, 0, stamp).is_err());
    }

    #[test]
    fn the_phone_reads_the_workspace_and_what_the_agent_wrote_only() {
        let f = Folder::new("reach");
        f.put("ws/out/a.docx", "a");
        f.put("ws/.env", "KEY=1");
        let other = f.put("lain/rahasia.docx", "r");
        let made = f.put("lain/buatan.docx", "b");
        let wrote = json!({ "k": "tool", "name": "Write", "text": json!({ "file_path": made }).to_string() });
        let read = json!({ "k": "tool", "name": "Read", "text": json!({ "file_path": other }).to_string() });
        let reach = f.reach(&[wrote, read]);
        assert!(reach.open("out/a.docx").is_some());
        assert!(reach.open(&made).is_some());
        assert!(reach.open(&other).is_none());
        assert!(reach.open("../lain/rahasia.docx").is_none());
        assert!(reach.open(".env").is_none());
        assert!(reach.open("out").is_none(), "a folder");
    }

    #[test]
    fn other_computers_are_never_asked() {
        for bad in [r"\\host\share\a.docx", "//host/share/a.docx", r"\\?\C:\a.docx", r"\\.\pipe\a.docx", "/\\host\\a.docx", "", "a\nb.docx"] { assert!(local(bad).is_none(), "{bad}"); }
        #[cfg(windows)]
        {
            assert!(local(r"C:\a.docx:stream").is_none() && local("a.docx:x").is_none());
            assert_eq!(local("/D:/a b.docx"), Some("D:/a b.docx"));
        }
    }

    #[test]
    fn documents_named_in_a_reply_get_a_card_at_the_last_mention() {
        let f = Folder::new("cards");
        f.put("ws/Laporan toko.xlsx", "x");
        f.put("ws/out/ringkas.docx", "d");
        f.put("ws/README.md", "lama");
        let note = f.put("ws/catatan.md", "baru");
        f.put("ws/out/app-1.2.apk", "a");
        let mut items = vec![
            json!({ "k": "user", "text": "buat laporannya" }),
            json!({ "k": "agent", "text": "Saya tulis `Laporan toko.xlsx` dulu." }),
            json!({ "k": "tool", "name": "Write", "text": json!({ "file_path": note }).to_string(), "result": "" }),
            json!({ "k": "agent", "text": "Selesai: **Laporan toko.xlsx**, [ringkasan](out/ringkas.docx), catatan.md. Lihat README.md dan tidak-ada.pdf, https://x.id/a.pdf" }),
            json!({ "k": "user", "text": "terima kasih" }),
            json!({ "k": "agent", "text": "Ada di out/ringkas.docx. Aplikasinya: `out/app-1.2.apk`." }),
        ];
        let reach = f.reach(&items);
        attach_with(&reach, &mut items);
        assert!(items[1].get("files").is_none());
        assert_eq!(names(&items[3]), ["Laporan toko.xlsx", "ringkas.docx", "catatan.md"], "in the order of the text");
        assert_eq!(names(&items[5]), ["ringkas.docx", "app-1.2.apk"]);
        let all = shelves(&reach, &items);
        assert_eq!(all["agent"].as_array().unwrap().len(), 4);
    }

    #[test]
    fn a_message_shows_what_was_sent_with_it() {
        let f = Folder::new("sent");
        let path = f.put("ws/.jarwo/attachments/1798122885495-Syarat - baru.docx", "isi");
        let made = f.put("ws/hasil.xlsx", "x");
        let mut items = vec![json!({ "k": "user", "text": format!("cek ini\n\n{MARKER}{path}\"") })];
        let reach = f.reach(&items);
        attach_with(&reach, &mut items);
        assert_eq!(names(&items[0]), ["Syarat - baru.docx"]);
        assert_eq!(items[0]["files"][0]["size"], 3);
        let all = shelves(&reach, &items);
        assert_eq!((all["sent"].as_array().unwrap().len(), all["agent"].as_array().unwrap().len()), (1, 0));

        items.push(json!({ "k": "user", "text": format!("pakai lagi\n\n{MARKER}{made}\"") }));
        attach_with(&reach, &mut items);
        let all = shelves(&reach, &items);
        assert_eq!((all["sent"].as_array().unwrap().len(), all["agent"][0]["name"].as_str()), (1, Some("hasil.xlsx")));
    }
}
