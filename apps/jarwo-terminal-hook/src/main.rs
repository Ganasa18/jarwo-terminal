// Adapted from Coucou (github.com/Louis-CFM/coucou, windows/hook, commit 98a767c),
// Copyright (c) 2026 Louis Raillé, MIT License — see ../LICENSE-COUCOU. Changes for Jarwo Buddy:
// pipe and field names, no status-line mode, no Linux transport.

//! jarwo-terminal-hook — the relay Claude Code and Codex (and other agents) run on each
//! hook event, so the session shows in Jarwo Buddy's notch.
//!
//! Reads the hook JSON on stdin, maps the agent's event and field names onto
//! Claude Code's (relay/normalize.rs), adds a little terminal context, and hands it to
//! Jarwo Buddy over the named pipe `\\.\pipe\jarwo-terminal-<sid>` (Windows only).
//!
//! Hard rule: **never block the agent.**
//! * If the pipe does not exist — Buddy is closed — we exit 0 immediately, with
//!   only the "no opinion" reply the agent expects (relay/reply.rs), and the session
//!   carries on untouched.
//! * Every step runs under a deadline enforced by the main thread, so a pipe that
//!   accepts the connection and then stops reading cannot wedge the session
//!   either: we abandon the worker and exit.
//! * `SessionStart` hears within the same short budget what the session should
//!   know, or nothing. Only `PermissionRequest` waits for a person, because
//!   approving from the island is the whole point. No answer means no decision, and the agent asks
//!   in its terminal exactly as if Jarwo were not installed.
//!
//! Usage: `jarwo-terminal-hook [--agent <name>] [<EventName>]` (the event name is also
//! read from the JSON; `--agent` is absent for Claude Code).
//! `jarwo-terminal-hook mcp-design` is something else: an MCP server for the agent
//! (mcp/), so it can look at the pages it builds. `jarwo-terminal-hook uji` runs a
//! feature test and keeps its proof (uji.rs).

// The MCP tool catalog is one large json! literal (mcp/tools.rs).
#![recursion_limit = "256"]

use std::io::{Read, Write};
use std::sync::mpsc;
use std::time::Duration;

mod mcp;
mod relay;
mod uji;

use relay::{normalize, prepare, reply, Args};

/// Budget for getting a pipe connection. Beyond this the agent wins, always.
const CONNECT_TIMEOUT: Duration = Duration::from_millis(300);
/// Whole-run budget for an event nobody waits on: connect and write, no more.
const FIRE_AND_FORGET_BUDGET: Duration = Duration::from_secs(2);
/// How long a permission prompt may stay on screen before the terminal takes over.
const DECISION_BUDGET: Duration = Duration::from_secs(110);

#[cfg(windows)]
mod win;
#[cfg(windows)]
use win::connect;

/// Buddy runs on Windows only; elsewhere (the Pi's tests) there is nothing to
/// connect to, which is the "Buddy closed" path.
#[cfg(not(windows))]
fn connect() -> Option<std::fs::File> {
    None
}

fn args() -> Args {
    let mut agent = String::new();
    let mut event = String::new();
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        if arg == "--agent" {
            agent = it.next().unwrap_or_default();
        } else if event.is_empty() {
            event = arg;
        }
    }
    Args { agent, event }
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("mcp-design") {
        mcp::run();
        return;
    }
    if std::env::args().nth(1).as_deref() == Some("uji") {
        std::process::exit(uji::run(&std::env::args().skip(2).collect::<Vec<_>>()));
    }
    let args = args();
    let mut raw = Vec::new();
    let _ = std::io::stdin().read_to_end(&mut raw);
    let env = |key: &str| std::env::var(key).ok();
    let cwd = std::env::current_dir().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();

    let Some(event) = prepare(&raw, &args, &env, &cwd) else {
        // Nothing we could forward. An agent that needs JSON still gets its
        // "no opinion" — Copilot is fail-closed and would deny without it.
        let name = normalize::event(&args.event);
        print(reply::stdout(&args.agent, name, None, None));
        std::process::exit(0);
    };

    // Only an agent whose decisions the island can give waits for one; any other
    // would be held for nothing, its decision being thrown away (reply.rs).
    let waits_for_answer = event.name == "PermissionRequest" && reply::takes_decisions(&args.agent);
    let hears_back = waits_for_answer || (event.name == "SessionStart" && reply::takes_context(&args.agent));
    let budget = if waits_for_answer { DECISION_BUDGET } else { FIRE_AND_FORGET_BUDGET };

    // The worker owns every blocking call. If it overruns the budget we simply
    // stop listening and exit: the process dying takes the pipe handle with it.
    // (No catch_unwind here — the release profile is panic = "abort", so it would
    // be dead code. `talk` is written to have nothing to panic on instead.)
    let (tx, rx) = mpsc::channel::<Option<String>>();
    let line = event.line.clone();
    std::thread::spawn(move || {
        let _ = tx.send(talk(&line, hears_back));
    });

    let decision = rx.recv_timeout(budget).ok().flatten();
    print(reply::stdout(&args.agent, &event.name, decision.as_deref(), event.question.as_ref()));
    std::process::exit(0);
}

fn print(line: Option<String>) {
    if let Some(line) = line {
        let mut out = std::io::stdout();
        let _ = writeln!(out, "{line}");
        let _ = out.flush();
    }
}

/// Connect, send, and — for an event that is answered — wait for the app's line.
fn talk(payload: &str, hears_back: bool) -> Option<String> {
    let mut pipe = connect()?;

    if pipe.write_all(payload.as_bytes()).is_err() {
        return None;
    }
    let _ = pipe.flush();

    if !hears_back {
        return None;
    }

    let mut buf = Vec::new();
    let mut chunk = [0u8; 1024];
    loop {
        match pipe.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.contains(&b'\n') {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    let answer = String::from_utf8_lossy(&buf).trim().to_string();
    (!answer.is_empty()).then_some(answer)
}
