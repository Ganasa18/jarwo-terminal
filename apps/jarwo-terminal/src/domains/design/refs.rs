//! The reference library on this PC (mockup kanvas-referensi-library.png):
//! pictures the owner marked as references and chose to keep, with tags from
//! the fixed lists in `domains/design/references/refs.ts`, for every design. Kept under the Buddy
//! folder (`design-refs/`), never in a project. The window does the matching;
//! this only stores. Also the `references/` folder of a project, read for
//! kanvas_referensi so screenshots work without opening the canvas. The bank
//! Joms collects on the Pi arrives through `sync-windows.ps1` in
//! `design-bank-sync/<folder>/`; after each sync (its `.stamp`, looked at every
//! minute) `import_synced` adds new entries, updates changed ones the owner has not
//! edited, and never brings back one the owner deleted.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::draw_images;

const INDEX: &str = "index.json";
/// A library picture, decoded.
const MAX_PICTURE: usize = 8 * 1024 * 1024;
/// Tags, a note and a name together: small, they are only words from lists.
const MAX_WORDS: usize = 8 * 1024;
const MAX_ITEMS: usize = 500;
/// Pictures from `references/` handed to the agent at most.
const MAX_FOLDER: usize = 8;
const FOLDERS: [&str; 3] = ["references", "refs", "referensi"];
/// Next to `design-refs/`, filled by scripts/sync-windows.ps1.
const SYNC_DIR: &str = "design-bank-sync";
/// All index read-modify-write operations share this lock, including background sync.
/// `load` and `store` do not lock: their callers hold it for the entire operation.
static LIBRARY: Mutex<()> = Mutex::new(());

#[derive(Clone, Serialize, Deserialize)]
struct Item {
    id: String,
    name: String,
    #[serde(default)]
    tags: Value,
    #[serde(default)]
    suggested: Value,
    #[serde(default)]
    note: String,
    /// The picture's file extension.
    ext: String,
    /// For an item from the synced bank: a fingerprint of what the bank gave. While the item
    /// still matches it, a changed bank entry updates the item; once the owner edits it, it stays.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    synced: String,
}

#[derive(Default, Serialize, Deserialize)]
struct Index {
    #[serde(default)]
    items: Vec<Item>,
    /// Synced entries the owner deleted: not imported again.
    #[serde(default)]
    removed: Vec<String>,
}

#[derive(Deserialize)]
pub struct SaveItem {
    name: String,
    #[serde(default)]
    tags: Value,
    #[serde(default)]
    suggested: Value,
    #[serde(default)]
    note: Option<String>,
    image: String,
}

fn dir() -> Result<PathBuf, String> {
    crate::infra::platform::buddy_dir().map(|d| d.join("design-refs")).ok_or_else(|| "folder data tidak ditemukan".into())
}

fn load(dir: &Path) -> Index {
    std::fs::read_to_string(dir.join(INDEX)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn store(dir: &Path, index: &Index) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec_pretty(index).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&dir.join(INDEX), &bytes, "design-refs")
}

fn view(i: &Item) -> Value {
    json!({ "id": i.id, "name": i.name, "tags": obj(&i.tags), "suggested": obj(&i.suggested), "note": i.note, "source": "owner" })
}

fn obj(v: &Value) -> Value {
    if v.is_object() { v.clone() } else { json!({}) }
}

fn words_ok(item: &Item) -> Result<(), String> {
    let size = item.name.len() + item.note.len() + item.tags.to_string().len() + item.suggested.to_string().len();
    if size > MAX_WORDS { Err("tags, note and name are too long".into()) } else { Ok(()) }
}

