//! Pipeline: a blueprint (domains/spec) carried from its PRD to running code.
//!
//!   1. Planning & design — three review gates, in order:
//!        prd   PRD.md and the other blueprint documents
//!        alur  USER_FLOW.md and the diagrams the owner revised by hand
//!        ui    the blueprint's design on the canvas
//!      Each gate is reviewed by the owner (mode "manusia") or by at least
//!      two AI agents that vote (mode "ai"): each reviewer is a fresh agent
//!      session that reads the material and calls `review_kirim`. A majority
//!      decides; a tie goes to the owner, whose own decision always wins.
//!   2. Task decomposition — an agent turns the approved material into
//!      technical issues with `issue_tulis`; they become the Kanban's cards.
//!   3. Execution — the orchestrator starts an agent session per card whose
//!      dependencies are done, highest priority first, up to `parallel` at a
//!      time; each agent reports with `kanban_lapor`. Cards of one module are
//!      one package: one agent, one branch, one review (package.rs, chain.rs).
//!   4. QA: a card that passed review and changed what people see is
//!      tested by an agent with computer use in a Docker VM (qa_flow.rs).
//!
//! Each card works on its own branch in a worktree Jarwo makes, merged into
//! one dev branch per blueprint once it passes review (branches.rs).
//!
//! The agent's tools arrive from jarwo-terminal-hook mcp-design as
//! `JarwoFlow`. Everything lives in the project, beside the blueprint:
//! `docs/spec/<blueprint>/pipeline.json`.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use super::design::tool as design_tool;
use super::session::{launch, sessions};
use super::session::launch::Start;
use super::settings::ui_language;
use super::spec;
use super::workspace::docs as project_docs;

mod model;
mod store;
mod review;
mod designs;
mod revise;
mod issues;
mod kanban;
mod orchestrator;
mod prompts;
mod approval;
mod versions;
mod asks;
mod road;
mod chain;
mod package;
mod grouping;
mod cast;
mod stuck;
mod steps;
mod log;
mod behind;
mod test_edits;
mod orchestration;
mod convergence;
mod diagnostics;
mod recovery;
mod history;
mod security;
mod security_review;
mod test_gate;
pub mod levels;
mod qa_flow;
mod waits;
mod limits;
mod requests;
mod branches;
mod view;
mod tool;
#[cfg(test)]
mod tests;

pub use model::*;
pub use store::*;
pub use review::*;
pub use designs::*;
pub use revise::*;
pub use issues::*;
pub use kanban::*;
pub use orchestrator::*;
pub use grouping::{card_group, packages, plan_accept, plan_again};
pub use stuck::stuck_log;
pub use versions::{card_use, left, version_diff};
use prompts::*;
pub use orchestration::*;
pub use qa_flow::*;
pub use waits::*;
pub use limits::*;
pub use requests::*;
pub use view::*;
pub use tool::*;
pub use log::{card_log, logs, setup};
pub use history::{memory_forget, memory_list};
pub use test_gate::{gate_open, gate_save, gate_try};
