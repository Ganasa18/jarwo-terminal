//! Completed edits come from the agent's own record: Codex FileChange events,
//! or the edit results of Claude Code, Pi and OpenCode (domains/session/journal.rs).
//! A working tree snapshot alone cannot identify the agent that made a change.
use super::{git, relative_path, LIMIT};
use crate::domains::session::{sessions, transcript::Journal};
use crate::helpers::{diff, time::now_ms};
use crate::infra::platform;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
};

type Text = Option<String>;
const MAX_BYTES: usize = 32 * 1024 * 1024;
const MAX_FILES: usize = 8000;
#[derive(Default)]
struct Baseline {
    root: PathBuf,
    at: u64,
    key: String,
    files: HashMap<PathBuf, Text>,
    complete: bool,
    bytes: usize,
}
struct Edit {
    path: PathBuf,
    patch: String,
    before: Text,
    after: Text,
    verified: bool,
    restored: bool,
    added: usize,
    removed: usize,
}
struct Review {
    id: String,
    key: String,
    root: PathBuf,
    at: u64,
    files: Vec<Edit>,
    partial: bool,
}
#[derive(Default)]
struct Store {
    active: HashMap<String, Baseline>,
    history: VecDeque<Review>,
}
static STORE: LazyLock<Mutex<Store>> = LazyLock::new(Default::default);

fn safe(root: &Path, relative: &Path) -> bool {
    if relative.as_os_str().is_empty() {
        return false;
    }
    let mut p = root.to_owned();
    for part in relative.components() {
        let std::path::Component::Normal(c) = part else { return false };
        let Some(s) = c.to_str() else { return false };
        if s.contains(':')
            || s.ends_with(['.', ' '])
            || matches!(
                s.to_ascii_lowercase().as_str(),
                ".git" | ".jarwo" | ".codex" | ".claude" | ".agents"
            )
        {
            return false;
        }
        p.push(c);
        match fs::symlink_metadata(&p) {
            Ok(m) => {
                if m.is_symlink() {
                    return false;
                }
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    if m.file_attributes() & 0x400 != 0 {
                        return false;
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return false,
        }
    }
    !platform::refused(&p)
}
fn read(root: &Path, path: &Path) -> Result<Text, String> {
    if !safe(root, path) {
        return Err("unsafe".into());
    }
    let mut buf = Vec::new();
    let f = match fs::File::open(root.join(path)) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("unreadable".into()),
    };
    if !f.metadata().is_ok_and(|m| m.is_file() && m.len() <= LIMIT as u64) {
        return Err("unsupported".into());
    }
    f.take(LIMIT as u64 + 1).read_to_end(&mut buf).map_err(|_| "unreadable")?;
    if buf.len() > LIMIT || buf.contains(&0) {
        return Err("unsupported".into());
    }
    String::from_utf8(buf).map(Some).map_err(|_| "unsupported".into())
}
fn capture(root: &Path, key: String) -> Result<Baseline, String> {
    let mut base = Baseline {
        root: root.into(),
        key,
        at: now_ms(),
        ..Default::default()
    };
    let (data, cut) = git(
        root,
        &["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "."],
        1024 * 1024,
    )?;
    let paths = std::str::from_utf8(&data).map_err(|_| "unsupported")?.split_terminator('\0');
    let timer = std::time::Instant::now();
    for (i, name) in paths.enumerate() {
        if i >= MAX_FILES || timer.elapsed().as_millis() > 2500 || base.bytes >= MAX_BYTES {
            return Ok(base);
        }
        let Some(path) = relative_path(name) else { continue };
        // A listed but unsupported file must never be mistaken for a newly added one.
        let entry = read(root, &path).ok().flatten();
        base.bytes += entry.as_ref().map_or(0, String::len);
        base.files.insert(path, entry);
    }
    base.complete = !cut;
    Ok(base)
}

// Replay only when all old lines and coordinates match the checkpoint.
fn apply(old: &str, patch: &str) -> Option<String> {
    let source: Vec<_> = old.lines().collect();
    let mut pos = 0;
    let mut out = Vec::new();
    let mut hunks = 0;
    let mut lines = patch.lines().peekable();
    fn range(s: &str) -> Option<(usize, usize)> {
        let (start, count) = s.split_once(',').unwrap_or((s, "1"));
        let count = count.parse::<usize>().ok()?;
        Some((start.parse::<usize>().ok()?.checked_sub(usize::from(count > 0))?, count))
    }
    while let Some(line) = lines.next() {
        if hunks == 0 && (line.starts_with("--- ") || line.starts_with("+++ ")) {
            continue;
        }
        let (a, b) = line.strip_prefix("@@ -")?.split_once(" +")?;
        let (start, len) = range(a)?;
        let (to, count) = range(b.split_once(" @@")?.0)?;
        out.extend(source.get(pos..start)?.iter().copied());
        if out.len() != to {
            return None;
        }
        pos = start;
        hunks += 1;
        while let Some(s) = lines.next_if(|s| !s.starts_with("@@ ")) {
            if s.starts_with("\\ No newline") {
                continue;
            }
            let value = s.get(1..)?;
            match s.as_bytes()[0] {
                b' ' | b'-' => {
                    if *source.get(pos)? != value {
                        return None;
                    }
                    pos += 1;
                    if s.starts_with(' ') {
                        out.push(value)
                    }
                }
                b'+' => out.push(value),
                _ => return None,
            }
        }
        if pos - start != len || out.len() - to != count {
            return None;
        }
    }
    if hunks == 0 {
        return None;
    }
    out.extend(source[pos..].iter().copied());
    let mut text = out.join("\n");
    if !out.is_empty() {
        text.push('\n')
    }
    Some(text)
}
fn equivalent(a: &Text, b: &Text) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => a.lines().eq(b.lines()),
        (None, None) => true,
        _ => false,
    }
}
#[cfg(test)]
mod tests;