/// Only a picture of a known kind; returns its extension and bytes.
fn decode(url: &str) -> Result<(&'static str, Vec<u8>), String> {
    let rest = url.strip_prefix("data:").ok_or("not a picture")?;
    let (mime, data) = rest.split_once(";base64,").ok_or("not a picture")?;
    let ext = match mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        "image/gif" => "gif",
        _ => return Err(format!("{mime} is not a picture the library keeps")),
    };
    if data.len() > MAX_PICTURE * 4 / 3 + 4 {
        return Err("picture larger than 8 MB".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    Ok((ext, bytes))
}

fn new_id() -> String {
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    format!("ref-{ms:x}-{:04x}", rand::random::<u16>())
}

fn safe_id(id: &str) -> Result<&str, String> {
    if !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { Ok(id) } else { Err("invalid reference id".into()) }
}

pub fn list() -> Result<Vec<Value>, String> {
    let dir = dir()?;
    if let Some(buddy) = dir.parent() {
        import_synced(&dir, &buddy.join(SYNC_DIR));
    }
    let _guard = LIBRARY.lock().unwrap_or_else(|e| e.into_inner());
    Ok(load(&dir).items.iter().map(view).collect())
}

/// Written by `sync-windows.ps1` in the sync folder each time it copies the bank.
const STAMP: &str = ".stamp";
/// In the library folder: the stamp's time when the bank was last imported.
const IMPORTED: &str = ".bank-imported";
/// How often Buddy looks at the stamp (one file's time: nothing to notice when idle).
const WATCH_EVERY: std::time::Duration = std::time::Duration::from_secs(60);

fn modified_secs(path: &Path) -> Option<u64> {
    std::fs::metadata(path).ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok().map(|d| d.as_secs())
}

/// The synced bank imported once after each sync (new entries added, changed ones updated),
/// without waiting for the owner to open the library. Returns how many came in or changed.
fn import_if_stamped(dir: &Path, sync: &Path) -> usize {
    let Some(stamp) = modified_secs(&sync.join(STAMP)) else { return 0 };
    let seen = std::fs::read_to_string(dir.join(IMPORTED)).ok().and_then(|t| t.trim().parse::<u64>().ok());
    if seen == Some(stamp) {
        return 0;
    }
    let changed = import_synced(dir, sync);
    if std::fs::create_dir_all(dir).is_ok() {
        let _ = std::fs::write(dir.join(IMPORTED), stamp.to_string());
    }
    changed
}

/// At start and every minute: import the bank when a sync has stamped it since the last import.
pub fn watch_sync() {
    std::thread::spawn(|| loop {
        if let Ok(dir) = dir() {
            if let Some(buddy) = dir.parent() {
                import_if_stamped(&dir, &buddy.join(SYNC_DIR));
            }
        }
        std::thread::sleep(WATCH_EVERY);
    });
}

/// A stable id for a bank entry, by its URL (FNV-1a).
fn synced_id(url: &str) -> String {
    let hash = url.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x100000001b3));
    format!("bank-{hash:016x}")
}

/// FNV-1a over text, to tell one version of an entry from another.
fn fnv(parts: &[&[u8]]) -> String {
    let hash = parts.iter().flat_map(|p| p.iter().copied().chain([0u8])).fold(0xcbf29ce484222325u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x100000001b3));
    format!("{hash:016x}")
}

/// What an item looks like now (its words and its picture): equal to `synced` while untouched.
fn fingerprint(item: &Item, picture: &[u8]) -> String {
    fnv(&[item.name.as_bytes(), item.tags.to_string().as_bytes(), item.note.as_bytes(), item.ext.as_bytes(), picture])
}

