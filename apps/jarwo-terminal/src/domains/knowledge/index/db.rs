//! A repo's index on disk: one small SQLite file. `files` holds each file's
//! size and time, `docs` which words are in it (a contentless FTS5 table: the
//! words and their places, not the text), `defs` the names it defines.
//! Connections are short: opened, used and closed, so the file can be deleted.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension};

/// Another layout of the tables: an index of an older one is built again.
const LAYOUT: i64 = 1;
/// A file's path says more than one mention in its text.
const PATH_WEIGHT: f64 = 4.0;

pub struct Doc {
    pub path: String,
    pub size: u64,
    pub modified_ms: u64,
    pub text: String,
}

/// Size and modified time per file.
pub type Files = BTreeMap<String, (u64, u64)>;

fn open(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open(path)?;
    db.busy_timeout(Duration::from_secs(5))?;
    Ok(db)
}

/// The index when there is one of this layout.
fn existing(path: &Path) -> Option<Connection> {
    if !path.is_file() {
        return None;
    }
    let db = open(path).ok()?;
    let layout: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0)).ok()?;
    (layout == LAYOUT).then_some(db)
}

pub fn files(path: &Path) -> Option<Files> {
    let db = existing(path)?;
    let mut q = db.prepare("SELECT path, size, modified_ms FROM files").ok()?;
    let rows = q.query_map([], |r| Ok((r.get::<_, String>(0)?, (r.get::<_, i64>(1)? as u64, r.get::<_, i64>(2)? as u64)))).ok()?;
    rows.collect::<rusqlite::Result<_>>().ok()
}

/// How many files it holds and when it last changed.
pub fn stats(path: &Path) -> (usize, u64) {
    let read = |db: Connection| {
        db.query_row("SELECT (SELECT count(*) FROM files), (SELECT updated_ms FROM state)", [], |r| Ok((r.get::<_, i64>(0)? as usize, r.get::<_, i64>(1)? as u64))).ok()
    };
    existing(path).and_then(read).unwrap_or_default()
}

