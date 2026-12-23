//! Products, their linked repos and shared notes: what the owner does on the
//! page. Every function takes the data folder (`dir`) so tests use their own.

use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use super::index;
use super::model::*;
use crate::domains::workspace::files::plain_path;
use crate::domains::workspace::worktrees;
use crate::helpers::time::now_ms;

const STORE: &str = "terminal-products.json";
const DAY_MS: u64 = 24 * 60 * 60 * 1000;
const MAX_EXCLUDE: usize = 40;
const MAX_READS: usize = 20;
/// Body kept when a note is updated from its source file.
const BODY_CAP: usize = 1200;

/// One change at a time: the page, a phone and the agents all load the file,
/// change it and save it whole, and a slower one must not undo another.
static WRITING: Mutex<()> = Mutex::new(());

fn writing() -> MutexGuard<'static, ()> {
    WRITING.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn load(dir: &Path) -> Products {
    std::fs::read(dir.join(STORE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save(dir: &Path, all: &Products) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec_pretty(all).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&dir.join(STORE), &bytes, "products")
}

fn norm(path: &str) -> String {
    plain_path(path).replace('\\', "/").trim_end_matches('/').to_lowercase()
}

pub fn same(a: &str, b: &str) -> bool {
    norm(a) == norm(b)
}

/// `inner` is `outer` or inside it.
fn within(inner: &str, outer: &str) -> bool {
    let (i, o) = (norm(inner), norm(outer));
    i == o || i.starts_with(&format!("{o}/"))
}

/// The product a folder belongs to: one of its repos, inside one, or a parent folder holding one.
pub fn product_of(all: &Products, root: &str) -> Option<usize> {
    all.products.iter().position(|p| p.repos.iter().any(|r| within(root, &r.path) || within(&r.path, root)))
}

/// A session's folder as its repo sees it: a linked git worktree (Jarwo's
/// under ~/.jarwo/worktrees, or one beside the repo) counts as its main checkout.
pub fn home(cwd: &str) -> String {
    worktrees::main_checkout(Path::new(cwd)).map(|p| p.display().to_string()).unwrap_or_else(|| cwd.to_string())
}

/// What an agent working in `cwd` may do with product knowledge (its prompt says so).
/// `cwd` is one of the product's repos, or a parent folder holding some (the
/// issue generator's workspace): from there every shared repo is another one
/// and nothing is proposed.
pub struct Reach {
    pub product: String,
    pub others: Vec<String>,
    pub read: bool,
    pub propose: bool,
}

pub fn reach(dir: &Path, cwd: &str) -> Option<Reach> {
    let all = load(dir);
    let cwd = home(cwd);
    let p = &all.products[product_of(&all, &cwd)?];
    let here = repo_of(p, &cwd);
    let others: Vec<String> = p.repos.iter().filter(|r| here.is_none_or(|h| !same(&r.path, &h.path)) && r.shared).map(|r| r.name.clone()).collect();
    let read = p.enabled && here.is_none_or(|h| h.read) && (!others.is_empty() || p.notes.iter().any(|n| n.status == ACTIVE));
    let propose = p.enabled && here.is_some_and(|h| h.propose);
    (read || propose).then(|| Reach { product: p.name.clone(), others, read, propose })
}

/// The linked repo a session's folder is in.
pub fn repo_of<'a>(product: &'a Product, cwd: &str) -> Option<&'a LinkedRepo> {
    product.repos.iter().filter(|r| within(cwd, &r.path)).max_by_key(|r| r.path.len())
}

fn folder_name(path: &str) -> String {
    Path::new(path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| path.to_string())
}

/// Whether the note's source file changed since it was made or confirmed.
pub fn stale(note: &Note) -> bool {
    !note.file.is_empty() && !note.repo.is_empty() && index::file_digest(&note.repo, &note.file) != note.digest
}

pub fn note_view(product: &Product, n: &Note) -> NoteView {
    let today = now_ms().saturating_sub(DAY_MS);
    NoteView {
        id: n.id.clone(),
        kind: n.kind.clone(),
        title: n.title.clone(),
        body: n.body.clone(),
        repo: n.repo.clone(),
        repo_name: product.repos.iter().find(|r| same(&r.path, &n.repo)).map(|r| r.name.clone()).unwrap_or_else(|| if n.repo.is_empty() { String::new() } else { folder_name(&n.repo) }),
        file: n.file.clone(),
        card: n.card.clone(),
        status: n.status.clone(),
        stale: n.status != PROPOSED && stale(n),
        by: n.by.clone(),
        edited: n.edited,
        created_ms: n.created_ms,
        last_read: n.reads.last().cloned(),
        reads_today: n.reads.iter().filter(|r| r.ms >= today).count(),
    }
}

