//! Plugins (Setelan › Plugin): themes, file icons and code languages from the
//! owner's team (a Git repo or a folder) and from Orca's public catalogs.
//! The format is Orca's `orca-plugin.json`, so one plugin works in both apps.
//!
//! A plugin that only changes looks is used as it is. One that brings panels,
//! commands or a worker waits for the owner's permission (`store::allow`),
//! then: panels run in frames of their own (frames.rs), its code in a Node
//! process of its own (worker.rs), and both reach Jarwo only through
//! `host::call`, which checks the permissions. `model::support` says which
//! parts of a plugin Jarwo can use.

mod active;
pub mod catalog;
pub mod content;
mod context;
mod create;
mod data;
pub mod desk;
pub mod events;
mod frames;
pub mod hooks;
pub mod host;
mod install;
mod log;
mod mcp;
pub mod mine;
mod model;
mod store;
mod worker;
#[cfg(test)]
mod tests;

pub use active::contributions;
pub use create::{create, task};
pub use frames::compiled;
pub use install::{install, remove, Shown};
pub use store::{allow, choose, enable};
