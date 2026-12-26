//! QA with computer use: an agent tests a card that passed review, or one
//! thing the owner wants tried, in a Docker VM of its own, apart from the
//! owner's PC.
//!
//!   image.rs       the QA desktop image (Chromium, xdotool, noVNC, ffmpeg), built once
//!   vm.rs          a VM per run: capped RAM, CPUs and disk, nothing of the PC mounted
//!   tool.rs        qa_layar and qa_aksi, the tester's screen and hands; qa_lapor, a try reported
//!   app.rs         qa_app: a desktop app built for Linux and opened on the VM's screen
//!   cdp.rs         the VM's browser: the element the owner picks, the steps the owner records
//!   page.rs        what the page shows as text: elements with ids, messages, errors; checks; loops
//!   examples.rs    the owner's examples: recorded steps and positive or negative marks
//!   playground.rs  one VM on demand to try things, explore from examples; the recordings
//!   auto/          automatic web tests: a plan walked in a headless browser on this PC
//!   feature.rs     Uji fitur: the tests agents run on this PC itself, with their proof
//!   feature_phone.rs  the automatic ones on a paired phone
//!
//! When a card is tested, and by whom, is the pipeline's (pipeline/qa_flow.rs).

mod app;
pub mod auto;
pub(crate) use app::build_observation;
#[cfg(test)]
pub(crate) use app::with_failed_job;
mod cdp;
mod docker;
mod examples;
pub mod feature;
pub mod feature_phone;
mod image;
mod page;
pub(crate) mod media;
mod playground;
pub mod standalone;
mod tool;
mod progress;
pub use progress::{stage, stalled};
mod vm;

pub use examples::{delete as example_delete, list as examples, save as example_save, Mark};
pub use playground::{
    ask as playground_ask, delete_recordings, explore as playground_explore, open_recording, pick as playground_pick, recording_path, record_start, record_steps, record_stop, recordings,
    sessions as playground_sessions, start as playground_start, state as playground_state, stop as playground_stop,
};
pub use tool::{bind, bound, handle as tool_handle};
pub use vm::{list, live_url, name_for, ready, start, status, stop, VmSpec};