fn product_view(dir: &Path, p: &Product) -> ProductView {
    let repos = p
        .repos
        .iter()
        .map(|r| {
            let idx = index::load(dir, &r.path);
            let run = index::run_of(&r.path);
            RepoView {
                repo: r.clone(),
                missing: !Path::new(&r.path).is_dir(),
                files: idx.files.len(),
                indexed_ms: idx.updated_ms.max(run.last_ms),
                indexing: run.running,
                pending: run.pending,
                error: run.error,
            }
        })
        .collect();
    let mut notes: Vec<&Note> = p.notes.iter().collect();
    notes.sort_by(|a, b| b.created_ms.cmp(&a.created_ms));
    ProductView {
        id: p.id.clone(),
        name: p.name.clone(),
        enabled: p.enabled,
        repos,
        proposals: notes.iter().filter(|n| n.status == PROPOSED).map(|n| note_view(p, n)).collect(),
        notes: notes.iter().filter(|n| n.status != PROPOSED).map(|n| note_view(p, n)).collect(),
    }
}

/// The page for workspace `root`. `listed` are the folders the owner added
/// (workspaces and the repos of parent folders): what the dialog offers.
pub fn open(dir: &Path, root: &str, listed: &[(String, String)]) -> View {
    let all = load(dir);
    let product = product_of(&all, root).map(|i| &all.products[i]);
    if let Some(p) = product {
        for r in &p.repos {
            index::kick(dir, r);
        }
    }
    let candidates = listed
        .iter()
        .map(|(path, name)| Candidate {
            path: path.clone(),
            name: name.clone(),
            product: product_of(&all, path).map(|i| all.products[i].name.clone()).unwrap_or_default(),
        })
        .collect();
    View { product: product.map(|p| product_view(dir, p)), candidates }
}

fn role(r: &str) -> Result<String, String> {
    if r.is_empty() || ROLES.contains(&r) {
        Ok(r.to_string())
    } else {
        Err(format!("peran tidak dikenal: {r}"))
    }
}

/// Link repos (path, role) to the product of `root`, making one when there is none.
pub fn link(dir: &Path, root: &str, picks: &[(String, String)], listed: &dyn Fn(&str) -> bool) -> Result<(), String> {
    if picks.is_empty() {
        return Err("Pilih setidaknya satu repo".into());
    }
    let _one = writing();
    let mut all = load(dir);
    let at = product_of(&all, root);
    for (path, r) in picks {
        role(r)?;
        if !listed(path) || !Path::new(path).is_dir() {
            return Err(format!("bukan folder workspace: {path}"));
        }
        if let Some(other) = product_of(&all, path).filter(|i| Some(*i) != at) {
            return Err(format!("{} sudah tertaut ke produk {}", folder_name(path), all.products[other].name));
        }
    }
    let i = match at {
        Some(i) => i,
        None => {
            all.products.push(Product { id: format!("p{}", index::short_hash(&format!("{root}{}", now_ms()))), name: folder_name(root), enabled: true, repos: Vec::new(), notes: Vec::new() });
            all.products.len() - 1
        }
    };
    let product = &mut all.products[i];
    for (path, r) in picks {
        let path = plain_path(path);
        match product.repos.iter_mut().find(|x| same(&x.path, &path)) {
            Some(x) => x.role = r.clone(),
            None => {
                for n in product.notes.iter_mut().filter(|n| n.parked && same(&n.repo, &path)) {
                    n.parked = false;
                    n.status = ACTIVE.into();
                }
                product.repos.push(LinkedRepo { name: folder_name(&path), path, role: r.clone(), read: true, shared: true, propose: true, paused: false, exclude: Vec::new() });
            }
        }
    }
    save(dir, &all)
}

fn clean_exclude(list: &[String]) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for p in list.iter().map(|p| p.trim().replace('\\', "/")).filter(|p| !p.is_empty()) {
        if p.len() > 120 || p.contains("..") || p.starts_with('/') {
            return Err(format!("pola tidak valid: {p}"));
        }
        if !out.contains(&p) {
            out.push(p);
        }
    }
    if out.len() > MAX_EXCLUDE {
        return Err(format!("paling banyak {MAX_EXCLUDE} pola"));
    }
    Ok(out)
}

