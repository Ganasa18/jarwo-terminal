//! Produksi Video: the owner's side (the agents' is the tool `produksi_video`).

use serde_json::Value;

use super::{root, Routed};
use crate::domains::production::{self, engine::Engine};
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    method.starts_with("production_").then(|| call(method, p))
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    let id = || arg::<String>(p, "id");
    match method {
        "production_list" => to_value(production::list(&root(p)?)),
        "production_open" => to_value(production::open(&root(p)?, &id()?)?),
        "production_approve" => to_value(production::approve(&root(p)?, &id()?)?),
        "production_render" => to_value(production::render_start(&root(p)?, &id()?, arg(p, "draft")?)?),
        "production_cancel" => to_value(production::cancel(&root(p)?, &id()?)?),
        "production_engine" => to_value(Engine::here().status()),
        "production_engine_install" => to_value(Engine::here().install()?),
        other => Err(format!("unknown method: {other}")),
    }
}
