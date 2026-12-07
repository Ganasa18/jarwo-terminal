//! QA with computer use: an agent tests a card that passed review, or one
//! thing the owner wants tried, in a Docker VM of its own, apart from the
//! owner's PC.
//!
//!   image.rs       the QA desktop image (Chromium, xdotool, noVNC, ffmpeg), built once
//!   vm.rs          a VM per run: capped RAM, CPUs and disk, nothing of the PC mounted
//!   tool.rs        qa_layar and qa_aksi, the tester's screen and hands
//!   playground.rs  one VM on demand to try one thing at a time; the recordings
//!
//! When a card is tested, and by whom, is the pipeline's (pipeline/qa_flow.rs).

mod docker;
mod image;
mod playground;
mod tool;
mod vm;

pub use playground::{ask as playground_ask, open_recording, recordings, start as playground_start, state as playground_state, stop as playground_stop};
pub use tool::{bind, handle as tool_handle};
pub use vm::{list, live_url, name_for, ready, start, status, stop, VmSpec};