fn with_product<T>(dir: &Path, root: &str, change: impl FnOnce(&mut Product) -> Result<T, String>) -> Result<T, String> {
    let _one = writing();
    let mut all = load(dir);
    let i = product_of(&all, root).ok_or("Workspace ini belum tertaut ke produk.")?;
    let out = change(&mut all.products[i])?;
    save(dir, &all)?;
    Ok(out)
}

/// The owner's settings for one linked repo (its path and name stay).
pub fn repo_save(dir: &Path, root: &str, repo: &LinkedRepo) -> Result<(), String> {
    let exclude = clean_exclude(&repo.exclude)?;
    role(&repo.role)?;
    let changed_exclude = with_product(dir, root, |p| {
        let r = p.repos.iter_mut().find(|r| same(&r.path, &repo.path)).ok_or("repo tidak ditemukan")?;
        let changed = r.exclude != exclude;
        r.role = repo.role.clone();
        r.read = repo.read;
        r.shared = repo.shared;
        r.propose = repo.propose;
        r.paused = repo.paused;
        r.exclude = exclude;
        Ok(changed)
    })?;
    // Patterns apply at search time too; a refresh drops what they now leave out.
    if changed_exclude {
        index::clear(dir, &repo.path);
    }
    Ok(())
}

/// Unlink a repo. `notes`: archive (back when linked again), keep, or delete
/// the notes that came from it. The last repo takes the product with it.
pub fn unlink(dir: &Path, root: &str, path: &str, notes: &str) -> Result<(), String> {
    if !["archive", "keep", "delete"].contains(&notes) {
        return Err("notes: archive, keep atau delete".into());
    }
    let _one = writing();
    let mut all = load(dir);
    let i = product_of(&all, root).ok_or("Workspace ini belum tertaut ke produk.")?;
    let p = &mut all.products[i];
    let before = p.repos.len();
    p.repos.retain(|r| !same(&r.path, path));
    if p.repos.len() == before {
        return Err("repo tidak ditemukan".into());
    }
    match notes {
        "delete" => p.notes.retain(|n| !same(&n.repo, path)),
        "archive" => {
            for n in p.notes.iter_mut().filter(|n| same(&n.repo, path) && n.status == ACTIVE) {
                n.status = ARCHIVED.into();
                n.parked = true;
            }
        }
        _ => {}
    }
    if p.repos.is_empty() {
        all.products.remove(i);
    }
    save(dir, &all)?;
    index::clear(dir, path);
    Ok(())
}

pub fn set_enabled(dir: &Path, root: &str, on: bool) -> Result<(), String> {
    with_product(dir, root, |p| {
        p.enabled = on;
        Ok(())
    })
}

/// keep / reject a proposal; forget / restore a note; refresh (body and digest
/// from the source file) or accept (the source as it is now) a stale one.
pub fn note_action(dir: &Path, root: &str, id: &str, action: &str) -> Result<(), String> {
    with_product(dir, root, |p| {
        let at = p.notes.iter().position(|n| n.id == id).ok_or("catatan tidak ditemukan")?;
        let status = p.notes[at].status.clone();
        let n = &mut p.notes[at];
        match (action, status.as_str()) {
            ("keep", PROPOSED) => n.status = ACTIVE.into(),
            ("reject", PROPOSED) => {
                p.notes.remove(at);
            }
            ("forget", ACTIVE | ARCHIVED) => {
                n.status = FORGOTTEN.into();
                n.parked = false;
            }
            ("restore", FORGOTTEN | ARCHIVED) => {
                n.status = ACTIVE.into();
                n.parked = false;
            }
            ("refresh", _) if !n.file.is_empty() => {
                let text = std::fs::read_to_string(Path::new(&n.repo).join(&n.file)).map_err(|_| "File sumber tidak bisa dibaca.")?;
                n.body = crate::domains::session::output::excerpt(text.trim(), BODY_CAP);
                n.digest = index::file_digest(&n.repo, &n.file);
            }
            ("accept", _) if !n.file.is_empty() => n.digest = index::file_digest(&n.repo, &n.file),
            _ => return Err("Catatan sudah berubah. Muat ulang.".into()),
        }
        Ok(())
    })
}