fn listed(root: &Path, path: &Path) -> bool {
    let Some(name) = path.to_str() else { return false };
    git(
        root,
        &["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", name],
        8192,
    )
    .is_ok_and(|(data, cut)| !cut && !data.is_empty())
}

fn change(root: &Path, path: PathBuf, steps: &[&Value], base: Option<&Baseline>) -> Option<Edit> {
    if !safe(root, &path) {
        return None;
    }
    let after = read(root, &path).ok();
    let first = steps.first()?;
    let original = base.and_then(|b| match b.files.get(&path) {
        Some(Some(v)) => Some(Some(v.clone())),
        None if b.complete && first["type"] == "add" && listed(root, &path) => Some(None),
        _ => None,
    });
    // Claude Code records the file as it was before the edit.
    let original = original.or_else(|| match first.get("original") {
        Some(Value::String(text)) => Some(Some(text.clone())),
        Some(Value::Null) => Some(None),
        _ => None,
    });
    let mut expected = original.clone();
    let mut patch = String::new();
    for s in steps {
        if !s["move_path"].is_null() {
            expected = None
        }
        match s["type"].as_str()? {
            "update" => {
                let delta = s["unified_diff"].as_str()?;
                expected = expected.flatten().and_then(|old| apply(&old, delta)).map(Some);
                patch.push_str(delta);
                if !delta.ends_with('\n') {
                    patch.push('\n')
                }
            }
            "add" | "delete" => {
                let add = s["type"] == "add";
                let content = s["content"].as_str()?;
                if add {
                    expected = expected.filter(|v| v.is_none()).map(|_| Some(content.into()))
                } else {
                    expected = expected
                        .filter(|v| v.as_deref().is_some_and(|s| s.lines().eq(content.lines())))
                        .map(|_| None)
                }
                let n = content.lines().count();
                patch += &if add {
                    format!("@@ -0,0 +1,{n} @@\n")
                } else {
                    format!("@@ -1,{n} +0,0 @@\n")
                };
                for l in content.lines() {
                    patch.push(if add { '+' } else { '-' });
                    patch.push_str(l);
                    patch.push('\n')
                }
            }
            _ => return None,
        }
    }
    let verified = expected.as_ref().zip(after.as_ref()).is_some_and(|(a, b)| equivalent(a, b));
    let (before, after) = if verified {
        (original.flatten(), after.flatten())
    } else {
        (None, None)
    };
    if verified && before == after {
        return None;
    }
    if patch.len() > LIMIT {
        return None;
    }
    let added = patch.lines().filter(|s| s.starts_with('+')).count();
    let removed = patch.lines().filter(|s| s.starts_with('-')).count();
    Some(Edit {
        path,
        patch,
        before,
        after,
        verified,
        restored: false,
        added,
        removed,
    })
}

impl Review {
    fn summary(&self) -> Value {
        let files = self
            .files
            .iter()
            .enumerate()
            .map(|(index, e)| {
                json!({
                    "index":index, "path":e.path.to_string_lossy().replace('\\',"/"),
                    "add":e.added, "del":e.removed, "can_restore":e.verified&&!e.restored, "restored":e.restored
                })
            })
            .collect::<Vec<_>>();
        json!({"turn":self.key,"at":self.at,"partial":self.partial,"files":files})
    }
    fn size(&self) -> usize {
        self.files
            .iter()
            .map(|e| e.patch.len() + e.before.as_ref().map_or(0, String::len) + e.after.as_ref().map_or(0, String::len))
            .sum()
    }
}

