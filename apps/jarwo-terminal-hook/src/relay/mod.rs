//! The hook-event relay: what an agent's hook hands us on stdin, made into
//! one line for Jarwo Terminal (payload, normalize), and what the agent
//! expects back on stdout (reply).

pub mod normalize;
mod payload;
pub mod reply;

pub use payload::{prepare, Args};