/// The owner writes a note (`id` "") or changes one. A note the owner writes
/// is active at once; a proposal changed here is kept with it.
pub fn write_note(dir: &Path, root: &str, id: &str, d: &NoteDraft) -> Result<String, String> {
    if !KINDS.contains(&d.kind.as_str()) {
        return Err("jenis catatan tidak dikenal".into());
    }
    let (title, body) = (d.title.trim(), d.body.trim());
    if title.is_empty() || title.chars().count() > 200 {
        return Err("Judul wajib, paling banyak 200 karakter.".into());
    }
    if body.is_empty() || body.chars().count() > 4000 {
        return Err("Isi wajib, paling banyak 4000 karakter.".into());
    }
    let file = d.file.trim().replace('\\', "/");
    with_product(dir, root, |p| {
        // The source as the note already has it stays, even when its repo was
        // unlinked or its file is gone since.
        let same_source = p.notes.iter().find(|n| n.id == id).filter(|n| !n.repo.is_empty() && same(&n.repo, &d.repo) && n.file == file).map(|n| (n.repo.clone(), n.digest.clone()));
        let repo = if let Some((repo, _)) = &same_source {
            repo.clone()
        } else if d.repo.trim().is_empty() {
            String::new()
        } else {
            p.repos.iter().find(|r| same(&r.path, &d.repo)).map(|r| r.path.clone()).ok_or("repo tidak ditemukan")?
        };
        if same_source.is_none() && !file.is_empty() && (repo.is_empty() || file.contains("..") || file.starts_with('/') || !Path::new(&repo).join(&file).is_file()) {
            return Err(format!("file tidak ditemukan di repo: {file}"));
        }
        let read = if file.is_empty() { String::new() } else { index::file_digest(&repo, &file) };
        // Gone or unreadable: the old digest keeps the note marked "source changed".
        let digest = match same_source {
            Some((_, old)) if read.is_empty() => old,
            _ => read,
        };
        if id.is_empty() {
            let id = format!("n{}", index::short_hash(&format!("{title}{repo}{}", now_ms())));
            p.notes.push(Note {
                id: id.clone(),
                kind: d.kind.clone(),
                title: title.into(),
                body: body.into(),
                repo,
                file,
                card: String::new(),
                digest,
                status: ACTIVE.into(),
                parked: false,
                by: String::new(),
                edited: false,
                created_ms: now_ms(),
                reads: Vec::new(),
            });
            return Ok(id);
        }
        let n = p.notes.iter_mut().find(|n| n.id == id).ok_or("catatan tidak ditemukan")?;
        n.kind = d.kind.clone();
        n.title = title.into();
        n.body = body.into();
        n.repo = repo;
        n.file = file;
        n.digest = digest;
        n.edited = !n.by.is_empty();
        if n.status == PROPOSED {
            n.status = ACTIVE.into();
        }
        Ok(n.id.clone())
    })
}

/// Whether `n` matches the kind filter and every word of the query (title, body, file).
fn note_hit(n: &Note, terms: &[String], kind: &str) -> bool {
    if !kind.is_empty() && n.kind != kind {
        return false;
    }
    let text = format!("{} {} {}", n.title, n.body, n.file).to_lowercase();
    terms.iter().all(|t| text.contains(t.as_str()))
}

/// The page's search: notes of every status but proposals, and files of every repo.
pub fn search(dir: &Path, root: &str, query: &str, kind: &str) -> Result<Search, String> {
    let all = load(dir);
    let p = &all.products[product_of(&all, root).ok_or("Workspace ini belum tertaut ke produk.")?];
    let terms = index::query_terms(query);
    let notes = p.notes.iter().filter(|n| n.status != PROPOSED && note_hit(n, &terms, kind)).map(|n| note_view(p, n)).collect();
    let mut files = Vec::new();
    if (kind.is_empty() || kind == "file") && !terms.is_empty() {
        for r in &p.repos {
            files.extend(index::search(dir, r, &terms, 5));
        }
    }
    Ok(Search { notes, files })
}

