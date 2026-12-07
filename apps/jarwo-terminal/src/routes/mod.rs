//! The API layer, thin: read the request, call a domain, shape the reply.
//!   ipc/   the window's calls (one Tauri command, `terminal_call`)
//!   ws/    the phone's WebSocket requests
//!   hook/  the agents' MCP tools and hook events from the hook pipe

pub mod hook;
pub mod ipc;
pub mod ws;
