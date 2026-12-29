//! Behind a card: the commands its agents ran and the files they changed, read
//! from the CLIs' own logs. Nothing is stored and nothing here decides anything.

use super::log::Event;
use super::*;
use crate::domains::session::handoff;
use crate::domains::session::transcript::{self, Transcript, Turn};

/// Only the end of a very long conversation is read.
const TAIL: u64 = 16 * 1024 * 1024;
/// Lines per session; the newest stay.
const KEEP: usize = 200;

/// Every session that worked on the card, as events of that card.
pub(super) fn steps(p: &Pipeline, card: &Card) -> Vec<Event> {
    let mut out = Vec::new();
    for (session, role) in diagnostics::card_runs(card) {
        let Some(info) = sessions::get(&session) else { continue };
        let Some(text) = read(&info) else { continue };
        let window = window(p, card, &session);
        out.extend(told(&text, card, &role, &info, window));
    }
    out
}

fn read(info: &sessions::SessionInfo) -> Option<String> {
    use std::io::{Read, Seek, SeekFrom};
    let path = handoff::jsonl_path(info)?;
    let mut file = std::fs::File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(len.saturating_sub(TAIL))).ok()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    // A first line cut in half is not JSON and is skipped.
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

/// One command: when it started and ended, and what it printed.
struct Ran {
    at: u64,
    end: u64,
    command: String,
    output: String,
}

/// Codex tells its commands in events of their own; its calls are scripts around them.
fn codex_runs(log: &str) -> Vec<Ran> {
    log.lines().filter(|l| l.contains("\"CommandExecution\"")).filter_map(|line| {
        let v: Value = serde_json::from_str(line).ok()?;
        let (p, item) = (&v["payload"], &v["payload"]["item"]);
        (p["type"] == "item_completed" && item["type"] == "CommandExecution").then_some(())?;
        let at = p["started_at_ms"].as_u64()?;
        Some(Ran { at, end: p["completed_at_ms"].as_u64().unwrap_or(at), command: command(item)?, output: item["aggregated_output"].as_str().unwrap_or_default().into() })
    }).collect()
}

fn called_runs(t: &Transcript) -> Vec<Ran> {
    let when = |i: usize| t.meta.get(i).map_or(0, |m| m.0);
    let results: HashMap<&String, (usize, &String)> = t.turns.iter().enumerate().filter_map(|(n, r)| match r {
        Turn::Result(text) => Some((t.calls.get(&n)?, (n, text))),
        _ => None,
    }).collect();
    t.turns.iter().enumerate().filter_map(|(i, turn)| {
        let Turn::Tool { input, .. } = turn else { return None };
        let command = command(&serde_json::from_str(input).ok()?)?;
        let result = t.calls.get(&i).and_then(|call| results.get(call));
        Some(Ran { at: when(i), end: result.map_or(0, |(n, _)| when(*n)).max(when(i)), command, output: result.map(|(_, text)| text.to_string()).unwrap_or_default() })
    }).collect()
}

/// A session that went from card to card (chain.rs) belongs to this one from
/// this card's first event until the next card's.
fn window(p: &Pipeline, card: &Card, session: &str) -> (u64, u64) {
    let first = |c: &Card| p.orch.events.iter().find(|e| e.id == c.id && matches!(e.what.as_str(), "run" | "run_after" | "takes_over")).map(|e| e.at);
    let shared: Vec<&Card> = p.cards.iter().filter(|c| c.id != card.id && diagnostics::card_runs(c).iter().any(|(s, _)| s == session)).collect();
    if shared.is_empty() {
        return (0, u64::MAX);
    }
    let Some(from) = first(card) else { return (0, u64::MAX) };
    let until = shared.into_iter().filter_map(first).filter(|at| *at > from).min().unwrap_or(u64::MAX);
    (from, until)
}

fn told(log: &str, card: &Card, role: &str, info: &sessions::SessionInfo, (from, until): (u64, u64)) -> Vec<Event> {
    let t = transcript::from_jsonl(log, "");
    let here = |at: u64| at >= from.max(1) && at < until;
    let mut out: Vec<Event> = Vec::new();
    let codex = codex_runs(log);
    let by_events = !codex.is_empty() || t.turns.iter().any(|x| matches!(x, Turn::FileChange { .. }));
    for run in if codex.is_empty() { called_runs(&t) } else { codex } {
        if !here(run.at) {
            continue;
        }
        out.push(Event::new(run.at, &card.id, "cmd", &[&run.command]));
        if let Some((line, good)) = run.command.contains("test").then(|| verdict(&run.output)).flatten() {
            out.push(Event::new(run.end, &card.id, if good { "tests_ok" } else { "tests_bad" }, &[&line]));
        }
    }
    let (mut first, mut last, mut tokens) = (0, 0, 0);
    for (i, turn) in t.turns.iter().enumerate() {
        let (at, used) = t.meta.get(i).copied().unwrap_or_default();
        if !here(at) {
            continue;
        }
        first = if first == 0 { at } else { first };
        last = at.max(last);
        tokens += used;
        let changed = match turn {
            // The same change comes again as an event of its own.
            Turn::Tool { name, input } if !by_events => edits(name, input),
            Turn::FileChange { path, add, del } => vec![(path.clone(), *add, *del)],
            _ => Vec::new(),
        };
        for (path, add, del) in changed {
            out.push(Event::new(at, &card.id, "edit", &[&inside(&path, &info.cwd), &add.to_string(), &del.to_string()]));
        }
    }
    out.sort_by_key(|e| e.at);
    out.drain(..out.len().saturating_sub(KEEP));
    if first > 0 && !info.alive {
        out.push(Event::new(last, &card.id, "used", &[role, &(last - first).to_string(), &tokens.to_string()]));
    }
    out
}