/// Put the changed files in and take the removed ones out, all or nothing.
pub fn write(path: &Path, changed: &[Doc], removed: &[String], now: u64) -> Result<(), String> {
    if existing(path).is_none() && path.exists() {
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    save(path, changed, removed, now).map_err(|e| e.to_string())
}

fn save(path: &Path, changed: &[Doc], removed: &[String], now: u64) -> rusqlite::Result<()> {
    let mut db = open(path)?;
    let tx = db.transaction()?;
    tx.execute_batch(&format!(
        "CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, size INTEGER NOT NULL, modified_ms INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS defs (name TEXT NOT NULL, file INTEGER NOT NULL);
         CREATE INDEX IF NOT EXISTS defs_name ON defs (name);
         CREATE INDEX IF NOT EXISTS defs_file ON defs (file);
         CREATE TABLE IF NOT EXISTS state (updated_ms INTEGER NOT NULL);
         CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5 (path, body, content='', contentless_delete=1);
         PRAGMA user_version = {LAYOUT};"
    ))?;
    {
        let mut find = tx.prepare("SELECT id FROM files WHERE path = ?1")?;
        let mut drop_doc = tx.prepare("DELETE FROM docs WHERE rowid = ?1")?;
        let mut drop_defs = tx.prepare("DELETE FROM defs WHERE file = ?1")?;
        let mut drop_file = tx.prepare("DELETE FROM files WHERE id = ?1")?;
        let mut add_file = tx.prepare("INSERT INTO files (path, size, modified_ms) VALUES (?1, ?2, ?3)")?;
        let mut add_doc = tx.prepare("INSERT INTO docs (rowid, path, body) VALUES (?1, ?2, ?3)")?;
        let mut add_def = tx.prepare("INSERT INTO defs (name, file) VALUES (?1, ?2)")?;
        for name in changed.iter().map(|d| &d.path).chain(removed) {
            let Some(id) = find.query_row([name], |r| r.get::<_, i64>(0)).optional()? else { continue };
            drop_doc.execute([id])?;
            drop_defs.execute([id])?;
            drop_file.execute([id])?;
        }
        for d in changed {
            add_file.execute(params![d.path, d.size as i64, d.modified_ms as i64])?;
            let id = tx.last_insert_rowid();
            add_doc.execute(params![id, d.path, d.text])?;
            for name in definitions(&d.text) {
                add_def.execute(params![name, id])?;
            }
        }
    }
    if !removed.is_empty() {
        // Deleted words otherwise stay in the file until SQLite merges them away.
        tx.execute("INSERT INTO docs (docs) VALUES ('optimize')", [])?;
    }
    tx.execute("DELETE FROM state", [])?;
    tx.execute("INSERT INTO state (updated_ms) VALUES (?1)", [now as i64])?;
    tx.commit()
}

/// The name a line defines, lowercase: `fn x`, `class X`, `const x =` and the like.
pub fn defined(line: &str) -> Option<String> {
    const KEYWORDS: &[&str] = &["fn", "function", "def", "func", "fun", "class", "struct", "enum", "trait", "interface", "type", "mod", "const", "static", "let", "var"];
    const BEFORE: &[&str] = &["pub", "export", "default", "async", "unsafe", "abstract", "public", "private", "protected", "final", "sealed", "override", "suspend", "extern", "data"];
    // A local variable is no definition anyone looks up.
    let indented = line.starts_with([' ', '\t']);
    let mut words = line.split_whitespace().skip_while(|w| BEFORE.contains(w) || w.starts_with("pub("));
    let keyword = words.next()?;
    if !KEYWORDS.contains(&keyword) || (indented && matches!(keyword, "const" | "static" | "let" | "var" | "type" | "mod")) {
        return None;
    }
    let name: String = words.next()?.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
    (name.chars().count() >= 3).then(|| name.to_lowercase())
}

fn definitions(text: &str) -> HashSet<String> {
    text.lines().filter_map(defined).collect()
}

/// A file that matches: how well (higher is better), and how many of the terms it has.
pub struct Ranked {
    pub path: String,
    pub score: f64,
    pub terms: usize,
    /// It defines one of the names asked for.
    pub defines: bool,
}

/// The files with any of `terms`, best first. `names` are the words of the
/// query that may be a definition's name.
pub fn rank(path: &Path, terms: &[String], names: &[String], limit: usize) -> Vec<Ranked> {
    existing(path).and_then(|db| ranked(&db, terms, names, limit).ok()).unwrap_or_default()
}

fn ranked(db: &Connection, terms: &[String], names: &[String], limit: usize) -> rusqlite::Result<Vec<Ranked>> {
    // Terms are letters, digits and `_` only (index::words), so quoting them is enough.
    let quoted: Vec<String> = terms.iter().map(|t| format!("\"{t}\"")).collect();
    let mut has: HashMap<i64, usize> = HashMap::new();
    let mut one = db.prepare("SELECT rowid FROM docs WHERE docs MATCH ?1")?;
    for q in &quoted {
        for id in one.query_map([q], |r| r.get::<_, i64>(0))? {
            *has.entry(id?).or_default() += 1;
        }
    }
    let mut defining: HashSet<i64> = HashSet::new();
    let mut def = db.prepare("SELECT file FROM defs WHERE name = ?1")?;
    for name in names {
        for id in def.query_map([name], |r| r.get::<_, i64>(0))? {
            defining.insert(id?);
        }
    }
    let mut q = db.prepare("SELECT docs.rowid, files.path, -bm25(docs, ?2, 1.0) AS score FROM docs JOIN files ON files.id = docs.rowid WHERE docs MATCH ?1 ORDER BY score DESC, files.path")?;
    let rows = q.query_map(params![quoted.join(" OR "), PATH_WEIGHT], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, f64>(2)?)))?;
    let mut out = Vec::new();
    for row in rows {
        let (id, path, score) = row?;
        out.push(Ranked { path, score, terms: has.get(&id).copied().unwrap_or_default(), defines: defining.contains(&id) });
    }
    // Definitions first; the rest stays in order of its score.
    out.sort_by_key(|r| !r.defines);
    out.truncate(limit);
    Ok(out)
}