impl Journal {
    pub(crate) fn attach(&self, id: &str, rows: &mut Vec<Value>) {
        let Some(info) = sessions::get(id).filter(|s| !s.managed) else {
            return;
        };
        if self.entries.is_empty() {
            return;
        }
        let Ok(root) = Path::new(&info.cwd).canonicalize() else {
            return;
        };
        self.attach_to(id, root, info.alive, rows)
    }
    fn attach_to(&self, id: &str, root: PathBuf, alive: bool, rows: &mut Vec<Value>) {
        if platform::refused(&root) {
            return;
        }
        let mut store = STORE.lock().unwrap();

        // A session that is gone never closes its last turn: it ended with its last line.
        let end = |t: &crate::domains::session::transcript::Entry| if t.ended == 0 && !alive { self.last_at } else { t.ended };
        for task in self
            .entries
            .iter()
            .rev()
            .filter(|t| end(t) != 0 && !t.changes.is_empty())
            .take(12)
        {
            let Some(index) = rows
                .iter()
                .rposition(|row| row["at"].as_u64().is_some_and(|v| v >= task.started && v <= end(task)))
            else {
                continue;
            };
            if !store
                .history
                .iter()
                .any(|r| r.id == id && r.key == task.key && r.root == root)
            {
                let base = store.active.get(id).filter(|b| {
                    b.root == root
                        && (b.key == task.key || b.key.is_empty() && b.at <= task.started && task.started - b.at < 60000)
                });
                let mut grouped = BTreeMap::<PathBuf, Vec<&Value>>::new();
                for obj in task.changes.iter().filter_map(Value::as_object) {
                    for (name, s) in obj {
                        let p = Path::new(name);
                        let relative = if p.is_absolute() {
                            let Ok(rel) = p.strip_prefix(crate::domains::workspace::files::plain_path(&root.to_string_lossy()))
                            else {
                                continue;
                            };
                            rel
                        } else {
                            p
                        };
                        if let Some(rel) = relative.to_str().and_then(relative_path) {
                            grouped.entry(rel).or_default().push(s)
                        }
                    }
                }
                let total = grouped.len();
                let files = grouped
                    .into_iter()
                    .take(100)
                    .filter_map(|(p, steps)| change(&root, p, &steps, base))
                    .collect::<Vec<_>>();
                if base.is_some() {
                    store.active.remove(id);
                }
                if files.is_empty() {
                    continue;
                }
                let review = Review {
                    id: id.into(),
                    key: task.key.clone(),
                    root: root.clone(),
                    at: task.started,
                    partial: files.len() != total,
                    files,
                };
                if review.size() > MAX_BYTES {
                    continue;
                }
                store.history.push_back(review);
                while store.history.len() > 60 || store.history.iter().map(Review::size).sum::<usize>() > MAX_BYTES * 2 {
                    store.history.pop_front();
                }
            }
            if let Some(r) = store
                .history
                .iter()
                .find(|r| r.id == id && r.key == task.key && r.root == root)
            {
                rows.insert(
                    index + 1,
                    json!({"k":"tool","name":"jarwo_turn_review","text":"","review":r.summary()}),
                );
            }
        }

        if let Some(task) = self
            .entries
            .last()
            .filter(|t| t.snapshot && t.ended == 0 && t.changes.is_empty() && alive && now_ms().saturating_sub(t.started) < 60000)
        {
            if let Some(b) = store
                .active
                .get_mut(id)
                .filter(|b| b.root == root && b.key.is_empty() && b.at <= task.started && task.started - b.at < 60000)
            {
                b.key = task.key.clone();
            }
            if store.active.get(id).is_none_or(|b| b.key != task.key) {
                drop(store);
                let _ = prepare(id, &root, task.key.clone());
            }
        }
    }
}

fn prepare(id: &str, root: &Path, key: String) -> Result<(), String> {
    let base = capture(root, key)?;
    let mut store = STORE.lock().unwrap();
    store.active.retain(|_, b| now_ms().saturating_sub(b.at) < 3600000);
    if store.active.len() >= 4 && !store.active.contains_key(id) {
        return Err("busy".into());
    }
    if store.active.get(id).is_none_or(|b| b.at <= base.at) {
        store.active.insert(id.into(), base);
    }
    Ok(())
}

fn current_diff(from: &Text, to: &Text) -> String {
    let p = diff::preview("", from.as_deref(), to.as_deref().unwrap_or(""));
    let mut body = format!("@@ -1 +1 @@\n{}", p.diff);
    let mut end = body.len().min(LIMIT);
    while !body.is_char_boundary(end) {
        end -= 1
    }
    body.truncate(end);
    body
}