/// The command of a shell call: Claude and Pi {"command":"…"}, Codex {"cmd":"…"} or ["bash","-lc","…"].
/// Without the `cd` into the agent's own folder that so many begin with.
fn command(v: &Value) -> Option<String> {
    let c = v.get("command").or_else(|| v.get("cmd"))?;
    let text = c.as_str().or_else(|| c.as_array()?.last()?.as_str())?;
    let mut lines = text.lines().map(str::trim).filter(|l| !l.is_empty());
    let first = lines.next()?;
    let first = first.strip_prefix("cd ").and_then(|r| r.split_once("&& ")).map_or(first, |(_, rest)| rest.trim());
    Some(if lines.next().is_some() { format!("{first} …") } else { first.to_string() })
}

/// (path, lines added, lines removed) of an edit call.
fn edits(name: &str, input: &str) -> Vec<(String, usize, usize)> {
    if input.contains("*** Begin Patch") {
        let patch = serde_json::from_str::<Value>(input).ok().and_then(|v| v["input"].as_str().or_else(|| v["patch"].as_str()).map(str::to_string)).unwrap_or_else(|| input.to_string());
        return patched(&patch);
    }
    if !matches!(name.to_lowercase().as_str(), "edit" | "write" | "multiedit" | "notebookedit" | "create") {
        return Vec::new();
    }
    let Ok(v) = serde_json::from_str::<Value>(input) else { return Vec::new() };
    let Some(path) = ["file_path", "path", "notebook_path"].iter().find_map(|k| v[*k].as_str()) else { return Vec::new() };
    let count = |v: &Value, keys: &[&str]| keys.iter().find_map(|k| v[*k].as_str()).map_or(0, |s| s.lines().count());
    let pair = |v: &Value| (count(v, &["new_string", "newText", "new_source", "content"]), count(v, &["old_string", "oldText"]));
    let (add, del) = match v["edits"].as_array() {
        Some(many) => many.iter().map(pair).fold((0, 0), |a, b| (a.0 + b.0, a.1 + b.1)),
        None => pair(&v),
    };
    vec![(path.to_string(), add, del)]
}

fn patched(patch: &str) -> Vec<(String, usize, usize)> {
    let mut out: Vec<(String, usize, usize)> = Vec::new();
    for line in patch.lines() {
        if let Some(path) = ["*** Update File: ", "*** Add File: ", "*** Delete File: "].iter().find_map(|m| line.strip_prefix(m)) {
            out.push((path.trim().to_string(), 0, 0));
        } else if let Some(last) = out.last_mut() {
            last.1 += usize::from(line.starts_with('+'));
            last.2 += usize::from(line.starts_with('-'));
        }
    }
    out
}

