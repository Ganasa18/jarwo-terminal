//! The agents' tools (as `JarwoFlow` from jarwo-terminal-hook):
//! pengetahuan_cari searches the product's shared notes and the other repos'
//! files, pengetahuan_usul proposes a note for the owner to keep.

use std::path::Path;

use serde_json::{json, Value};

use super::{data_dir, store};
use crate::domains::design::tool as design_tool;
use crate::domains::session::sessions;

pub fn handle(p: &Value) -> String {
    match run(p) {
        Ok(text) => json!({ "ok": true, "text": text }),
        Err(error) => json!({ "ok": false, "error": error }),
    }
    .to_string()
}

fn run(p: &Value) -> Result<String, String> {
    let (caller, _) = design_tool::session_root(p)?;
    let active = sessions::get(&caller).filter(|s| s.alive && !sessions::stopped_by_owner(&caller)).ok_or("Pengetahuan produk perlu sesi aktif.")?;
    let cwd = p["cwd"].as_str().and_then(|path| Path::new(path).canonicalize().ok()).ok_or("Folder sesi tidak diketahui.")?;
    if Some(&cwd) != Path::new(&active.cwd).canonicalize().ok().as_ref() {
        return Err("Folder sesi tidak cocok.".into());
    }
    let cwd = active.cwd.clone();
    let a = &p["arguments"];
    let text = |key: &str| a[key].as_str().unwrap_or_default().trim().to_string();
    match p["tool"].as_str().unwrap_or_default() {
        "pengetahuan_cari" => {
            let query = text("query");
            if query.is_empty() || query.len() > 512 {
                return Err("query wajib berupa teks 1–512 byte.".into());
            }
            let kind = text("jenis");
            if !kind.is_empty() && !["contract", "decision", "rule", "file"].contains(&kind.as_str()) {
                return Err("jenis: contract, decision, rule atau file".into());
            }
            let found = store::agent_search(&data_dir(), &cwd, &query, &kind, &active.agent)?;
            Ok(serde_json::to_string_pretty(&found).unwrap_or_default())
        }
        "pengetahuan_usul" => store::propose(&data_dir(), &cwd, &text("jenis"), &text("judul"), &text("isi"), &text("file"), &text("kode"), &active.agent),
        other => Err(format!("alat tidak dikenal: {other}")),
    }
}
