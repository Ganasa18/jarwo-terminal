//! The incremental repo index: per file its size, modified time, the words in
//! it and the names it defines, kept in the app's config folder
//! (`knowledge-index/<hash>.db`, index/db.rs). A refresh walks the repo and
//! rereads only the files whose size or time changed, so after the first pass it
//! costs a directory walk. No file text is kept; a search reads the few files
//! that match to show their lines. Secrets files (no text extension, `.env`,
//! keys) are skipped.

mod db;
mod indonesian;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use sha2::{Digest, Sha256};

use super::model::{FileHit, LinkedRepo};
use super::store;
use crate::domains::workspace::files::{has_ext, rel, walk};
use crate::helpers::time::now_ms;

const MAX_FILES: usize = 20_000;
const MAX_DEPTH: usize = 14;
const MAX_BYTES: u64 = 512 * 1024;
/// The page and the background pass check a repo again at most this often (a search always checks).
const AGAIN_MS: u64 = 30_000;
/// How long a search waits for a refresh that already runs.
const WAIT: Duration = Duration::from_secs(3);
/// The background pass: first after the app has settled, then this often.
const FIRST_PASS: Duration = Duration::from_secs(60);
const PASS_EVERY: Duration = Duration::from_secs(5 * 60);
/// A file must have at least one in this many of the query's terms…
const MIN_SHARE: usize = 3;
/// …and score at least this much of the best file's score.
const NEAR_BEST: f64 = 0.4;
/// Files read and written in one go.
const BATCH: usize = 400;
/// What a search shows of a file.
const MAX_LINES: usize = 3;
const LINE_CHARS: usize = 160;
const TEXT: &[&str] = &[
    "rs", "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "java", "kt", "kts", "swift", "dart", "c", "h", "cc", "cpp", "hpp", "cs", "rb", "php", "md",
    "txt", "json", "yaml", "yml", "toml", "html", "css", "scss", "sql", "sh", "ps1", "vue", "svelte", "xml", "gradle", "proto", "graphql",
];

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
    dir.join("knowledge-index").join(format!("{}.db", short_hash(&key(repo))))
}

/// How many files the index holds, and when it last changed.
pub fn stats(dir: &Path, repo: &str) -> (usize, u64) {
    db::stats(&index_path(dir, repo))
}