/// A path as the project knows it, not the PC's own folders.
fn inside(path: &str, cwd: &str) -> String {
    let plain = |s: &str| s.trim_start_matches(r"\\?\").replace('\\', "/");
    let (path, cwd) = (plain(path), plain(cwd));
    let cwd = cwd.trim_end_matches('/');
    match path.get(..cwd.len()) {
        Some(head) if !cwd.is_empty() && head.eq_ignore_ascii_case(cwd) && path[cwd.len()..].starts_with('/') => path[cwd.len() + 1..].to_string(),
        _ => path.rsplit('/').take(3).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("/"),
    }
}

/// The line in which a test run says how it went, and whether that is good.
fn verdict(output: &str) -> Option<(String, bool)> {
    let clean = transcript::strip_ansi(output);
    let line = clean.lines().rev().map(str::trim).find(|l| {
        let l = l.to_lowercase();
        // "8 passed", "+10: All tests passed!", "2 failed", not a line of code with the word in it.
        l.starts_with("test result") || l.contains("tests passed") || ["passed", "failed"].iter().any(|w| l.split_once(w).is_some_and(|(before, _)| before.trim_end().ends_with(|c: char| c.is_ascii_digit())))
    })?;
    let low = line.to_lowercase();
    let good = !low.contains("fail") || low.contains(" 0 failed") || low.starts_with("0 failed");
    Some((line.to_string(), good))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn info(alive: bool) -> sessions::SessionInfo {
        serde_json::from_value(json!({ "id": "s", "title": "", "agent": "claude", "workspace": "", "cwd": r"D:\p", "branch": "", "state": "done", "detail": "", "started_ms": 0, "last_ms": 0, "chain": [], "turns": 0, "alive": alive })).unwrap()
    }

    fn said(t: &str, alive: bool, window: (u64, u64)) -> Vec<(String, Vec<String>)> {
        let card = Card { id: "ISS-001".into(), ..Card::default() };
        told(t, &card, "worker", &info(alive), window).into_iter().map(|e| (e.what, e.args)).collect()
    }

    #[test]
    fn commands_tests_and_edits_are_read_from_the_agents_own_log() {
        let row = |s: u32, content: Value, role: &str, id: &str| json!({ "timestamp": format!("2026-12-29T01:00:{s:02}Z"), "type": role, "message": { "id": id, "role": role, "content": content, "usage": { "input_tokens": 10, "output_tokens": 5 } } }).to_string();
        let log = [
            row(1, json!([{ "type": "tool_use", "id": "a", "name": "Bash", "input": { "command": "cargo test\necho done" } }]), "assistant", "m1"),
            row(9, json!([{ "type": "tool_result", "tool_use_id": "a", "content": "\u{1b}[31mtest result: FAILED. 8 passed; 2 failed\u{1b}[0m\nerror" }]), "user", ""),
            row(20, json!([{ "type": "tool_use", "id": "b", "name": "Edit", "input": { "file_path": r"D:\p\src\a.rs", "old_string": "a", "new_string": "b\nc" } }, { "type": "tool_use", "id": "r", "name": "Read", "input": { "file_path": r"D:\p\src\a.rs" } }]), "assistant", "m2"),
            row(31, json!([{ "type": "tool_use", "id": "c", "name": "Bash", "input": { "command": "cargo test" } }]), "assistant", "m3"),
            row(40, json!([{ "type": "tool_result", "tool_use_id": "c", "content": "test result: ok. 10 passed; 0 failed" }]), "user", ""),
        ].join("\n");
        let all = said(&log, true, (0, u64::MAX));
        assert_eq!(all.iter().map(|(w, _)| w.as_str()).collect::<Vec<_>>(), ["cmd", "tests_bad", "edit", "cmd", "tests_ok"]);
        assert_eq!(all[0].1, ["cargo test …"]);
        assert_eq!(all[1].1, ["test result: FAILED. 8 passed; 2 failed"]);
        assert_eq!(all[2].1, ["src/a.rs", "2", "1"]);
        // Ended: how long it took is told too. A shared session is cut to the card's part.
        let ended = said(&log, false, (0, u64::MAX));
        assert_eq!(ended.last().unwrap().0, "used");
        assert_eq!(ended.last().unwrap().1[1], "39000");
        let from = transcript::from_jsonl(&log, "").meta[2].0;
        assert_eq!(said(&log, true, (from, from + 1_000)).iter().map(|(w, _)| w.as_str()).collect::<Vec<_>>(), ["edit"]);
    }

    #[test]
    fn codex_commands_and_patches_are_understood() {
        assert_eq!(command(&json!({ "cmd": "rg foo" })).as_deref(), Some("rg foo"));
        assert_eq!(command(&json!({ "command": ["bash", "-lc", "ls"] })).as_deref(), Some("ls"));
        assert_eq!(command(&json!({ "command": "cd C:/a/b && git status" })).as_deref(), Some("git status"));
        assert_eq!(command(&json!({ "path": "a" })), None);
        let event = |item: Value| json!({ "timestamp": "2026-12-29T01:00:00Z", "type": "event_msg", "payload": { "type": "item_completed", "started_at_ms": 5_000, "completed_at_ms": 9_000, "item": item } }).to_string();
        let log = event(json!({ "type": "CommandExecution", "command": ["pwsh", "-Command", "flutter test"], "aggregated_output": "00:09 +3 -1: Some tests failed.\n1 failed" }));
        assert_eq!(said(&log, true, (0, u64::MAX)), [("cmd".into(), vec!["flutter test".into()]), ("tests_bad".into(), vec!["1 failed".into()])]);
        let patch = "*** Begin Patch\n*** Update File: lib/a.dart\n@@\n-x\n+y\n+z\n*** Add File: b.md\n+hi\n*** End Patch";
        assert_eq!(edits("apply_patch", patch), [("lib/a.dart".into(), 2, 1), ("b.md".into(), 1, 0)]);
        assert_eq!(inside(r"C:\other\deep\er\x.rs", r"D:\p"), "deep/er/x.rs");
    }

    #[test]
    fn a_test_line_with_no_failures_is_good() {
        let good = |s: &str| verdict(s).map(|v| v.1);
        assert_eq!(good("00:12 +10: All tests passed!"), Some(true));
        assert_eq!(good("Tests: 2 failed, 8 passed"), Some(false));
        assert_eq!(good("519 passed, 0 failed"), Some(true));
        assert_eq!(good("compiling"), None);
        assert_eq!(good("assert_eq!(p.state, State::Failed);"), None);
    }
}
