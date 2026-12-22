//! Pengetahuan produk: several repos linked as one product, an incremental
//! index of each (index.rs), and shared notes (contracts, decisions, rules)
//! that agents in every linked repo can search. Agents propose notes; only the
//! ones the owner keeps reach other agents. Notes are hints with their source:
//! a note whose source file changed says so, and code is still read from the
//! repo itself. Everything stays on this PC.

pub mod index;
pub mod model;
pub mod store;
mod tool;

#[cfg(test)]
mod tests;

use std::path::PathBuf;

pub use model::*;
pub use tool::handle as tool_handle;

use crate::domains::workspace::projects;

/// Where products and indexes are kept.
pub fn data_dir() -> PathBuf {
    crate::infra::platform::config_dir()
}

/// The folders the owner added: workspaces and the repos of parent folders.
fn listed() -> Vec<(String, String)> {
    let mut out = Vec::new();
    for w in projects::saved() {
        if w.repos.is_empty() {
            out.push((w.path.clone(), w.name.clone()));
        }
        for r in w.repos {
            out.push((r.path, r.name));
        }
    }
    out
}

pub fn open(root: &str) -> View {
    store::open(&data_dir(), root, &listed())
}

pub fn link(root: &str, picks: &[(String, String)]) -> Result<View, String> {
    store::link(&data_dir(), root, picks, &projects::is_listed)?;
    Ok(open(root))
}

pub fn repo_save(root: &str, repo: &LinkedRepo) -> Result<View, String> {
    store::repo_save(&data_dir(), root, repo)?;
    Ok(open(root))
}

pub fn unlink(root: &str, path: &str, notes: &str) -> Result<View, String> {
    store::unlink(&data_dir(), root, path, notes)?;
    Ok(open(root))
}

pub fn set_enabled(root: &str, on: bool) -> Result<View, String> {
    store::set_enabled(&data_dir(), root, on)?;
    Ok(open(root))
}

pub fn note_action(root: &str, id: &str, action: &str) -> Result<View, String> {
    store::note_action(&data_dir(), root, id, action)?;
    Ok(open(root))
}

pub fn write_note(root: &str, id: &str, draft: &NoteDraft) -> Result<View, String> {
    store::write_note(&data_dir(), root, id, draft)?;
    Ok(open(root))
}

/// "Indeks ulang semua": drop the index and build it again in the background.
pub fn reindex(root: &str, path: &str) -> Result<View, String> {
    let dir = data_dir();
    let all = store::load(&dir);
    let p = &all.products[store::product_of(&all, root).ok_or("Workspace ini belum tertaut ke produk.")?];
    let repo = p.repos.iter().find(|r| store::same(&r.path, path)).ok_or("repo tidak ditemukan")?.clone();
    index::clear(&dir, &repo.path);
    index::kick(&dir, &repo);
    Ok(open(root))
}

pub fn search(root: &str, query: &str, kind: &str) -> Result<Search, String> {
    store::search(&data_dir(), root, query, kind)
}

/// One sentence for a Kanban worker's prompt: search the other repos before
/// guessing their contracts, propose what this card settles. Empty when the
/// session's repo is in no product or the owner turned it off.
pub fn card_rule(cwd: &std::path::Path, card: &str, english: bool) -> String {
    let Some(r) = store::reach(&data_dir(), &cwd.display().to_string()) else { return String::new() };
    let others = if r.others.is_empty() { String::new() } else { format!(" ({})", r.others.join(", ")) };
    let mut out = String::new();
    if english {
        if r.read {
            out += &format!(" This repo is part of product \"{}\"{others}: call pengetahuan_cari before guessing how another repo's API, contract or data works.", r.product);
        }
        if r.propose {
            out += &format!(" If this issue settles a contract, decision or rule another repo depends on, propose it once with pengetahuan_usul (kode \"{card}\") before your final report.");
        }
    } else {
        if r.read {
            out += &format!(" Repo ini bagian dari produk \"{}\"{others}: panggil pengetahuan_cari sebelum menebak API, kontrak atau data repo lain.", r.product);
        }
        if r.propose {
            out += &format!(" Bila issue ini menetapkan kontrak, keputusan atau aturan yang dipakai repo lain, usulkan sekali dengan pengetahuan_usul (kode \"{card}\") sebelum laporan akhir.");
        }
    }
    out
}