/// A bank entry as a library item, with its picture; None when the entry is broken or unsafe.
fn synced_item(folder: &Path, entry: &Value) -> Option<(Item, Vec<u8>)> {
    let (url, file) = (entry["url"].as_str()?, entry["file"].as_str()?);
    // Only a plain file name in this folder, and only a picture.
    let ext = file.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
    if file.contains(['/', '\\']) || file.contains("..") || !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp") {
        return None;
    }
    let bytes = std::fs::read(folder.join(file)).ok().filter(|b| b.len() <= MAX_PICTURE)?;
    let mut tags = serde_json::Map::new();
    for group in ["product", "platform", "mood", "style", "density", "boldness", "archetype"] {
        if entry[group].as_array().is_some_and(|v| !v.is_empty()) {
            tags.insert(group.into(), entry[group].clone());
        } else if let Some(n) = entry[group].as_u64() {
            // "boldness": 4 in bank.json: tags are lists of words.
            tags.insert(group.into(), json!([n.to_string()]));
        }
    }
    let by = entry["by"].as_str().unwrap_or_default();
    let note = entry["note"].as_str().unwrap_or_default();
    let mut item = Item { id: synced_id(url), name: entry["name"].as_str().unwrap_or(file).trim().chars().take(120).collect(), tags: Value::Object(tags), suggested: Value::Null, note: format!("{note} Source: {url} ({by})").trim().to_string(), ext, synced: String::new() };
    words_ok(&item).ok()?;
    item.synced = fingerprint(&item, &bytes);
    Some((item, bytes))
}

/// Entries of `<sync>/<folder>/bank.json` brought into the library: new ones added, and ones
/// the bank changed (a new tag, a better picture) updated while the owner has not edited them.
/// A broken entry is skipped; the rest still come in. Returns how many were added or updated.
fn import_synced(dir: &Path, sync: &Path) -> usize {
    let Ok(folders) = std::fs::read_dir(sync) else { return 0 };
    let _guard = LIBRARY.lock().unwrap_or_else(|e| e.into_inner());
    let mut index = load(dir);
    let mut pictures = PendingPictures::default();
    let mut obsolete = Vec::new();
    let mut changed = 0;
    for folder in folders.filter_map(Result::ok).map(|f| f.path()).filter(|p| p.is_dir()) {
        let Some(entries) = std::fs::read_to_string(folder.join("bank.json")).ok().and_then(|t| serde_json::from_str::<Vec<Value>>(&t).ok()) else { continue };
        for entry in entries {
            let Some((item, bytes)) = synced_item(&folder, &entry) else { continue };
            if index.removed.contains(&item.id) {
                continue;
            }
            if let Some(old) = index.items.iter_mut().find(|i| i.id == item.id) {
                let path = dir.join(format!("{}.{}", old.id, old.ext));
                let now = fingerprint(old, &std::fs::read(&path).unwrap_or_default());
                // Items synced before fingerprints were kept count as untouched.
                if old.synced.is_empty() {
                    old.synced = now.clone();
                }
                if now != old.synced || old.synced == item.synced {
                    continue;
                }
                if pictures.write(dir.join(format!("{}.{}", item.id, item.ext)), &bytes).is_err() {
                    continue;
                }
                if old.ext != item.ext {
                    obsolete.push(path);
                }
                let suggested = std::mem::take(&mut old.suggested);
                *old = Item { suggested, ..item };
                changed += 1;
                continue;
            }
            if index.items.len() >= MAX_ITEMS || std::fs::create_dir_all(dir).is_err() || pictures.write(dir.join(format!("{}.{}", item.id, item.ext)), &bytes).is_err() {
                continue;
            }
            index.items.push(item);
            changed += 1;
        }
    }
    if changed > 0 && store(dir, &index).is_err() {
        if let Err(error) = pictures.rollback() {
            tracing::error!(%error, "could not roll back reference pictures; original backups retained where restoration failed");
        }
        return 0;
    }
    if let Err(error) = pictures.commit() {
        tracing::warn!(%error, "could not clean up committed reference picture backups");
    }
    for path in obsolete {
        if !index.items.iter().any(|item| dir.join(format!("{}.{}", item.id, item.ext)) == path) {
            let _ = std::fs::remove_file(path);
        }
    }
    changed
}

/// Keep prior pictures on disk until the matching index is committed. Restoring
/// a backup only renames it, so it does not need space for another picture copy.
#[derive(Default)]
struct PendingPictures(Vec<(PathBuf, Option<PathBuf>)>);

