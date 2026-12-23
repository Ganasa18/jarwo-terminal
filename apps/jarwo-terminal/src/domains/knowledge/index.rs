//! The incremental repo index: per file its size, modified time and the words
//! in it, kept in the app's config folder (`knowledge-index/<hash>.json`).
//! A refresh walks the repo and rereads only the files whose size or time
//! changed, so after the first pass it costs a directory walk. No file text is
//! kept, only lowercase words; a search reads the few files that match to show
//! their lines. Secrets files (no text extension, `.env`, keys) are skipped.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::model::{FileHit, LinkedRepo};
use super::store;
use crate::domains::workspace::files::{has_ext, rel, walk};
use crate::helpers::time::now_ms;

const MAX_FILES: usize = 20_000;
const MAX_DEPTH: usize = 14;
const MAX_BYTES: u64 = 512 * 1024;
const MAX_TERMS: usize = 600;
/// The page and the background pass check a repo again at most this often (a search always checks).
const AGAIN_MS: u64 = 30_000;
/// How long a search waits for a refresh that already runs.
const WAIT: Duration = Duration::from_secs(3);
/// The background pass: first after the app has settled, then this often.
const FIRST_PASS: Duration = Duration::from_secs(60);
const PASS_EVERY: Duration = Duration::from_secs(5 * 60);
const TEXT: &[&str] = &[
    "rs", "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "java", "kt", "kts", "swift", "dart", "c", "h", "cc", "cpp", "hpp", "cs", "rb", "php", "md",
    "txt", "json", "yaml", "yml", "toml", "html", "css", "scss", "sql", "sh", "ps1", "vue", "svelte", "xml", "gradle", "proto", "graphql",
];