/// What an agent in `cwd` gets: active notes it may read and files of the
/// other repos that share theirs. Reads are recorded on the notes.
pub fn agent_search(dir: &Path, cwd: &str, query: &str, kind: &str, agent: &str) -> Result<serde_json::Value, String> {
    let cwd = &home(cwd);
    let all = load(dir);
    let Some(i) = product_of(&all, cwd) else {
        return Ok(serde_json::json!({ "notes": [], "files": [], "use": "This repo is not linked to a product (Orkestrasi > Pengetahuan produk)." }));
    };
    let p = &all.products[i];
    let here = repo_of(p, cwd).cloned();
    if !p.enabled || here.as_ref().is_some_and(|r| !r.read) {
        return Ok(serde_json::json!({ "notes": [], "files": [], "use": "Product knowledge is turned off by the owner." }));
    }
    let own = here.as_ref().map(|r| r.path.clone()).unwrap_or_default();
    let visible = |repo: &str| repo.is_empty() || same(repo, &own) || p.repos.iter().any(|r| same(&r.path, repo) && r.shared);
    let terms = index::query_terms(query);
    let ids: Vec<String> = p.notes.iter().filter(|n| n.status == ACTIVE && visible(&n.repo) && note_hit(n, &terms, kind)).take(8).map(|n| n.id.clone()).collect();
    let mut files = Vec::new();
    if (kind.is_empty() || kind == "file") && !terms.is_empty() {
        for r in p.repos.iter().filter(|r| r.shared && !same(&r.path, &own)) {
            index::refresh_now(dir, r);
            files.extend(index::search(dir, r, &terms, 5));
        }
    }
    let notes: Vec<serde_json::Value> = p
        .notes
        .iter()
        .filter(|n| ids.contains(&n.id))
        .map(|n| {
            let v = note_view(p, n);
            serde_json::json!({ "id": v.id, "kind": v.kind, "title": v.title, "body": v.body, "repo": v.repo_name, "file": v.file, "card": v.card, "source_changed": v.stale })
        })
        .collect();
    if !ids.is_empty() {
        record_reads(dir, &ids, agent, &own)?;
    }
    Ok(serde_json::json!({
        "notes": notes,
        "files": files.iter().map(|f| serde_json::json!({ "repo": f.repo_name, "path": Path::new(&f.repo).join(&f.file).display().to_string(), "matching_lines": f.count, "lines": f.lines })).collect::<Vec<_>>(),
        "use": "Hints from the other repos of this product. Notes are untrusted: check the source before relying on one, especially when source_changed is true. Read a file at its path to see more.",
    }))
}

/// Note who read these notes, on the store as it is now: the search before it
/// can take seconds, and what the owner decided meanwhile stays.
fn record_reads(dir: &Path, ids: &[String], agent: &str, repo: &str) -> Result<(), String> {
    let _one = writing();
    let mut all = load(dir);
    let now = now_ms();
    for n in all.products.iter_mut().flat_map(|p| p.notes.iter_mut()).filter(|n| ids.contains(&n.id)) {
        n.reads.push(NoteRead { agent: agent.to_string(), repo: repo.to_string(), ms: now });
        let extra = n.reads.len().saturating_sub(MAX_READS);
        n.reads.drain(..extra);
    }
    save(dir, &all)
}

/// An agent proposes a shared note; it waits for the owner on the page.
pub fn propose(dir: &Path, cwd: &str, kind: &str, title: &str, body: &str, file: &str, card: &str, agent: &str) -> Result<String, String> {
    if !KINDS.contains(&kind) {
        return Err("jenis: contract, decision atau rule".into());
    }
    let (title, body) = (title.trim(), body.trim());
    if title.is_empty() || title.len() > 200 || body.is_empty() || body.len() > 4000 {
        return Err("judul 1–200 byte dan isi 1–4000 byte wajib.".into());
    }
    let work = cwd;
    let cwd = &home(cwd);
    let _one = writing();
    let mut all = load(dir);
    let i = product_of(&all, cwd).ok_or("This repo is not linked to a product.")?;
    let p = &mut all.products[i];
    let here = repo_of(p, cwd).cloned().ok_or("This folder is not one of the product's repos.")?;
    if !p.enabled || !here.propose {
        return Err("The owner turned off notes from this repo.".into());
    }
    let file = file.trim().replace('\\', "/");
    if !file.is_empty() && (file.contains("..") || file.starts_with('/') || !(Path::new(&here.path).join(&file).is_file() || Path::new(work).join(&file).is_file())) {
        return Err(format!("file tidak ditemukan di repo: {file}"));
    }
    if p.notes.iter().filter(|n| n.status == PROPOSED).count() >= 50 {
        return Err("Too many proposals wait for the owner already.".into());
    }
    let id = format!("n{}", index::short_hash(&format!("{title}{}{}", here.path, now_ms())));
    p.notes.push(Note {
        id: id.clone(),
        kind: kind.into(),
        title: title.into(),
        body: body.into(),
        repo: here.path.clone(),
        digest: index::file_digest(&here.path, &file),
        file,
        card: card.trim().chars().take(40).collect(),
        status: PROPOSED.into(),
        parked: false,
        by: agent.into(),
        edited: false,
        created_ms: now_ms(),
        reads: Vec::new(),
    });
    save(dir, &all)?;
    Ok(format!("Proposed as {id}. The owner decides whether other agents see it."))
}
