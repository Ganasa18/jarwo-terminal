//! Produksi Video: the owner's side (the agents' is the tool `produksi_video`).
//! A card in the chat names its session, a page names its workspace.

use std::path::PathBuf;

use serde_json::{json, Value};

use super::{root, Routed};
use crate::domains::design;
use crate::domains::production::{self, abilities, engine::Engine};
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    method.starts_with("production_").then(|| call(method, p))
}

/// The workspace: the session's, whichever worktree it runs in, or the one given.
fn place(p: &Value) -> Result<PathBuf, String> {
    match p["session"].as_str().filter(|s| !s.is_empty()) {
        Some(session) => design::tool::session_root(&json!({ "jarwo_terminal": session })).map(|(_, root)| root),
        None => root(p),
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    let id = || arg::<String>(p, "id");
    match method {
        "production_list" => to_value(production::list(&place(p)?)),
        "production_open" => to_value(production::open(&place(p)?, &id()?)?),
        "production_approve" => to_value(production::approve(&place(p)?, &id()?)?),
        "production_render" => to_value(production::render_start(&place(p)?, &id()?, arg(p, "draft")?)?),
        "production_cancel" => to_value(production::cancel(&place(p)?, &id()?)?),
        "production_file" => production::piece(&place(p)?, &id()?, arg(p, "version")?, arg(p, "offset").unwrap_or(0)),
        "production_save" => to_value(production::save(&place(p)?, &id()?, arg(p, "version")?)?),
        "production_engine" => to_value(Engine::here().status()),
        "production_engine_install" => to_value(Engine::here().install()?),
        "production_engine_remove" => {
            if production::busy() {
                return Err("Masih ada video yang dirender. Tunggu atau hentikan dulu.".into());
            }
            to_value(Engine::here().remove()?)
        }
        "production_engine_latest" => to_value(Engine::latest()?),
        "production_abilities" => to_value(abilities::table()?),
        "production_ability_set" => to_value(abilities::set(&arg::<String>(p, "agent")?, &arg::<String>(p, "ability")?, arg(p, "on")?)?),
        other => Err(format!("unknown method: {other}")),
    }
}