fn selection(r: &Review, body: &Value) -> Result<Vec<usize>, String> {
    let mut out = vec![];
    for i in body["indices"]
        .as_array()
        .filter(|a| !a.is_empty() && a.len() <= r.files.len())
        .ok_or("selection")?
    {
        let n = usize::try_from(i.as_u64().ok_or("selection")?).map_err(|_| "selection")?;
        if out.contains(&n) || !r.files.get(n).is_some_and(|e| e.verified && !e.restored) {
            return Err("selection".into());
        }
        out.push(n);
    }
    Ok(out)
}
fn restore(r: &mut Review, idx: &[usize]) -> Result<Value, String> {
    let conflicts = idx
        .iter()
        .filter(|&&i| {
            let e = &r.files[i];
            read(&r.root, &e.path).ok().as_ref() != Some(&e.after)
        })
        .copied()
        .collect::<Vec<_>>();
    if !conflicts.is_empty() {
        return Ok(json!({"conflicts":conflicts}));
    }
    let mut written = Vec::<usize>::new();
    for &i in idx {
        let e = &r.files[i];
        if let Err(err) = replace(&r.root, &e.path, &e.after, &e.before) {
            let mut rollback = true;
            for j in written.into_iter().rev() {
                let f = &r.files[j];
                if replace(&r.root, &f.path, &f.before, &f.after).is_err() {
                    rollback = false
                }
            }
            return Err(if rollback { err } else { "rollback".into() });
        }
        written.push(i);
    }
    for &i in idx {
        r.files[i].restored = true
    }
    Ok(json!({"review":r.summary()}))
}

// Move the expected bytes aside before publishing. A concurrently created
// file must never be overwritten, even between the comparison and installation.
fn replace(root: &Path, rel: &Path, expected: &Text, next: &Text) -> Result<(), String> {
    if read(root, rel)? != *expected {
        return Err("conflict".into());
    }
    let target = root.join(rel);
    let parent = target.parent().ok_or("unsafe")?;
    let dir = parent.join(format!(".jarwo-restore-{}", crate::domains::session::launch::new_id()));
    fs::create_dir(&dir).map_err(|_| "write")?;
    let old = dir.join("old");
    let staged = dir.join("new");
    let mut moved = false;
    let result = (|| -> Result<(), String> {
        if let Some(content) = next {
            let mut f = fs::OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&staged)
                .map_err(|_| "write")?;
            f.write_all(content.as_bytes())
                .and_then(|_| f.sync_all())
                .map_err(|_| "write")?;
            if expected.is_some() {
                let permissions = fs::metadata(&target).map_err(|_| "conflict")?.permissions();
                fs::set_permissions(&staged, permissions).map_err(|_| "write")?;
            }
        }
        if expected.is_some() {
            fs::rename(&target, &old).map_err(|_| "conflict")?;
            moved = true;
            if fs::read(&old).map_err(|_| "write")? != expected.as_deref().unwrap().as_bytes() {
                return Err("conflict".into());
            }
        }
        if next.is_some() {
            fs::hard_link(&staged, &target).map_err(|_| "write")?
        }
        Ok(())
    })();
    let _ = fs::remove_file(&staged);
    if moved {
        if result.is_err() && fs::hard_link(&old, &target).is_err() {
            return Err(format!("rollback: {}", old.display()));
        }
        let _ = fs::remove_file(old);
    }
    let _ = fs::remove_dir(dir);
    result
}

pub(super) fn handle(info: &sessions::SessionInfo, root: &Path, body: &Value) -> Result<Value, String> {
    if info.managed || platform::refused(root) {
        return Err("unavailable".into());
    }
    let id = &info.id;
    let kind = body["type"].as_str().unwrap_or_default();
    if kind == "review_begin" {
        if info.alive && info.state != "busy" {
            prepare(id, root, String::new())?
        }
        return Ok(json!({}));
    }
    let key = body["turn"].as_str().ok_or("turn")?;
    let mut store = STORE.lock().unwrap();
    let r = store
        .history
        .iter_mut()
        .find(|r| r.id == *id && r.key == key && r.root == root)
        .ok_or("expired")?;
    if kind == "turn_restore" {
        if info.alive && matches!(info.state.as_str(), "busy" | "ask") {
            return Err("busy".into());
        }
        if body["confirm"] != true {
            return Err("confirm".into());
        }
        let idx = selection(r, body)?;
        return restore(r, &idx);
    }
    if kind == "turn_review" {
        return Ok(json!({"review":r.summary()}));
    }
    let index = usize::try_from(body["index"].as_u64().ok_or("selection")?).map_err(|_| "selection")?;
    let e = r.files.get(index).ok_or("selection")?;
    let mut reply = json!({"patch":e.patch});
    if kind == "turn_compare" && e.verified {
        let current = read(root, &e.path)?;
        reply["newer"] = json!(current_diff(&e.after, &current));
    }
    Ok(reply)
}