impl PendingPictures {
    fn write(&mut self, path: PathBuf, bytes: &[u8]) -> Result<(), String> {
        let already_staged = self.0.iter().any(|(saved, _)| saved == &path);
        let previous = if already_staged { None } else { Self::backup(&path)? };
        if let Err(error) = crate::infra::platform::atomic_write(&path, bytes, "design-refs") {
            if let Some(backup) = previous {
                if let Err(cleanup) = std::fs::remove_file(&backup) {
                    return Err(format!("{error}; could not remove unused backup {}: {cleanup}", backup.display()));
                }
            }
            return Err(error);
        }
        if !already_staged {
            self.0.push((path, previous));
        }
        Ok(())
    }

    fn backup(path: &Path) -> Result<Option<PathBuf>, String> {
        let mut source = match std::fs::File::open(path) {
            Ok(file) => file,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e.to_string()),
        };
        let backup = path.with_extension(format!("{}.jarwo-backup", new_id()));
        let mut target = std::fs::OpenOptions::new().write(true).create_new(true).open(&backup).map_err(|e| e.to_string())?;
        let copied = (|| -> std::io::Result<()> {
            std::io::copy(&mut source, &mut target)?;
            target.sync_all()
        })();
        drop(target);
        if let Err(error) = copied {
            if let Err(cleanup) = std::fs::remove_file(&backup) {
                if cleanup.kind() != std::io::ErrorKind::NotFound {
                    tracing::warn!(path = %backup.display(), %cleanup, "could not remove incomplete reference picture backup");
                }
            }
            return Err(error.to_string());
        }
        Ok(Some(backup))
    }

    fn rollback(self) -> Result<(), String> {
        let mut errors = Vec::new();
        for (path, previous) in self.0 {
            if let Some(backup) = previous {
                if let Err(error) = std::fs::rename(&backup, &path) {
                    errors.push(format!("original picture retained at {}: {error}", backup.display()));
                }
            } else if let Err(error) = std::fs::remove_file(&path) {
                if error.kind() != std::io::ErrorKind::NotFound {
                    errors.push(format!("could not remove new picture {}: {error}", path.display()));
                }
            }
        }
        if errors.is_empty() { Ok(()) } else { Err(errors.join("; ")) }
    }

    fn commit(self) -> Result<(), String> {
        let mut errors = Vec::new();
        for (_, backup) in self.0 {
            if let Some(backup) = backup {
                if let Err(error) = std::fs::remove_file(&backup) {
                    errors.push(format!("could not remove backup {}: {error}", backup.display()));
                }
            }
        }
        if errors.is_empty() { Ok(()) } else { Err(errors.join("; ")) }
    }
}