/// Forget a repo's index (unlinked, or "Indeks ulang semua").
pub fn clear(dir: &Path, repo: &str) {
    let path = index_path(dir, repo);
    // The one from before it was a database.
    let _ = std::fs::remove_file(path.with_extension("json"));
    // Windows refuses while a search has it open: that is over in a moment.
    for _ in 0..40 {
        match std::fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => std::thread::sleep(Duration::from_millis(50)),
            _ => break,
        }
    }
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
    let path = index_path(dir, &repo.path);
    let old = db::files(&path);
    let found = walk(root, MAX_DEPTH, MAX_FILES, &|p| readable(p) && !excluded(&rel(root, p), &repo.exclude));
    let count = found.len();
    let mut fresh = Vec::new();
    let mut seen = HashSet::new();
    for file in found {
        let Ok(meta) = std::fs::metadata(&file) else { continue };
        let name = rel(root, &file);
        let now = (meta.len(), modified_ms(&meta));
        if old.as_ref().and_then(|o| o.get(&name)) != Some(&now) {
            fresh.push((name.clone(), file, now));
        }
        seen.insert(name);
    }
    progress(fresh.len());
    let changed = fresh.len();
    let removed: Vec<String> = old.iter().flat_map(|o| o.keys()).filter(|k| !seen.contains(*k)).cloned().collect();
    // Nothing changed: the file stays as it is (the run keeps the time checked).
    if changed == 0 && removed.is_empty() && old.is_some() {
        return Ok(Refresh { files: count, changed, removed: 0 });
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let _ = std::fs::remove_file(path.with_extension("json"));
    let read = |(name, file, (size, modified_ms)): (String, PathBuf, (u64, u64))| {
        let text = if size <= MAX_BYTES { std::fs::read(&file).ok().and_then(|b| String::from_utf8(b).ok()) } else { None };
        db::Doc { path: name, size, modified_ms, text: text.unwrap_or_default() }
    };
    // A part at a time: a large repo's text is never in memory at once.
    let mut fresh = fresh.into_iter().map(read);
    let mut gone = removed.as_slice();
    loop {
        let docs: Vec<db::Doc> = fresh.by_ref().take(BATCH).collect();
        db::write(&path, &docs, gone, now_ms())?;
        gone = &[];
        if docs.len() < BATCH {
            break;
        }
    }
    Ok(Refresh { files: count, changed, removed: removed.len() })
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

/// The words of a query that may name a definition: written like code
/// (`card_move`, `cardMove`), or the whole query.
fn names(query: &str) -> Vec<String> {
    let all: Vec<&str> = query.split(|c: char| !(c.is_alphanumeric() || c == '_')).filter(|w| w.chars().count() >= 3).collect();
    let coded = |w: &str| w.contains('_') || w.chars().skip(1).any(char::is_uppercase) && w.chars().any(char::is_lowercase);
    all.iter().filter(|w| all.len() == 1 || coded(w)).map(|w| w.to_lowercase()).collect()
}

/// Files of `repo` that fit the query, best first, with the lines that say most.
pub fn search(dir: &Path, repo: &LinkedRepo, query: &str, limit: usize) -> Vec<FileHit> {
    let terms = query_terms(query);
    if terms.is_empty() {
        return Vec::new();
    }
    let names = names(query);
    let ask = |terms: &[String]| {
        let found = db::rank(&index_path(dir, &repo.path), terms, &names, MAX_FILES);
        let best = found.iter().map(|r| r.score).fold(f64::MIN_POSITIVE, f64::max);
        found
            .into_iter()
            .filter(|r| !excluded(&r.path, &repo.exclude))
            // A few words of many, or far behind the best: noise an agent would have to read.
            .filter(|r| r.defines || (r.terms * MIN_SHARE >= terms.len() && r.score >= best * NEAR_BEST))
            .map(|r| db::Ranked { score: r.score / best, ..r })
            .collect::<Vec<_>>()
    };
    let mut found = ask(&terms);
    let mut terms = terms;
    if let Some(english) = indonesian::translated(&terms) {
        // Both ways of asking, each file by the one it fits best.
        for r in ask(&english) {
            match found.iter_mut().find(|f| f.path == r.path) {
                Some(f) => f.score = f.score.max(r.score),
                None => found.push(r),
            }
        }
        found.sort_by(|a, b| b.defines.cmp(&a.defines).then(b.score.total_cmp(&a.score)));
        terms.extend(english);
    }
    found
        .into_iter()
        .take(limit)
        .map(|r| {
            let text = std::fs::read(Path::new(&repo.path).join(&r.path)).ok().and_then(|b| String::from_utf8(b).ok()).unwrap_or_default();
            let (lines, count) = best_lines(&text, &terms, &names);
            FileHit { repo: repo.path.clone(), repo_name: repo.name.clone(), file: r.path, lines, count }
        })
        .collect()
}

/// Up to three lines with the most of the terms (a definition first), in file
/// order, and how many lines have any.
fn best_lines(text: &str, terms: &[String], names: &[String]) -> (Vec<(usize, String)>, usize) {
    let mut hits: Vec<(usize, usize, &str)> = Vec::new();
    for (n, line) in text.lines().enumerate() {
        let lower = line.to_lowercase();
        let score = terms.iter().filter(|t| lower.contains(t.as_str())).count();
        if score > 0 {
            let defines = db::defined(line).is_some_and(|d| names.contains(&d));
            hits.push((score + if defines { terms.len() } else { 0 }, n + 1, line));
        }
    }
    let count = hits.len();
    hits.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    hits.truncate(MAX_LINES);
    hits.sort_by_key(|h| h.1);
    (hits.into_iter().map(|(_, n, line)| (n, line.trim().chars().take(LINE_CHARS).collect())).collect(), count)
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