#[derive(Serialize, Deserialize, Default)]
pub struct Index {
    #[serde(default)]
    pub files: BTreeMap<String, Entry>,
    #[serde(default)]
    pub updated_ms: u64,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Entry {
    pub size: u64,
    pub modified_ms: u64,
    #[serde(default)]
    pub terms: Vec<String>,
}

#[derive(Debug, PartialEq)]
pub struct Refresh {
    pub files: usize,
    pub changed: usize,
    pub removed: usize,
}

/// A repo's indexing now (for the page).
#[derive(Clone, Default)]
pub struct Run {
    pub running: bool,
    pub pending: usize,
    pub last_ms: u64,
    pub error: String,
}

static RUNS: Mutex<Option<HashMap<String, Run>>> = Mutex::new(None);

fn key(repo: &str) -> String {
    repo.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

pub fn short_hash(text: &str) -> String {
    let digest = Sha256::digest(text.as_bytes());
    digest.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

fn index_path(dir: &Path, repo: &str) -> PathBuf {
    dir.join("knowledge-index").join(format!("{}.json", short_hash(&key(repo))))
}

pub fn load(dir: &Path, repo: &str) -> Index {
    std::fs::read(index_path(dir, repo)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn save(dir: &Path, repo: &str, index: &Index) -> Result<(), String> {
    let path = index_path(dir, repo);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec(index).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&path, &bytes, "knowledge-index")
}

/// Forget a repo's index (unlinked, or "Indeks ulang semua").
pub fn clear(dir: &Path, repo: &str) {
    let _ = std::fs::remove_file(index_path(dir, repo));
    if let Some(runs) = RUNS.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        runs.remove(&key(repo));
    }
}

/// Whether the owner left `rel` out: `dir/` (a folder anywhere), `*.ext`, or a path.
pub fn excluded(rel: &str, patterns: &[String]) -> bool {
    patterns.iter().map(|p| p.trim()).filter(|p| !p.is_empty()).any(|p| {
        if let Some(dir) = p.strip_suffix('/') {
            let dir = dir.trim_start_matches("./");
            rel.starts_with(&format!("{dir}/")) || rel.contains(&format!("/{dir}/"))
        } else if let Some(tail) = p.strip_prefix('*') {
            rel.ends_with(tail)
        } else {
            rel == p || rel.starts_with(&format!("{p}/"))
        }
    })
}

fn readable(path: &Path) -> bool {
    let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    has_ext(path, TEXT) && !name.starts_with(".env") && !name.contains("secret") && !name.contains("credential")
}

fn modified_ms(meta: &std::fs::Metadata) -> u64 {
    meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)
}

/// Words a file or a query is made of: letters, digits and `_`, lowercase.
pub fn words(text: &str, min: usize) -> impl Iterator<Item = String> + '_ {
    text.split(|c: char| !(c.is_alphanumeric() || c == '_')).filter(move |w| w.chars().count() >= min && w.len() <= 64).map(str::to_lowercase)
}

fn terms(text: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    words(text, 3).filter(|w| seen.insert(w.clone())).take(MAX_TERMS).collect()
}

/// The terms a search looks for (at most 16).
pub fn query_terms(query: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    words(query, 2).filter(|w| seen.insert(w.clone())).take(16).collect()
}

/// Walk the repo and reread what changed. `progress` hears how many files are being reread.
pub fn refresh(dir: &Path, repo: &LinkedRepo, progress: &dyn Fn(usize)) -> Result<Refresh, String> {
    let root = Path::new(&repo.path);
    if !root.is_dir() {
        return Err("folder repo tidak ditemukan".into());
    }
    let old = load(dir, &repo.path);
    let found = walk(root, MAX_DEPTH, MAX_FILES, &|p| readable(p) && !excluded(&rel(root, p), &repo.exclude));
    let mut fresh = Vec::new();
    let mut files = BTreeMap::new();
    for path in found {
        let Ok(meta) = std::fs::metadata(&path) else { continue };
        let name = rel(root, &path);
        let (size, modified) = (meta.len(), modified_ms(&meta));
        match old.files.get(&name) {
            Some(e) if e.size == size && e.modified_ms == modified => {
                files.insert(name, e.clone());
            }
            _ => fresh.push((name, path, size, modified)),
        }
    }
    progress(fresh.len());
    let changed = fresh.len();
    for (name, path, size, modified) in fresh {
        let text = if size <= MAX_BYTES { std::fs::read(&path).ok().and_then(|b| String::from_utf8(b).ok()) } else { None };
        files.insert(name, Entry { size, modified_ms: modified, terms: text.as_deref().map(terms).unwrap_or_default() });
    }
    let removed = old.files.keys().filter(|k| !files.contains_key(*k)).count();
    let index = Index { files, updated_ms: now_ms() };
    let count = index.files.len();
    // Nothing changed: the file stays as it is (the run keeps the time checked).
    if changed > 0 || removed > 0 || old.updated_ms == 0 {
        save(dir, &repo.path, &index)?;
    }
    Ok(Refresh { files: count, changed, removed })
}

pub fn run_of(repo: &str) -> Run {
    RUNS.lock().unwrap_or_else(|e| e.into_inner()).as_ref().and_then(|r| r.get(&key(repo)).cloned()).unwrap_or_default()
}

fn set_run(repo: &str, change: impl FnOnce(&mut Run)) {
    let mut guard = RUNS.lock().unwrap_or_else(|e| e.into_inner());
    change(guard.get_or_insert_with(HashMap::new).entry(key(repo)).or_default());
}

/// Claim the repo for one refresh; false when one runs already.
fn claim(repo: &str) -> bool {
    let mut guard = RUNS.lock().unwrap_or_else(|e| e.into_inner());
    let run = guard.get_or_insert_with(HashMap::new).entry(key(repo)).or_default();
    if run.running {
        return false;
    }
    run.running = true;
    run.pending = 0;
    true
}

/// Refresh now, unless the owner paused it. When one runs already (the
/// background pass), wait for it a moment instead of searching an old index.
pub fn refresh_now(dir: &Path, repo: &LinkedRepo) {
    if repo.paused {
        return;
    }
    if !claim(&repo.path) {
        let start = std::time::Instant::now();
        while run_of(&repo.path).running && start.elapsed() < WAIT {
            std::thread::sleep(Duration::from_millis(50));
        }
        return;
    }
    let path = repo.path.clone();
    let done = refresh(dir, repo, &|n| set_run(&path, |r| r.pending = n));
    set_run(&repo.path, |r| {
        r.running = false;
        r.pending = 0;
        r.last_ms = now_ms();
        r.error = done.err().unwrap_or_default();
    });
}

/// Refresh in the background when it has not been checked lately.
pub fn kick(dir: &Path, repo: &LinkedRepo) {
    let run = run_of(&repo.path);
    if repo.paused || run.running || now_ms().saturating_sub(run.last_ms) < AGAIN_MS {
        return;
    }
    let (dir, repo) = (dir.to_path_buf(), repo.clone());
    std::thread::spawn(move || refresh_now(&dir, &repo));
}

/// Keep every linked repo's index fresh while the app runs, so an agent's
/// first search rereads a few files and not a day of changes.
pub fn watch(dir: PathBuf) {
    let _ = std::thread::Builder::new().name("knowledge-index".into()).spawn(move || {
        std::thread::sleep(FIRST_PASS);
        loop {
            pass(&dir);
            std::thread::sleep(PASS_EVERY);
        }
    });
}

/// One background pass, repo by repo: products the owner turned off, paused
/// repos and folders that are not there now are left alone.
pub fn pass(dir: &Path) {
    let repos: Vec<LinkedRepo> = store::load(dir).products.into_iter().filter(|p| p.enabled).flat_map(|p| p.repos).collect();
    for repo in repos.iter().filter(|r| Path::new(&r.path).is_dir()) {
        let run = run_of(&repo.path);
        if run.running || now_ms().saturating_sub(run.last_ms) < AGAIN_MS {
            continue;
        }
        // The owner may have changed the repo's settings since the list was read.
        let Some(now) = linked(dir, &repo.path) else { continue };
        refresh_now(dir, &now);
        // Unlinked, or its patterns changed, while it was read: what was just
        // saved is not the owner's choice any more.
        if linked(dir, &repo.path).is_none_or(|after| after.exclude != now.exclude) {
            clear(dir, &repo.path);
        }
    }
}

/// The repo as the owner has it linked now.
fn linked(dir: &Path, path: &str) -> Option<LinkedRepo> {
    store::load(dir).products.into_iter().flat_map(|p| p.repos).find(|r| store::same(&r.path, path))
}

/// Files of `repo` that have most of `terms`, best first, with their matching lines.
pub fn search(dir: &Path, repo: &LinkedRepo, terms: &[String], limit: usize) -> Vec<FileHit> {
    if terms.is_empty() {
        return Vec::new();
    }
    let index = load(dir, &repo.path);
    let mut scored: Vec<(usize, &String)> = index
        .files
        .iter()
        .filter(|(name, _)| !excluded(name, &repo.exclude))
        .map(|(name, e)| {
            let lower = name.to_lowercase();
            (terms.iter().filter(|t| lower.contains(t.as_str()) || e.terms.iter().any(|w| w == *t)).count(), name)
        })
        .filter(|(score, _)| *score * 2 > terms.len() || (*score > 0 && terms.len() == 1))
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(b.1)));
    scored
        .into_iter()
        .take(limit)
        .map(|(_, name)| {
            let text = std::fs::read(Path::new(&repo.path).join(name)).ok().and_then(|b| String::from_utf8(b).ok()).unwrap_or_default();
            let mut lines = Vec::new();
            let mut count = 0;
            for (n, line) in text.lines().enumerate() {
                let lower = line.to_lowercase();
                if terms.iter().any(|t| lower.contains(t.as_str())) {
                    count += 1;
                    if lines.len() < 3 {
                        lines.push((n + 1, line.trim().chars().take(160).collect()));
                    }
                }
            }
            FileHit { repo: repo.path.clone(), repo_name: repo.name.clone(), file: name.clone(), lines, count }
        })
        .collect()
}

/// sha256 of a file, hex ("" when it cannot be read).
pub fn file_digest(repo: &str, file: &str) -> String {
    if file.is_empty() || file.contains("..") {
        return String::new();
    }
    std::fs::read(Path::new(repo).join(file)).map(|b| Sha256::digest(&b).iter().map(|x| format!("{x:02x}")).collect()).unwrap_or_default()
}

#[cfg(test)]
mod evaluation;
