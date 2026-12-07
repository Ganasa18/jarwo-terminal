//! The phone's view of the sessions: a WebSocket on 127.0.0.1 only, off
//! until the owner turns it on. The phone reaches it from anywhere through
//! `tailscale serve` (HTTPS on the tailnet → this port); nothing here is
//! open to the network by itself. Runs without the Orange Pi: the phone
//! talks to this PC directly.
//!
//! Every connection first says who it is: `pair` with the code shown on
//! the PC (once, gets a token) or `hello` with that token. Then JSON text
//! frames: requests are answered by routes/ws, and what changes on the PC
//! (infra/events) reaches every phone as it happens.

use std::collections::HashSet;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::broadcast;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
use tokio_tungstenite::tungstenite::Message;

use super::events::{self, Event};
use crate::routes::ws;

static RUNNING: AtomicBool = AtomicBool::new(false);
static STOP: Mutex<Option<tokio::sync::watch::Sender<bool>>> = Mutex::new(None);

pub fn running() -> bool {
    RUNNING.load(Ordering::Relaxed)
}

pub fn start(port: u16) {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    events::open();
    let (stop_tx, stop_rx) = tokio::sync::watch::channel(false);
    *STOP.lock().unwrap() = Some(stop_tx);
    tauri::async_runtime::spawn(async move {
        let listener = match TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], port))).await {
            Ok(l) => l,
            Err(error) => {
                tracing::warn!(%error, port, "Jarwo Terminal remote: port tidak bisa dibuka");
                RUNNING.store(false, Ordering::SeqCst);
                events::close();
                return;
            }
        };
        tracing::info!(port, "Jarwo Terminal remote listening on 127.0.0.1");
        let mut stop = stop_rx;
        loop {
            tokio::select! {
                accepted = listener.accept() => {
                    if let Ok((stream, _)) = accepted {
                        tauri::async_runtime::spawn(connection(stream, stop.clone()));
                    }
                }
                _ = stop.changed() => break,
            }
        }
        RUNNING.store(false, Ordering::SeqCst);
    });
}

pub fn stop() {
    if let Some(tx) = STOP.lock().unwrap().take() {
        let _ = tx.send(true);
    }
    events::close();
    RUNNING.store(false, Ordering::SeqCst);
}

async fn connection(stream: TcpStream, mut stop: tokio::sync::watch::Receiver<bool>) {
    // `tailscale serve` names the tailnet user who opened the page.
    let login = std::sync::Arc::new(Mutex::new(String::new()));
    let seen = login.clone();
    let callback = move |req: &Request, resp: Response| {
        if let Some(v) = req.headers().get("Tailscale-User-Login").and_then(|v| v.to_str().ok()) {
            *seen.lock().unwrap() = v.chars().take(120).collect();
        }
        Ok(resp)
    };
    let Ok(ws) = tokio_tungstenite::accept_hdr_async(stream, callback).await else {
        return;
    };
    let login = login.lock().unwrap().clone();
    let (mut tx, mut rx) = ws.split();

    // Who is this: the first frame must pair or present a token.
    let Some(Ok(Message::Text(first))) = rx.next().await else {
        return;
    };
    let first: Value = serde_json::from_str(&first).unwrap_or(Value::Null);
    let (frames, device) = ws::authenticate(&first, &login);
    for frame in frames {
        let _ = tx.send(text(frame)).await;
    }
    let Some(device) = device else {
        return;
    };
    tracing::info!(device = %device, "Jarwo Terminal remote: phone connected");
    let Some(mut events) = events::subscribe() else {
        return;
    };
    let _ = tx.send(text(ws::welcome(&device))).await;
    let mut attached: HashSet<String> = HashSet::new();
    // Replies to slow requests (Pipeline), sent when they are ready so the
    // session output and events keep flowing meanwhile.
    let (late_tx, mut late_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    loop {
        tokio::select! {
            incoming = rx.next() => {
                let Some(Ok(msg)) = incoming else { break };
                let Message::Text(body) = msg else { continue };
                let request: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
                for reply in ws::handle(&request, &mut attached, &late_tx).await {
                    if tx.send(text(reply)).await.is_err() { return; }
                }
            }
            Some(reply) = late_rx.recv() => {
                if tx.send(text(reply)).await.is_err() { break; }
            }
            event = events.recv() => {
                let reply = match event {
                    Ok(Event::Output { id, seq, data }) if attached.contains(&id) => json!({ "type": "output", "id": id, "seq": seq, "data": data }),
                    Ok(Event::Json(value)) => value,
                    Ok(_) => continue,
                    // Fell behind: the phone re-attaches for a fresh snapshot.
                    Err(broadcast::error::RecvError::Lagged(_)) => json!({ "type": "lagged" }),
                    Err(_) => break,
                };
                if tx.send(text(reply)).await.is_err() { break; }
            }
            _ = stop.changed() => break,
        }
    }
}

fn text(v: Value) -> Message {
    Message::Text(v.to_string())
}
