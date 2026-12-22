//! Pengetahuan produk: linked repos, their index, and shared notes.

use serde::Deserialize;
use serde_json::Value;

use super::{root, Routed};
use crate::domains::knowledge;
use crate::helpers::params::{arg, to_value};

#[derive(Deserialize)]
struct Pick {
    path: String,
    #[serde(default)]
    role: String,
}

pub fn route(method: &str, p: &Value) -> Routed {
    if !method.starts_with("knowledge_") {
        return None;
    }
    Some(call(method, p))
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    let root = root(p)?.display().to_string();
    let root = crate::domains::workspace::files::plain_path(&root);
    let text = |key: &str| arg::<String>(p, key);
    match method {
        "knowledge_open" => to_value(knowledge::open(&root)),
        "knowledge_link" => {
            let picks: Vec<Pick> = arg(p, "repos")?;
            to_value(knowledge::link(&root, &picks.into_iter().map(|x| (x.path, x.role)).collect::<Vec<_>>())?)
        }
        "knowledge_repo_save" => to_value(knowledge::repo_save(&root, &arg::<knowledge::LinkedRepo>(p, "repo")?)?),
        "knowledge_unlink" => to_value(knowledge::unlink(&root, &text("path")?, &text("notes")?)?),
        "knowledge_enabled" => to_value(knowledge::set_enabled(&root, arg(p, "on")?)?),
        "knowledge_note" => to_value(knowledge::note_action(&root, &text("id")?, &text("action")?)?),
        "knowledge_write" => to_value(knowledge::write_note(&root, &text("id").unwrap_or_default(), &arg::<knowledge::NoteDraft>(p, "note")?)?),
        "knowledge_reindex" => to_value(knowledge::reindex(&root, &text("path")?)?),
        "knowledge_search" => to_value(knowledge::search(&root, &text("query").unwrap_or_default(), &text("kind").unwrap_or_default())?),
        other => Err(format!("metode tidak dikenal: {other}")),
    }
}