pub fn image(id: &str) -> Result<String, String> {
    let dir = dir()?;
    let id = safe_id(id)?;
    let _guard = LIBRARY.lock().unwrap_or_else(|e| e.into_inner());
    let item = load(&dir).items.into_iter().find(|i| i.id == id).ok_or("no such reference in the library")?;
    let bytes = std::fs::read(dir.join(format!("{}.{}", item.id, item.ext))).map_err(|e| e.to_string())?;
    let mime = match item.ext.as_str() { "jpg" | "jpeg" => "image/jpeg", "webp" => "image/webp", "gif" => "image/gif", _ => "image/png" };
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

pub fn save(s: SaveItem) -> Result<Value, String> {
    save_in(&dir()?, s)
}

fn save_in(dir: &Path, s: SaveItem) -> Result<Value, String> {
    let (ext, bytes) = decode(&s.image)?;
    let _guard = LIBRARY.lock().unwrap_or_else(|e| e.into_inner());
    let mut index = load(dir);
    if index.items.len() >= MAX_ITEMS {
        return Err(format!("the library holds {MAX_ITEMS} pictures; delete some first"));
    }
    let item = Item { id: new_id(), name: s.name.trim().chars().take(120).collect(), tags: obj(&s.tags), suggested: obj(&s.suggested), note: s.note.unwrap_or_default(), ext: ext.into(), synced: String::new() };
    words_ok(&item)?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{}.{ext}", item.id));
    crate::infra::platform::atomic_write(&path, &bytes, "design-refs")?;
    let shown = view(&item);
    index.items.push(item);
    if let Err(error) = store(dir, &index) {
        let _ = std::fs::remove_file(path);
        return Err(error);
    }
    Ok(shown)
}

pub fn update(id: &str, patch: &Value) -> Result<Vec<Value>, String> {
    update_in(&dir()?, id, patch)
}

fn update_in(dir: &Path, id: &str, patch: &Value) -> Result<Vec<Value>, String> {
    let id = safe_id(id)?;
    let _guard = LIBRARY.lock().unwrap_or_else(|e| e.into_inner());
    let mut index = load(dir);
    let item = index.items.iter_mut().find(|i| i.id == id).ok_or("no such reference in the library")?;
    if let Some(n) = patch["name"].as_str().filter(|n| !n.trim().is_empty()) {
        item.name = n.trim().chars().take(120).collect();
    }
    if let Some(n) = patch["note"].as_str() {
        item.note = n.trim().to_string();
    }
    if patch["tags"].is_object() {
        item.tags = patch["tags"].clone();
    }
    if patch["suggested"].is_object() {
        item.suggested = patch["suggested"].clone();
    }
    words_ok(item)?;
    store(dir, &index)?;
    Ok(index.items.iter().map(view).collect())
}

pub fn remove(id: &str) -> Result<Vec<Value>, String> {
    remove_in(&dir()?, id)
}

fn remove_in(dir: &Path, id: &str) -> Result<Vec<Value>, String> {
    let id = safe_id(id)?;
    let _guard = LIBRARY.lock().unwrap_or_else(|e| e.into_inner());
    let mut index = load(dir);
    let path = index.items.iter().find(|i| i.id == id).map(|item| dir.join(format!("{}.{}", item.id, item.ext)));
    index.items.retain(|i| i.id != id);
    if id.starts_with("bank-") && !index.removed.iter().any(|r| r == id) {
        index.removed.push(id.to_string());
    }
    store(dir, &index)?;
    if let Some(path) = path {
        let _ = std::fs::remove_file(path);
    }
    Ok(index.items.iter().map(view).collect())
}

/// Pictures in `references/` (or `refs/`, `referensi/`) of the project, by name, at most eight.
pub fn folder(root: &Path) -> Vec<Value> {
    let mut out = Vec::new();
    for name in FOLDERS {
        let Ok(entries) = std::fs::read_dir(root.join(name)) else { continue };
        let mut files: Vec<String> = entries.filter_map(|e| e.ok()).filter(|e| e.path().is_file()).filter_map(|e| e.file_name().to_str().map(str::to_string)).collect();
        files.sort();
        for file in files {
            if out.len() >= MAX_FOLDER {
                return out;
            }
            // Too big, or not a picture: skipped, the rest still count.
            if let Ok(Some(image)) = draw_images::data_url(root, &format!("{name}/{file}")) {
                out.push(json!({ "name": file, "image": image }));
            }
        }
    }
    out
}

/// A link from the internet bank (`domains/design/references/ref-bank.ts`) in the default browser: https on dribbble.com only.
pub fn open_link(url: &str) -> Result<(), String> {
    let rest = url.strip_prefix("https://dribbble.com/").ok_or("only dribbble.com links open from the library")?;
    if !rest.chars().all(|c| c.is_ascii_alphanumeric() || "-_/".contains(c)) {
        return Err("not a plain link".into());
    }
    #[cfg(windows)]
    let opened = std::process::Command::new("explorer").arg(url).spawn();
    #[cfg(not(windows))]
    let opened = std::process::Command::new("xdg-open").arg(url).spawn();
    opened.map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temporary_library(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("jarwo-refs-{name}-{}-{}", std::process::id(), new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn picture(name: &str) -> SaveItem {
        SaveItem { name: name.into(), tags: Value::Null, suggested: Value::Null, note: None, image: "data:image/png;base64,iVBORw0KGgo=".into() }
    }

    #[test]
    fn concurrent_saves_keep_every_picture() {
        let dir = temporary_library("concurrent");
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(24));
        let workers: Vec<_> = (0..24).map(|n| {
            let (dir, barrier) = (dir.clone(), barrier.clone());
            std::thread::spawn(move || {
                barrier.wait();
                save_in(&dir, picture(&format!("Picture {n}"))).unwrap()
            })
        }).collect();
        let saved: Vec<_> = workers.into_iter().map(|worker| worker.join().unwrap()).collect();
        let index = load(&dir);
        assert_eq!(index.items.len(), saved.len());
        for item in saved {
            let id = item["id"].as_str().unwrap();
            assert!(index.items.iter().any(|item| item.id == id));
            assert!(dir.join(format!("{id}.png")).is_file());
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failed_index_write_does_not_leave_a_new_picture() {
        let dir = temporary_library("save-failure");
        std::fs::create_dir(dir.join(INDEX)).unwrap();
        assert!(save_in(&dir, picture("Uncommitted")).is_err());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1, "only the blocked index remains");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_updates_and_removals_keep_the_saved_entry_and_picture() {
        let dir = temporary_library("mutation-failure");
        let saved = save_in(&dir, picture("Saved")).unwrap();
        let id = saved["id"].as_str().unwrap();
        let original = std::fs::read(dir.join(INDEX)).unwrap();
        // An occupied temporary path forces persistence to fail while leaving the index readable.
        std::fs::create_dir(dir.join(".index.json.design-refs.jarwo-tmp")).unwrap();
        assert!(update_in(&dir, id, &json!({ "name": "Uncommitted" })).is_err());
        assert!(remove_in(&dir, id).is_err());
        assert_eq!(std::fs::read(dir.join(INDEX)).unwrap(), original);
        assert!(dir.join(format!("{id}.png")).is_file());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_sync_keeps_existing_picture_and_cleans_up_new_pictures() {
        let root = temporary_library("sync-failure");
        let (dir, sync) = (root.join("library"), root.join("sync"));
        std::fs::create_dir_all(sync.join("bank")).unwrap();
        std::fs::write(sync.join("bank/old.png"), b"old picture").unwrap();
        std::fs::write(sync.join("bank/bank.json"), json!([
            { "file": "old.png", "name": "Original", "url": "https://dribbble.com/shots/1" },
        ]).to_string()).unwrap();
        assert_eq!(import_synced(&dir, &sync), 1);
        let original = std::fs::read(dir.join(INDEX)).unwrap();
        let old = load(&dir).items.remove(0);
        std::fs::write(sync.join("bank/new.jpg"), b"changed picture").unwrap();
        std::fs::write(sync.join("bank/bank.json"), json!([
            { "file": "new.jpg", "name": "Changed", "url": "https://dribbble.com/shots/1" },
            { "file": "old.png", "name": "New", "url": "https://dribbble.com/shots/2" },
        ]).to_string()).unwrap();
        std::fs::create_dir(dir.join(".index.json.design-refs.jarwo-tmp")).unwrap();
        assert_eq!(import_synced(&dir, &sync), 0);
        assert_eq!(std::fs::read(dir.join(INDEX)).unwrap(), original);
        assert_eq!(std::fs::read(dir.join(format!("{}.png", old.id))).unwrap(), b"old picture");
        assert!(!dir.join(format!("{}.jpg", old.id)).exists());
        assert!(!dir.join(format!("{}.png", synced_id("https://dribbble.com/shots/2"))).exists());
        // A changed image with the same extension must restore its prior bytes too.
        std::fs::write(sync.join("bank/old.png"), b"replacement picture").unwrap();
        std::fs::write(sync.join("bank/bank.json"), json!([
            { "file": "old.png", "name": "Changed again", "url": "https://dribbble.com/shots/1" },
        ]).to_string()).unwrap();
        assert_eq!(import_synced(&dir, &sync), 0);
        assert_eq!(std::fs::read(dir.join(INDEX)).unwrap(), original);
        assert_eq!(std::fs::read(dir.join(format!("{}.png", old.id))).unwrap(), b"old picture");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 3, "the index, original image and blocked temporary path remain; no staged files");
        // A later successful import also cleans up its staged backup.
        std::fs::remove_dir(dir.join(".index.json.design-refs.jarwo-tmp")).unwrap();
        assert_eq!(import_synced(&dir, &sync), 1);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2, "the committed index and image remain");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_obstructed_picture_restore_retains_the_original_on_disk() {
        let dir = temporary_library("restore-failure");
        let path = dir.join("picture.png");
        std::fs::write(&path, b"original picture").unwrap();
        let mut pictures = PendingPictures::default();
        pictures.write(path.clone(), b"replacement picture").unwrap();
        let backups: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|entry| entry.unwrap().path()).filter(|path| path.extension().is_some_and(|ext| ext == "jarwo-backup")).collect();
        assert_eq!(backups.len(), 1, "the original is staged on disk before replacing it");
        assert_eq!(std::fs::read(&backups[0]).unwrap(), b"original picture");
        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir(&path).unwrap();
        let error = pictures.rollback().unwrap_err();
        assert!(error.contains(&backups[0].display().to_string()), "the failure identifies the retained original");
        assert_eq!(std::fs::read(&backups[0]).unwrap(), b"original picture", "an unsuccessful restore must retain recoverable bytes");
        std::fs::remove_dir(&path).unwrap();
        std::fs::rename(&backups[0], &path).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"original picture");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_library_keeps_pictures_and_their_tags() {
        let dir = std::env::temp_dir().join(format!("jarwo-refs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let png = "data:image/png;base64,iVBORw0KGgo=";
        let saved = save_in(&dir, SaveItem { name: "Neobank".into(), tags: json!({ "product": ["finance"] }), suggested: Value::Null, note: None, image: png.into() }).unwrap();
        let id = saved["id"].as_str().unwrap().to_string();
        assert_eq!(saved["tags"]["product"][0], "finance");
        assert!(dir.join(format!("{id}.png")).exists());
        let after = update_in(&dir, &id, &json!({ "suggested": { "mood": ["calm"] } })).unwrap();
        assert_eq!(after[0]["suggested"]["mood"][0], "calm");
        assert_eq!(after[0]["tags"]["product"][0], "finance");
        assert!(save_in(&dir, SaveItem { name: "x".into(), tags: Value::Null, suggested: Value::Null, note: None, image: "data:text/html;base64,PGI+".into() }).is_err());
        assert!(update_in(&dir, "../index", &json!({})).is_err());
        assert!(remove_in(&dir, &id).unwrap().is_empty());
        assert!(!dir.join(format!("{id}.png")).exists());
        let _ = std::fs::remove_dir_all(&dir);
        assert!(open_link("https://example.com/x").is_err());
        assert!(open_link("https://dribbble.com/shots/1&calc").is_err());
    }

    #[test]
    fn a_synced_bank_comes_in_updates_until_edited_and_a_deleted_entry_stays_out() {
        let root = std::env::temp_dir().join(format!("jarwo-refs-sync-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (dir, sync) = (root.join("design-refs"), root.join(SYNC_DIR));
        std::fs::create_dir_all(sync.join("joms-1")).unwrap();
        std::fs::write(sync.join("joms-1/finance-06.png"), b"\x89PNG").unwrap();
        std::fs::write(sync.join("joms-1/bank.json"), json!([
            { "file": "finance-06.png", "name": "Tracker", "by": "Ronas IT", "url": "https://dribbble.com/shots/1", "product": ["finance"], "platform": ["phone"], "mood": ["bold"], "style": [], "note": "Bold donut." },
            { "file": "../secret.png", "name": "x", "url": "https://dribbble.com/shots/2" },
            { "file": "missing.png", "name": "y", "url": "https://dribbble.com/shots/3" },
        ]).to_string()).unwrap();
        assert_eq!(import_synced(&dir, &sync), 1);
        assert_eq!(import_synced(&dir, &sync), 0, "once");
        let item = load(&dir).items.remove(0);
        assert_eq!(item.tags["mood"][0], "bold");
        assert!(item.tags.get("style").is_none());
        assert_eq!(item.note, "Bold donut. Source: https://dribbble.com/shots/1 (Ronas IT)");
        assert!(dir.join(format!("{}.png", item.id)).exists());
        // The bank changes the entry (a new tag, a better picture): the untouched item follows.
        std::fs::write(sync.join("joms-1/finance-06.png"), b"\x89PNG-better").unwrap();
        std::fs::write(sync.join("joms-1/bank.json"), json!([
            { "file": "finance-06.png", "name": "Tracker", "by": "Ronas IT", "url": "https://dribbble.com/shots/1", "product": ["finance"], "platform": ["phone", "web"], "mood": ["bold"], "note": "Bold donut." },
        ]).to_string()).unwrap();
        assert_eq!(import_synced(&dir, &sync), 1, "updated");
        let item = load(&dir).items.remove(0);
        assert_eq!(item.tags["platform"][1], "web");
        assert_eq!(std::fs::read(dir.join(format!("{}.png", item.id))).unwrap(), b"\x89PNG-better");
        assert_eq!(import_synced(&dir, &sync), 0, "no change, no update");
        // The owner edits it: later bank changes leave it alone.
        update_in(&dir, &item.id, &json!({ "name": "My tracker" })).unwrap();
        std::fs::write(sync.join("joms-1/bank.json"), json!([
            { "file": "finance-06.png", "name": "Tracker v2", "by": "Ronas IT", "url": "https://dribbble.com/shots/1", "product": ["finance"], "platform": ["web"] },
        ]).to_string()).unwrap();
        assert_eq!(import_synced(&dir, &sync), 0, "the owner's edit wins");
        assert_eq!(load(&dir).items[0].name, "My tracker");
        assert!(remove_in(&dir, &item.id).unwrap().is_empty());
        assert_eq!(import_synced(&dir, &sync), 0, "a deleted entry stays out");
        // After a sync stamps the folder, the bank comes in once by itself.
        std::fs::write(sync.join("joms-1/bank.json"), json!([
            { "file": "finance-06.png", "name": "Web pricing", "by": "Jarwo", "url": "https://dribbble.com/shots/9", "product": ["finance"], "platform": ["web"] },
        ]).to_string()).unwrap();
        assert_eq!(import_if_stamped(&dir, &sync), 0, "no stamp, no import");
        std::fs::write(sync.join(STAMP), "2026-11-07").unwrap();
        assert_eq!(import_if_stamped(&dir, &sync), 1, "stamped: imported");
        assert_eq!(import_if_stamped(&dir, &sync), 0, "the same stamp: once");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn the_references_folder_gives_its_pictures() {
        let dir = std::env::temp_dir().join(format!("jarwo-refs-folder-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("references")).unwrap();
        std::fs::write(dir.join("references/b.png"), b"\x89PNG").unwrap();
        std::fs::write(dir.join("references/a.jpg"), b"\xff\xd8").unwrap();
        std::fs::write(dir.join("references/notes.txt"), b"x").unwrap();
        let got = folder(&dir);
        assert_eq!(got.iter().map(|v| v["name"].as_str().unwrap()).collect::<Vec<_>>(), ["a.jpg", "b.png"]);
        assert!(got[0]["image"].as_str().unwrap().starts_with("data:image/jpeg;base64,"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
