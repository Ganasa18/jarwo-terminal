//! OS and I/O adapters: paths and files on this PC, the folder dialog, the
//! named pipe the agents' hook relay talks to, and the event bus that tells
//! the phone what changed.

pub mod events;
pub mod folder_picker;
pub mod hook_pipe;
pub mod media;
pub mod platform;
pub mod shell;
pub mod ws_server;
