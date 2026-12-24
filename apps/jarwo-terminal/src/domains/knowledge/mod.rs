//! Pengetahuan produk: several repos linked as one product, an incremental
//! index of each (index.rs), and shared notes (contracts, decisions, rules)
//! that agents in every linked repo can search. Agents propose notes; only the
//! ones the owner keeps reach other agents. Notes are hints with their source:
//! a note whose source file changed says so, and code is still read from the
//! repo itself. Everything stays on this PC.

pub mod index;
pub mod model;
mod phone;
pub mod store;
mod tool;

#[cfg(test)]
mod tests;

use std::path::PathBuf;

pub use model::*;
pub use phone::handles as phone_handles;
pub use tool::handle as tool_handle;

use crate::domains::workspace::projects;

/// Where products and indexes are kept.
pub fn data_dir() -> PathBuf {
    crate::infra::platform::config_dir()
}

/// Refresh the linked repos' indexes in the background, from app start.
pub fn spawn() {
    index::watch(data_dir());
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

/// A phone's request about the proposals that wait for the owner.
pub fn phone_reply(r: &serde_json::Value) -> Result<serde_json::Value, String> {
    phone::reply(&data_dir(), r)
}

/// Who a prompt is for: the worker on a card, the card's reviewer, or the
/// agent that turns a blueprint or a request into issues.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Role {
    Work,
    Review,
    Plan,
    /// The owner's own session, told once when it starts.
    Chat,
}

/// A sentence or two for an agent's prompt about product knowledge. Empty when
/// the folder is in no product, the owner turned it off, or the role has
/// nothing to do with it. The QA tester gets none: it tries the screen against
/// the criteria, and contracts are the reviewer's.
pub fn prompt_rule(cwd: &std::path::Path, role: Role, card: &str, english: bool) -> String {
    let Some(r) = store::reach(&data_dir(), &cwd.display().to_string()) else { return String::new() };
    rule_text(&r, role, card, english)
}

/// The wording of `prompt_rule`, apart so the tests read it without a data folder.
pub fn rule_text(r: &store::Reach, role: Role, card: &str, english: bool) -> String {
    let others = if r.others.is_empty() { String::new() } else { format!(" ({})", r.others.join(", ")) };
    let product = &r.product;
    let mut out = String::new();
    match (role, english) {
        (Role::Work, true) => {
            if r.read {
                out += &format!(" This repo is part of product \"{product}\"{others}: call pengetahuan_cari before guessing how another repo's API, contract or data works.");
            }
            if r.propose {
                out += &format!(" If this issue settles a contract, decision or rule another repo depends on, propose it once with pengetahuan_usul (kode \"{card}\") before your final report.");
            }
        }
        (Role::Work, false) => {
            if r.read {
                out += &format!(" Repo ini bagian dari produk \"{product}\"{others}: panggil pengetahuan_cari sebelum menebak API, kontrak atau data repo lain.");
            }
            if r.propose {
                out += &format!(" Bila issue ini menetapkan kontrak, keputusan atau aturan yang dipakai repo lain, usulkan sekali dengan pengetahuan_usul (kode \"{card}\") sebelum laporan akhir.");
            }
        }
        (Role::Chat, true) if r.read => {
            out += &format!("This repo is part of product \"{product}\"{others}. Before guessing how another repo's API, contract or data works, call the jarwo-terminal tool pengetahuan_cari.");
        }
        (Role::Chat, false) if r.read => {
            out += &format!("Repo ini bagian dari produk \"{product}\"{others}. Sebelum menebak API, kontrak atau data repo lain, panggil alat jarwo-terminal pengetahuan_cari.");
        }
        (Role::Review, true) if r.read => {
            out += &format!(" This repo is part of product \"{product}\"{others}: call pengetahuan_cari with jenis contract for the APIs, data or messages this change touches. Breaking an active contract is a BLOCKING finding that names the note; if the contract itself should change, say so in catatan.");
        }
        (Role::Review, false) if r.read => {
            out += &format!(" Repo ini bagian dari produk \"{product}\"{others}: panggil pengetahuan_cari dengan jenis contract untuk API, data atau pesan yang disentuh perubahan ini. Melanggar kontrak yang aktif adalah temuan BLOCKING yang menyebut catatannya; bila kontraknya sendiri perlu berubah, tulis di catatan.");
        }
        (Role::Plan, true) if r.read => {
            out += &format!(" This work is part of product \"{product}\"{others}: call pengetahuan_cari for the contracts and decisions it touches. When an issue changes something another repo relies on, name that repo and the contract in its description, and add a criterion that keeps it working or says how it changes.");
        }
        (Role::Plan, false) if r.read => {
            out += &format!(" Pekerjaan ini bagian dari produk \"{product}\"{others}: panggil pengetahuan_cari untuk kontrak dan keputusan yang disentuhnya. Bila sebuah issue mengubah sesuatu yang dipakai repo lain, sebut repo dan kontraknya di deskripsi, dan tambahkan kriteria yang menjaganya tetap jalan atau menjelaskan perubahannya.");
        }
        _ => {}
    }
    out
}
