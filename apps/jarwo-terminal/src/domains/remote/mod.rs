//! The phone link: pairing and devices (config), Tailscale (tailnet) and the
//! permission cards the phone can answer (permissions). The WebSocket
//! itself is infra/ws_server; the phone's requests are answered in routes/ws.

pub mod config;
pub mod permissions;
pub mod tailnet;
