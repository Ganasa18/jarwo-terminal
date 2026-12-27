//! Produksi Video: a video asked for in chat, planned in scenes, written as
//! one HyperFrames composition and rendered on this PC.
//!
//!   model    what a production is: its state, scenes (in frames) and versions
//!   store    `.jarwo/productions/<id>/production.json` in the workspace
//!   intake   which files a composition may bring to a render
//!   render   the queue: one render at a time, watched, checked, kept as a version
//!   abilities what each agent may do with it (Setelan › HyperFrames)
//!   engine   HyperFrames, pinned, in Jarwo's own folder; the only module that knows it
//!   tool     `produksi_video`, what the agents call
//!
//! The composition (`composition/index.html`) is the only truth: agents and
//! the editor change the same file. The blueprint is docs/spec/produksi-video/.

pub mod abilities;
pub mod engine;
mod intake;
mod model;
mod render;
mod store;
mod tool;

pub use render::{busy, cancel, start as render_start};
pub use store::{approve, list, open, piece, save};
pub use tool::handle as tool_handle;
