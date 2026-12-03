// Adapted from Coucou (github.com/Louis-CFM/coucou, windows/src-tauri/src/pipe.rs,
// commit 98a767c), Copyright (c) 2026 Louis Raillé, MIT License — see
// ../../../jarwo-terminal-hook/LICENSE-COUCOU. Changes for Jarwo Buddy: pipe name,
// event name, no recap, no Linux socket, Buddy's tracing log.

//! The server end of jarwo-terminal-hook: `\\.\pipe\jarwo-terminal-<sid>`, one instance
//! per connection. Hook events from a CLI in one of our sessions update its
//! tab. `PermissionRequest` from one is the only event that keeps its
//! connection open: it waits for a click in that session's Chat view (or on
//! the phone) and writes the word back on the same connection.
//!
//! The agent is never blocked by Jarwo Terminal:
//!   * jarwo-terminal-hook gives the connection 300 ms and carries on if the app is closed;
//!   * the long wait only starts once the window (or the phone) *confirmed* it
//!     has the request (ACK within 800 ms), so a closed window costs under a
//!     second, not two minutes;
//!   * after the decision timeout the connection is dropped and the terminal
//!     asks as usual. No answer is never an "allow".
//!
//! What goes back is the bare word `allow` / `deny`, or `{"answers":{…}}` for
//! a question. Turning it into the agent's JSON is jarwo-terminal-hook's job (reply.rs).

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::sync::mpsc;

/// Slightly under jarwo-terminal-hook's own 110 s, so the app always answers first.
pub const DECISION_TIMEOUT: Duration = Duration::from_secs(108);
/// How long the window gets to say "I have it".
pub const ACK_TIMEOUT: Duration = Duration::from_millis(800);
#[cfg_attr(not(windows), allow(dead_code))]
const MAX_PAYLOAD: usize = 1 << 20;

/// What the notch can say about a permission request.
#[derive(Debug, PartialEq)]
pub enum Reply {
    /// The card is on screen and a human can act on it.
    Ack,
    /// A human clicked: `allow`, `deny` or a question's answers.
    Decision(String),
}

/// Permission requests the notch has been told about.
struct Pending {
    sender: mpsc::Sender<Reply>,
    acknowledged: bool,
    remote_shown: bool,
}
static PENDING: Mutex<Option<HashMap<String, Pending>>> = Mutex::new(None);
static COUNTER: AtomicU64 = AtomicU64::new(1);

fn pending<T>(f: impl FnOnce(&mut HashMap<String, Pending>) -> T) -> T {
    let mut guard = PENDING.lock().unwrap_or_else(|e| e.into_inner());
    f(guard.get_or_insert_with(HashMap::new))
}

