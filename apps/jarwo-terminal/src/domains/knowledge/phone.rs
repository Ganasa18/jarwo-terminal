//! The proposals that wait for the owner, on the phone (`knowledge_v1`,
//! contract in docs/mobile/knowledge.md). The phone keeps or rejects one;
//! editing notes, repos and settings stay on the PC.

use std::path::Path;

use serde_json::{json, Value};

use super::model::{Product, PROPOSED};
use super::store;

pub fn handles(kind: &str) -> bool {
    matches!(kind, "knowledge_proposals" | "knowledge_decide")
}

/// One request, answered with its `type` and `request_id`.
pub fn reply(dir: &Path, r: &Value) -> Result<Value, String> {
    let text = |key: &str| r[key].as_str().unwrap_or_default();
    let mut out = match text("type") {
        "knowledge_proposals" => proposals(dir),
        "knowledge_decide" => {
            decide(dir, text("product"), text("note"), text("action"))?;
            proposals(dir)
        }
        other => return Err(format!("tidak dikenal: {other}")),
    };
    out["type"] = r["type"].clone();
    out["request_id"] = json!(text("request_id"));
    Ok(out)
}

/// Every product with proposals, newest proposal first.
fn proposals(dir: &Path) -> Value {
    let products: Vec<Value> = store::load(dir).products.iter().filter_map(waiting).collect();
    let count: usize = products.iter().map(|p| p["proposals"].as_array().map_or(0, Vec::len)).sum();
    json!({ "count": count, "products": products })
}

fn waiting(p: &Product) -> Option<Value> {
    let mut notes: Vec<_> = p.notes.iter().filter(|n| n.status == PROPOSED).collect();
    notes.sort_by_key(|x| std::cmp::Reverse(x.created_ms));
    let rows: Vec<Value> = notes
        .into_iter()
        .map(|n| {
            let v = store::note_view(p, n);
            json!({ "id": v.id, "kind": v.kind, "title": v.title, "body": v.body, "repo": v.repo_name, "file": v.file, "card": v.card, "by": v.by, "at": v.created_ms })
        })
        .collect();
    (!rows.is_empty()).then(|| json!({ "id": p.id, "name": p.name, "enabled": p.enabled, "proposals": rows }))
}

fn decide(dir: &Path, product: &str, note: &str, action: &str) -> Result<(), String> {
    if !["keep", "reject"].contains(&action) {
        return Err("action: keep atau reject".into());
    }
    let all = store::load(dir);
    let root = all.products.iter().find(|p| p.id == product).and_then(|p| p.repos.first()).map(|r| r.path.clone()).ok_or("produk tidak ditemukan")?;
    store::note_action(dir, &root, note, action)
}
