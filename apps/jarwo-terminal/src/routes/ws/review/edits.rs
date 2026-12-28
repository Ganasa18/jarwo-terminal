//! What agents changed and the owner has not looked at yet, per session:
//! accept it or put it back, a part, a file or all of it. An edit is on disk
//! the moment the agent makes it; accepting only takes it off the list.
//!
//! Every edit in the agent's record is listed, also when the agent committed
//! it, when it lies outside the session's folder, when a card's worker made it
//! and while a turn still runs. Those that cannot be put back safely are
//! listed to read. Texts are kept in memory; which turns are decided is kept
//! on disk, so a restart does not ask again.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use serde_json::{json, Value};

use super::turns::{current_diff, equivalent, read, replace, Edit, Text};
use super::LIMIT;
use crate::domains::session::sessions::{self, SessionInfo};
use crate::helpers::diff::{fnv, parts, Part};
use crate::infra::platform;

/// One file of one turn, as the record tells it.
#[derive(Clone)]
pub(super) struct Step {
    path: String,
    /// Before and after; None when the record does not say.
    texts: Option<(Text, Text)>,
    patch: String,
    counts: (usize, usize),
    inside: bool,
}

impl From<&Edit> for Step {
    fn from(e: &Edit) -> Self {
        Self {
            path: e.path.to_string_lossy().replace('\\', "/"),
            texts: e.was.clone().zip(e.made.clone()),
            patch: e.patch.clone(),
            counts: (e.added, e.removed),
            inside: e.path.is_relative(),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Did { Kept, Reverted }

struct Item {
    /// What is still open: from `before` to `after`.
    texts: Option<(Text, Text)>,
    patch: String,
    counts: (usize, usize),
    /// How many separate places changed.
    parts: usize,
    inside: bool,
    /// Someone else changed the file between two of its turns.
    mixed: bool,
    /// The newest turn that changed it, and all of them.
    at: u64,
    turns: Vec<String>,
    did: Option<Did>,
    /// The texts before the owner's first decision, for "Batalkan".
    first: Option<(Text, Text)>,
    /// How far this file was decided before.
    prior: u64,
}

#[derive(Default)]
struct Ledger {
    root: PathBuf,
    items: BTreeMap<String, Item>,
    /// Turns already counted, oldest first, with their files.
    turns: Vec<(String, Vec<String>)>,
    /// What became of a turn's file, also after it left `items`.
    past: HashMap<(String, String), Did>,
    running: Vec<Step>,
}

static LEDGERS: LazyLock<Mutex<HashMap<String, Ledger>>> = LazyLock::new(Default::default);

/// Session → file → the turn (its start) up to which the owner decided.
type Marks = HashMap<String, BTreeMap<String, u64>>;
static MARKS: LazyLock<Mutex<Marks>> = LazyLock::new(|| {
    Mutex::new(std::fs::read(marks_file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default())
});

fn marks_file() -> PathBuf {
    platform::state_dir().join("agent-edits.json")
}

fn save_marks(marks: &mut Marks) {
    const SESSIONS: usize = 300;
    if marks.len() > SESSIONS {
        let mut ages: Vec<(u64, String)> = marks.iter().map(|(id, m)| (m.values().copied().max().unwrap_or(0), id.clone())).collect();
        ages.sort();
        for (_, id) in &ages[..marks.len() - SESSIONS] {
            marks.remove(id);
        }
    }
    // Lost marks only ask the owner again.
    if !cfg!(test) {
        if let Ok(bytes) = serde_json::to_vec(marks) {
            let _ = platform::atomic_write(&marks_file(), &bytes, "agent-edits");
        }
    }
}

fn ledger<'a>(all: &'a mut HashMap<String, Ledger>, id: &str, root: &Path) -> &'a mut Ledger {
    let own = all.entry(id.to_owned()).or_default();
    if own.root != root {
        *own = Ledger { root: root.into(), ..Default::default() };
    }
    own
}

/// A finished turn's files join the list, on top of what is still open.
pub(super) fn feed(id: &str, root: &Path, key: String, at: u64, steps: Vec<Step>) {
    let mut all = LEDGERS.lock().unwrap();
    if !cfg!(test) && !all.contains_key(id) {
        // Sessions the owner removed take their texts with them.
        all.retain(|id, _| sessions::get(id).is_some());
    }
    let own = ledger(&mut all, id, root);
    if own.turns.iter().any(|(k, _)| *k == key) {
        return;
    }
    let decided = MARKS.lock().unwrap().get(id).cloned().unwrap_or_default();
    let mut names = Vec::new();
    // New work: what was decided before leaves the list.
    own.items.retain(|_, item| item.did.is_none());
    for step in steps {
        names.push(step.path.clone());
        let prior = decided.get(&step.path).copied().unwrap_or(0);
        if prior >= at {
            continue;
        }
        let Some(item) = own.items.get_mut(&step.path) else {
            if !step.texts.as_ref().is_some_and(|(a, b)| equivalent(a, b)) {
                let mut item = Item { texts: step.texts, patch: step.patch, counts: step.counts, parts: 0, inside: step.inside, mixed: false, at, turns: vec![key.clone()], did: None, first: None, prior };
                item.recount();
                own.items.insert(step.path, item);
            }
            continue;
        };
        item.at = item.at.max(at);
        item.turns.push(key.clone());
        item.first = None;
        item.patch.push_str(&step.patch);
        item.counts = (item.counts.0 + step.counts.0, item.counts.1 + step.counts.1);
        match (&mut item.texts, step.texts) {
            (Some((_, after)), Some((was, made))) => {
                item.mixed |= !equivalent(after, &was);
                *after = made;
            }
            // Its result is not in the record: what is on disk is the best there is.
            (Some((_, after)), None) => {
                item.mixed = true;
                *after = read(root, Path::new(&step.path)).unwrap_or_else(|_| after.clone());
            }
            // The earlier step cannot be undone, so neither can both.
            (None, _) => {}
        }
        item.recount();
    }
    own.turns.push((key, names));
}

/// What the turn that is running did so far, to read.
pub(super) fn running(id: &str, root: &Path, steps: Vec<Step>) {
    let mut all = LEDGERS.lock().unwrap();
    if !steps.is_empty() || all.contains_key(id) {
        ledger(&mut all, id, root).running = steps;
    }
}

impl Item {
    fn recount(&mut self) {
        if let Some((before, after)) = &self.texts {
            let parts = pieces(before, after);
            self.parts = parts.len();
            let lines: Vec<String> = parts.into_iter().flat_map(|p| p.lines).collect();
            let count = |mark| lines.iter().filter(|l| l.starts_with(mark)).count();
            self.counts = (count('+'), count('-'));
        } else {
            self.parts = self.patch.lines().filter(|l| l.starts_with("@@ ")).count();
        }
    }

    /// Whether the file is not as the agent left it.
    fn moved(&self, disk: &Result<Text, String>) -> bool {
        self.mixed || !matches!((disk, &self.texts), (Ok(disk), Some((_, after))) if equivalent(disk, after))
    }

    /// Names the open change, so a decision is never about another one.
    fn stamp(&self) -> String {
        let (before, after) = self.texts.clone().unwrap_or_default();
        fnv(format!("{before:?}\0{after:?}\0{}", self.patch.len()).as_bytes())
    }
}

fn pieces(before: &Text, after: &Text) -> Vec<Part> {
    parts(before.as_deref().unwrap_or(""), after.as_deref().unwrap_or(""))
}

/// The line a part belongs to, as Git finds it: the nearest one above that is not indented.
fn heading(text: &Text, line: usize) -> String {
    let above: Vec<&str> = text.as_deref().unwrap_or("").lines().take(line).collect();
    above.iter().rev().find(|l| l.starts_with(|c: char| c.is_alphabetic() || c == '_' || c == '$'))
        .map(|l| format!(" {}", l.chars().take(80).collect::<String>().trim_end())).unwrap_or_default()
}

fn patch_of(before: &Text, after: &Text) -> (String, bool) {
    let mut out = String::new();
    for part in pieces(before, after) {
        let side = |r: &std::ops::Range<usize>| format!("{},{}", if r.is_empty() { r.start } else { r.start + 1 }, r.len());
        let text = format!("@@ -{} +{} @@{}\n{}\n", side(&part.old), side(&part.new), heading(after, part.new.start), part.lines.join("\n"));
        if out.len() + text.len() > LIMIT {
            return (out, true);
        }
        out.push_str(&text);
    }
    (out, false)
}

/// `into` with its lines `at` replaced by the lines `take` of `from`.
fn splice(into: &str, at: &std::ops::Range<usize>, from: &str, take: &std::ops::Range<usize>) -> String {
    let (into, from): (Vec<&str>, Vec<&str>) = (into.split_inclusive('\n').collect(), from.split_inclusive('\n').collect());
    let mut out = String::new();
    for line in into[..at.start].iter().chain(&from[take.clone()]).chain(&into[at.end..]) {
        if !out.is_empty() && !out.ends_with('\n') {
            out.push('\n');
        }
        out.push_str(line);
    }
    out
}

/// `text` with the line ends the file has on disk.
fn fit(text: &Text, disk: &Text) -> Text {
    let windows = disk.as_deref().is_some_and(|d| d.contains("\r\n"));
    text.as_ref().map(|t| if windows && !t.contains('\r') { t.replace('\n', "\r\n") } else { t.clone() })
}

fn write(root: &Path, path: &str, disk: &Text, next: &Text) -> Result<(), String> {
    if equivalent(disk, next) {
        return Ok(());
    }
    let path = Path::new(path);
    if let (None, Some(folder)) = (disk, root.join(path).parent()) {
        std::fs::create_dir_all(folder).map_err(|_| "write")?;
    }
    replace(root, path, disk, &fit(next, disk))
}

fn list(own: &mut Ledger, locked: bool) -> Value {
    let root = own.root.clone();
    let mut gone = Vec::new();
    let mut files = Vec::new();
    for (path, item) in &own.items {
        let disk = if item.inside { read(&root, Path::new(path)) } else { Err("outside".into()) };
        // Put back by hand, or by Git: nothing is left to decide.
        if let (None, Ok(disk), Some((before, _)), false) = (item.did, &disk, &item.texts, locked) {
            if equivalent(disk, before) {
                gone.push(path.clone());
                continue;
            }
        }
        let state = match &item.texts {
            Some((None, _)) => "new",
            Some((_, None)) => "gone",
            _ => "edit",
        };
        let restorable = !locked && item.inside && item.texts.is_some();
        files.push(json!({
            "path": path, "state": state, "add": item.counts.0, "del": item.counts.1, "stamp": item.stamp(),
            "did": match item.did { Some(Did::Kept) => "kept", Some(Did::Reverted) => "reverted", None => "" },
            "can_revert": restorable, "changed": restorable && item.did.is_none() && item.moved(&disk),
            "outside": !item.inside, "touched": item.first.is_some(), "parts": item.parts,
        }));
    }
    for path in gone {
        own.items.remove(&path);
    }
    for step in &own.running {
        files.push(json!({ "path": step.path, "state": "edit", "add": step.counts.0, "del": step.counts.1, "stamp": "", "did": "",
            "can_revert": false, "changed": false, "outside": !step.inside, "touched": false, "parts": 0, "running": true }));
    }
    let turns: Vec<Value> = own.turns.iter().map(|(key, names)| {
        let count = |did| names.iter().filter(|n| own.past.get(&(key.clone(), (*n).clone())) == Some(&did)).count();
        let waiting = own.items.values().filter(|i| i.did.is_none() && i.turns.contains(key)).count();
        json!({ "turn": key, "files": names.len(), "waiting": waiting, "kept": count(Did::Kept), "reverted": count(Did::Reverted) })
    }).collect();
    json!({ "files": files, "turns": turns, "locked": locked })
}

fn decide(own: &mut Ledger, path: &str, action: &str, body: &Value) -> Result<(), String> {
    let root = own.root.clone();
    let item = own.items.get_mut(path).ok_or("expired")?;
    let disk = if item.inside { read(&root, Path::new(path)) } else { Err("outside".into()) };
    if action == "undo" {
        let now = match (&item.did, &item.texts) {
            (Some(Did::Reverted), Some((before, _))) => before.clone(),
            (_, Some((_, after))) => after.clone(),
            _ => None,
        };
        if let Some(first) = item.first.clone() {
            if !equivalent(&now, &first.1) {
                let disk = disk?;
                if !equivalent(&disk, &now) {
                    return Err("changed".into());
                }
                write(&root, path, &disk, &first.1)?;
            }
            item.texts = Some(first);
        }
        item.first = None;
        item.did = None;
        item.recount();
        return Ok(());
    }
    if item.did.is_some() {
        return Err("expired".into());
    }
    if body["stamp"].as_str().is_some_and(|s| s != item.stamp()) {
        return Err("expired".into());
    }
    let Some((before, after)) = item.texts.clone() else {
        if action == "keep" {
            item.did = Some(Did::Kept);
            return Ok(());
        }
        return Err("unknown".into());
    };
    let part = match body["part"].as_u64() {
        Some(n) => {
            let all = pieces(&before, &after);
            let part = all.get(n as usize).cloned().ok_or("expired")?;
            // The last open part is the file.
            (all.len() > 1).then_some(part)
        }
        None => None,
    };
    let (old, new) = (before.clone().unwrap_or_default(), after.clone().unwrap_or_default());
    match (action, part) {
        ("keep", None) => item.did = Some(Did::Kept),
        ("keep", Some(p)) => item.texts = Some((Some(splice(&old, &p.old, &new, &p.new)), after.clone())),
        ("revert", part) => {
            let disk = disk?;
            if item.moved(&Ok(disk.clone())) && (part.is_some() || body["force"] != true) {
                return Err("changed".into());
            }
            match part {
                Some(p) => {
                    let next = Some(splice(&new, &p.new, &old, &p.old));
                    write(&root, path, &disk, &next)?;
                    item.texts = Some((before.clone(), next));
                }
                None => {
                    write(&root, path, &disk, &before)?;
                    item.did = Some(Did::Reverted);
                    // "Batalkan" brings newer edits back too.
                    item.first.get_or_insert((before.clone(), disk));
                }
            }
        }
        _ => return Err("action".into()),
    }
    item.first.get_or_insert((before, after));
    item.recount();
    Ok(())
}

/// Remembers (or takes back) that the owner decided on a file.
fn mark(id: &str, own: &mut Ledger, path: &str) {
    let Some(item) = own.items.get(path) else { return };
    for key in &item.turns {
        let at = (key.clone(), path.to_owned());
        match item.did {
            Some(did) => own.past.insert(at, did),
            None => own.past.remove(&at),
        };
    }
    let mut marks = MARKS.lock().unwrap();
    let files = marks.entry(id.to_owned()).or_default();
    files.insert(path.to_owned(), if item.did.is_some() { item.at } else { item.prior });
    save_marks(&mut marks);
}

/// `edits` lists them, `edit_diff` is one file's patch, `edit_decide` accepts or
/// puts back (`action` keep, revert or undo; without a `path`: all that is open).
pub(crate) fn handle(info: &SessionInfo, root: &Path, body: &Value) -> Result<Value, String> {
    if platform::refused(root) {
        return Err("unavailable".into());
    }
    let mut all = LEDGERS.lock().unwrap();
    let own = ledger(&mut all, &info.id, root);
    let path = body["path"].as_str();
    match body["type"].as_str().unwrap_or_default() {
        "edits" => {
            let mut out = list(own, info.managed);
            if body["others"] == true {
                drop(all);
                out["others"] = json!(others(root, &out));
            }
            return Ok(out);
        }
        "edit_diff" => return diff(own, path.ok_or("path")?, body["running"] == true),
        "edit_decide" => {}
        _ => return Err("type".into()),
    }
    let action = body["action"].as_str().unwrap_or_default();
    if info.managed {
        return Err("locked".into());
    }
    if action != "keep" && info.alive && matches!(info.state.as_str(), "busy" | "ask") {
        return Err("busy".into());
    }
    let mut left = 0;
    if let Some(path) = path {
        decide(own, path, action, body)?;
        mark(&info.id, own, path);
    } else {
        let open: Vec<String> = own.items.iter().filter(|(_, i)| i.did.is_none()).map(|(p, _)| p.clone()).collect();
        for path in open {
            match decide(own, &path, action, &Value::Null) {
                Ok(()) => mark(&info.id, own, &path),
                Err(_) => left += 1,
            }
        }
    }
    let mut out = list(own, false);
    out["left"] = json!(left);
    Ok(out)
}

fn diff(own: &Ledger, path: &str, running: bool) -> Result<Value, String> {
    if running {
        let step = own.running.iter().find(|s| s.path == path).ok_or("expired")?;
        return Ok(json!({ "patch": step.patch, "stamp": "", "parts": false, "hidden": step.patch.is_empty() }));
    }
    let item = own.items.get(path).ok_or("expired")?;
    let Some((before, after)) = &item.texts else {
        return Ok(json!({ "patch": item.patch, "stamp": item.stamp(), "parts": false, "hidden": item.patch.is_empty() }));
    };
    let (patch, truncated) = patch_of(before, after);
    let disk = if item.inside { read(&own.root, Path::new(path)) } else { Err("outside".into()) };
    let mut out = json!({ "patch": patch, "truncated": truncated, "stamp": item.stamp(), "parts": item.did.is_none() && item.inside && !item.moved(&disk) });
    if let (Ok(disk), None) = (&disk, item.did) {
        if !equivalent(disk, after) {
            out["newer"] = json!(current_diff(after, disk));
        }
    }
    Ok(out)
}

/// Changed files Git sees that no agent's record names: made by a command, or by hand.
fn others(root: &Path, out: &Value) -> usize {
    let listed: HashSet<&str> = out["files"].as_array().into_iter().flatten().filter_map(|f| f["path"].as_str()).collect();
    let Ok((prefix, _)) = super::git(root, &["rev-parse", "--show-prefix"], 8192) else { return 0 };
    let prefix = String::from_utf8_lossy(&prefix).trim().to_owned();
    let Ok((status, _)) = super::git(root, &["status", "--porcelain=v1", "-z", "-uall", "--", "."], LIMIT) else { return 0 };
    super::status_rows(&status).unwrap_or_default().iter()
        .filter(|row| row["path"].as_str().is_some_and(|p| !listed.contains(p.strip_prefix(prefix.as_str()).unwrap_or(p)))).count()
}

#[cfg(test)]
pub(super) fn sample_session(id: &str, state: &str) -> SessionInfo {
    serde_json::from_value(json!({ "id": id, "title": "", "agent": "claude", "workspace": "", "cwd": "", "managed": false, "branch": "", "state": state,
        "detail": "", "started_ms": 0, "last_ms": 0, "chain": [], "turns": 0, "alive": true })).unwrap()
}

#[cfg(test)]
#[path = "edits_tests.rs"]
mod tests;
