//! Agent CLI sessions: what each CLI needs (adapters), the ConPTY that runs
//! it (pty), the session list and its output ring (sessions), starting and
//! resuming (launch), reading its conversation (transcript, opencode) and
//! continuing it in another CLI (handoff).

pub mod adapters;
pub mod handoff;
pub mod launch;
pub mod opencode;
pub mod pty;
pub mod sessions;
pub mod transcript;
