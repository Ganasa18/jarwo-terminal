//! Agent CLI sessions: what each CLI needs (adapters), the ConPTY that runs
//! it (pty), the session list and its output ring (sessions), starting and
//! resuming (launch), reading its conversation (transcript, opencode) and
//! continuing it in another CLI (handoff), and local files handed to it
//! (attach).

pub mod adapters;
pub mod attach;
pub mod output;
pub mod handoff;
mod journal;
pub mod launch;
mod background;
mod open_turn;
pub mod opencode;
pub mod pty;
pub mod self_update;
pub mod sessions;
pub mod transcript;