/// A new request id, registered so the notch's reply finds its way back.
pub fn register() -> (String, mpsc::Receiver<Reply>) {
    let id = format!(
        "{}-{}",
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let (tx, rx) = mpsc::channel::<Reply>(4);
    pending(|map| {
        map.insert(
            id.clone(),
            Pending {
                sender: tx,
                acknowledged: false,
                remote_shown: false,
            },
        )
    });
    (id, rx)
}

pub fn forget(id: &str) {
    pending(|map| map.remove(id));
    crate::terminal::remote_permissions::settled(id);
}

/// The event, as the notch reads it, from one line the relay sent.
/// `None` for anything that is not a JSON object.
pub fn parse(line: &[u8]) -> Option<(String, Value)> {
    let end = line.iter().position(|b| *b == b'\n').unwrap_or(line.len());
    let payload = serde_json::from_slice::<Value>(&line[..end]).ok()?;
    if !payload.is_object() {
        return None;
    }
    let event = payload
        .get("hook_event_name")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    Some((event, payload))
}

/// Two waits: a short one for "the card is up", then the long one for a human.
pub async fn wait_for_decision(
    id: &str,
    rx: &mut mpsc::Receiver<Reply>,
    ack: Duration,
    decision: Duration,
) -> Option<String> {
    match tokio::time::timeout(ack, rx.recv()).await {
        Ok(Some(Reply::Ack)) => {}
        // A click that beats the ack is still a click.
        Ok(Some(Reply::Decision(d))) => {
            tracing::info!("agent hook {id} answered {}", loggable(&d));
            return Some(d);
        }
        Ok(None) => return None,
        Err(_) => {
            tracing::info!("agent hook {id} never acknowledged — terminal takes over");
            return None;
        }
    }
    match tokio::time::timeout(decision, rx.recv()).await {
        Ok(Some(Reply::Decision(d))) => {
            tracing::info!("agent hook {id} answered {}", loggable(&d));
            Some(d)
        }
        _ => {
            tracing::info!("agent hook {id} released or timed out — terminal takes over");
            None
        }
    }
}

/// The log says a question was answered, never with what.
fn loggable(decision: &str) -> &str {
    if decision.starts_with('{') {
        "a question"
    } else {
        decision
    }
}

fn send(request_id: &str, reply: Reply, keep: bool) -> bool {
    let sender = pending(|map| {
        if keep {
            map.get(request_id).map(|p| p.sender.clone())
        } else {
            map.remove(request_id).map(|p| p.sender)
        }
    });
    match sender {
        Some(tx) => tx.try_send(reply).is_ok(),
        None => false,
    }
}

/// The notch has the card on screen; the long wait may begin.
pub fn acknowledge(request_id: &str) -> bool {
    pending(|map| {
        let Some(p) = map.get_mut(request_id) else {
            return false;
        };
        if p.acknowledged {
            return true;
        }
        if p.sender.try_send(Reply::Ack).is_err() {
            return false;
        }
        p.acknowledged = true;
        true
    })
}

pub fn acknowledge_remote(request_id: &str) -> bool {
    pending(|map| {
        let Some(p) = map.get_mut(request_id) else {
            return false;
        };
        p.remote_shown = true;
        if p.acknowledged {
            return true;
        }
        if p.sender.try_send(Reply::Ack).is_err() {
            return false;
        }
        p.acknowledged = true;
        true
    })
}

/// Izinkan / Tolak. Only ever a bare word; anything but `allow` is a deny.
pub fn answer(request_id: &str, decision: &str) -> bool {
    let word = if decision == "allow" { "allow" } else { "deny" };
    tracing::info!("agent hook {request_id} decision {word}");
    send(request_id, Reply::Decision(word.to_string()), false)
}

#[cfg(windows)]
pub use server::start;

#[cfg(windows)]
mod server {
    use super::*;
    use tauri::{AppHandle, Emitter};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};

    use crate::agent_hooks::win;

    /// Must match jarwo-terminal-hook's `pipe_path()` exactly.
    fn pipe_name() -> String {
        let key = win::current_user_sid()
            .unwrap_or_else(|| std::env::var("USERNAME").unwrap_or_else(|_| "user".into()));
        format!(r"\\.\pipe\jarwo-terminal-{key}")
    }

    pub fn start(app: AppHandle) {
        tauri::async_runtime::spawn(async move {
            let name = pipe_name();
            // first_pipe_instance: never serve on top of somebody else's pipe.
            let mut server = match ServerOptions::new().first_pipe_instance(true).create(&name) {
                Ok(s) => s,
                Err(err) => {
                    tracing::warn!("agent hooks: cannot open {name}: {err}");
                    return;
                }
            };
            loop {
                if server.connect().await.is_err() {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    continue;
                }
                let next = match ServerOptions::new().create(&name) {
                    Ok(s) => s,
                    Err(err) => {
                        tracing::warn!("agent hooks: cannot reopen {name}: {err}");
                        return;
                    }
                };
                let connected = std::mem::replace(&mut server, next);
                let app = app.clone();
                tauri::async_runtime::spawn(async move { handle(app, connected).await });
            }
        });
    }

    async fn handle(app: AppHandle, mut pipe: NamedPipeServer) {
        let mut buf = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            match pipe.read(&mut chunk).await {
                Ok(0) => break,
                Ok(n) => {
                    buf.extend_from_slice(&chunk[..n]);
                    if buf.contains(&b'\n') || buf.len() > MAX_PAYLOAD {
                        break;
                    }
                }
                Err(_) => return,
            }
        }
        let Some((event, mut payload)) = parse(&buf) else {
            return;
        };
        // The agent's design and spec tools (jarwo-terminal-hook mcp-design): a request, one reply line.
        if event == "JarwoDesign" || event == "JarwoSpec" || event == "JarwoDraw" || event == "JarwoFlow" {
            let reply = match event.as_str() {
                "JarwoSpec" => crate::terminal::spec_tool(&app, &payload).await,
                "JarwoDraw" => crate::terminal::draw_tool::handle(&app, &payload).await,
                "JarwoFlow" => {
                    crate::terminal::ensure_started(&app);
                    crate::terminal::pipeline::handle(&payload).await
                }
                _ => crate::terminal::design_tool::handle(&payload).await,
            };
            let _ = pipe.write_all(format!("{reply}\n").as_bytes()).await;
            let _ = pipe.flush().await;
            // Disconnecting throws away what the other side has not read yet, and a
            // picture is larger than the pipe's buffer: wait until it has closed.
            let mut closed = [0u8; 1];
            let _ = tokio::time::timeout(std::time::Duration::from_secs(30), pipe.read(&mut closed)).await;
            let _ = pipe.disconnect();
            return;
        }
        // A CLI running in Jarwo Terminal: its tab's status follows.
        crate::terminal::hook(&app, &event, &payload);

        // Only a CLI in one of our sessions has a Chat view (or a phone) that
        // can answer; any other one asks in its own terminal.
        let in_terminal = payload
            .get("jarwo_terminal")
            .and_then(Value::as_str)
            .is_some_and(|s| !s.is_empty());
        if event != "PermissionRequest" || !in_terminal {
            let _ = pipe.disconnect();
            return;
        }

        let (id, mut rx) = register();
        payload["request_id"] = json!(id);
        crate::terminal::remote_permissions::publish(&payload);
        tracing::info!("agent hook PermissionRequest {id}");
        let _ = app.emit_to(crate::terminal::LABEL, "agent-hook", payload);
        let decision = wait_for_decision(&id, &mut rx, ACK_TIMEOUT, DECISION_TIMEOUT).await;
        forget(&id);
        // The card must not stay clickable once the terminal has the question.
        let _ = app.emit_to(crate::terminal::LABEL, "agent-hook-settled", json!({ "request_id": id }));
        if let Some(d) = decision {
            let _ = pipe.write_all(format!("{d}\n").as_bytes()).await;
            let _ = pipe.flush().await;
        }
        let _ = pipe.disconnect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pc_and_phone_acknowledge_only_once() {
        let (id, mut rx) = register();
        assert!(acknowledge(&id));
        assert!(acknowledge_remote(&id));
        assert!(acknowledge(&id));
        assert_eq!(rx.try_recv().unwrap(), Reply::Ack);
        assert!(rx.try_recv().is_err());
        assert!(answer(&id, "allow"));
        assert_eq!(rx.try_recv().unwrap(), Reply::Decision("allow".into()));
        assert!(!answer(&id, "allow"));
    }

    fn rt() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .unwrap()
    }

    #[test]
    fn only_a_json_object_is_an_event() {
        assert!(parse(b"").is_none());
        assert!(parse(b"[1]\n").is_none());
        assert!(parse(b"nope").is_none());
        let (event, v) = parse(b"{\"hook_event_name\":\"Stop\",\"cwd\":\"/p\"}\ntrailing").unwrap();
        assert_eq!(event, "Stop");
        assert_eq!(v["cwd"], "/p");
    }

    #[test]
    fn no_ack_means_the_terminal_decides() {
        rt().block_on(async {
            let (id, mut rx) = register();
            let got = wait_for_decision(
                &id,
                &mut rx,
                Duration::from_millis(20),
                Duration::from_secs(5),
            )
            .await;
            assert_eq!(got, None);
            forget(&id);
        });
    }

    #[test]
    fn an_acknowledged_card_waits_for_the_click() {
        rt().block_on(async {
            let (id, mut rx) = register();
            assert!(acknowledge(&id));
            assert!(answer(&id, "allow"));
            let got = wait_for_decision(
                &id,
                &mut rx,
                Duration::from_millis(50),
                Duration::from_millis(50),
            )
            .await;
            assert_eq!(got.as_deref(), Some("allow"));
            // The reply removed it: a second click goes nowhere.
            assert!(!answer(&id, "allow"));
        });
    }

    #[test]
    fn a_timeout_is_never_an_allow() {
        rt().block_on(async {
            let (id, mut rx) = register();
            assert!(acknowledge(&id));
            let got = wait_for_decision(
                &id,
                &mut rx,
                Duration::from_millis(50),
                Duration::from_millis(20),
            )
            .await;
            assert_eq!(got, None);
            forget(&id);
        });
    }

    #[test]
    fn anything_but_allow_is_a_deny() {
        rt().block_on(async {
            for word in ["always", "yes", "", "ALLOW"] {
                let (id, mut rx) = register();
                assert!(answer(&id, word));
                let got = wait_for_decision(
                    &id,
                    &mut rx,
                    Duration::from_millis(50),
                    Duration::from_millis(50),
                )
                .await;
                assert_eq!(got.as_deref(), Some("deny"), "{word:?}");
            }
        });
    }
}
