//! Productions in the workspace: `.jarwo/productions/<id>/` holds
//! production.json, the composition and the renders, so they travel with the
//! project. One lock around read-change-write; a crash leaves the old file.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{json, Value};

use super::model::{Production, State};
use crate::helpers::time::now_ms;
use crate::domains::workspace::previews;
use crate::infra::{events, media, platform};

static WRITING: Mutex<()> = Mutex::new(());

pub fn folder(root: &Path, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || id.len() > 40 || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Produksi tidak ditemukan.".into());
    }
    Ok(root.join(".jarwo").join("productions").join(id))
}

fn read(root: &Path, id: &str) -> Result<Production, String> {
    let file = folder(root, id)?.join("production.json");
    let bytes = std::fs::read(file).map_err(|_| "Produksi tidak ditemukan.".to_string())?;
    let p: Production = serde_json::from_slice(&bytes).map_err(|e| format!("Berkas produksi {id} rusak: {e}"))?;
    // The folder's name is the id: a copied folder does not write into the first one.
    if p.id != id { return Err(format!("Berkas produksi {id} milik {}.", p.id)); }
    Ok(p)
}

fn write(root: &Path, p: &Production) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(p).map_err(|e| e.to_string())?;
    platform::atomic_write(&folder(root, &p.id)?.join("production.json"), &bytes, &p.id)?;
    events::emit_with(|| json!({ "type": "production_changed", "id": p.id, "session": p.session }));
    Ok(())
}

pub fn create(root: &Path, p: &Production) -> Result<PathBuf, String> {
    let _one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let dir = folder(root, &p.id)?;
    if dir.exists() {
        return Err("Produksi ini sudah ada.".into());
    }
    std::fs::create_dir_all(dir.join("composition").join("assets")).map_err(|e| e.to_string())?;
    write(root, p)?;
    Ok(dir)
}

pub fn edit<T>(root: &Path, id: &str, change: impl FnOnce(&mut Production) -> Result<T, String>) -> Result<T, String> {
    let _one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let mut p = settled(read(root, id)?);
    let out = change(&mut p)?;
    p.updated = now_ms();
    write(root, &p)?;
    Ok(out)
}

/// A render no process of this Jarwo works on was cut off when Jarwo closed.
fn settled(mut p: Production) -> Production {
    if p.state == State::Rendering && !super::render::running(&p.id) {
        p.state = State::Failed;
        p.problem = "Render terputus karena Jarwo ditutup. Render lagi untuk melanjutkan.".into();
    }
    p
}

pub fn open(root: &Path, id: &str) -> Result<Production, String> {
    read(root, id).map(settled)
}

/// Newest first; a folder that cannot be read is left out.
pub fn list(root: &Path) -> Vec<Production> {
    let mut out: Vec<Production> = std::fs::read_dir(root.join(".jarwo").join("productions"))
        .into_iter().flatten().flatten()
        .filter_map(|e| open(root, e.file_name().to_str()?).ok())
        .collect();
    out.sort_by(|a, b| b.created.cmp(&a.created).then_with(|| b.id.cmp(&a.id)));
    out
}

/// The owner's yes to the storyboard (never an agent's: routes/ipc only).
pub fn approve(root: &Path, id: &str) -> Result<Production, String> {
    edit(root, id, |p| {
        if p.state != State::Waiting {
            return Err("Tidak ada storyboard yang menunggu persetujuan.".into());
        }
        p.go(State::Building)?;
        Ok(p.clone())
    })
}

/// The file of version `n`, as the store wrote it: never a path from outside.
fn video(root: &Path, id: &str, n: u32) -> Result<(Production, PathBuf), String> {
    let p = open(root, id)?;
    if !p.versions.iter().any(|v| v.n == n) {
        return Err("Versi itu tidak ada.".into());
    }
    let file = folder(root, id)?.join("renders").join(format!("v{n}.mp4"));
    let plain = std::fs::symlink_metadata(&file).is_ok_and(|m| m.is_file());
    if plain { Ok((p, file)) } else { Err("Berkas video ini sudah tidak ada.".into()) }
}

/// A video for the window's player, in pieces.
pub fn piece(root: &Path, id: &str, n: u32, offset: u64) -> Result<Value, String> {
    let (_, file) = video(root, id, n)?;
    let (size, data) = media::piece(&file, offset)?.ok_or("Video ini terlalu besar untuk diputar di sini. Simpan dulu, lalu buka dari Downloads.")?;
    Ok(json!({ "size": size, "data": data }))
}

/// A copy in Downloads; its path.
pub fn save(root: &Path, id: &str, n: u32) -> Result<String, String> {
    let (p, file) = video(root, id, n)?;
    let name = previews::stem_part(&p.title);
    media::to_downloads(&file, if name.is_empty() { "video" } else { &name }, "mp4").map(|to| to.to_string_lossy().into_owned())
}

#[cfg(test)]
pub(super) fn temp_root(name: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!("jt-production-{}-{name}-{}", std::process::id(), now_ms()));
    std::fs::create_dir_all(&root).unwrap();
    root
}

#[cfg(test)]
mod tests {
    use super::super::model::{sample, Version};
    use super::*;

    #[test]
    fn it_survives_closing_and_a_cut_off_render_can_go_on() {
        let root = temp_root("store");
        create(&root, &sample("cut")).unwrap();
        assert!(create(&root, &sample("cut")).is_err());
        edit(&root, "cut", |p| { p.plan(&[("A".into(), String::new(), 1.0)])?; p.go(State::Building)?; p.go(State::Rendering) }).unwrap();
        // Nothing here renders it: as after a restart.
        let p = open(&root, "cut").unwrap();
        assert_eq!((p.state, p.frames()), (State::Failed, 30));
        assert!(p.problem.contains("terputus"));
        edit(&root, "cut", |p| p.go(State::Rendering)).unwrap();
        // A change that is refused writes nothing.
        let before = std::fs::read(folder(&root, "cut").unwrap().join("production.json")).unwrap();
        assert!(edit(&root, "cut", |p| { p.title = "lain".into(); p.go(State::Draft) }).is_err());
        assert_eq!(before, std::fs::read(folder(&root, "cut").unwrap().join("production.json")).unwrap());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_plain_ids_and_only_the_owners_yes_to_a_waiting_plan() {
        let root = temp_root("ids");
        for bad in ["", "..", "a/b", "a\\b", "p1.", "C:"] {
            assert!(open(&root, bad).is_err(), "{bad}");
        }
        create(&root, &sample("p1")).unwrap();
        assert!(approve(&root, "p1").is_err());
        edit(&root, "p1", |p| p.go(State::Waiting)).unwrap();
        assert_eq!(approve(&root, "p1").unwrap().state, State::Building);
        // Only a version that is listed, and only a plain file.
        std::fs::create_dir_all(root.join(".jarwo/productions/p1/renders")).unwrap();
        std::fs::write(root.join(".jarwo/productions/p1/renders/v1.mp4"), b"abc").unwrap();
        assert!(piece(&root, "p1", 1, 0).is_err() && save(&root, "p1", 1).is_err());
        let v = Version { n: 1, draft: true, file: "../../../secret".into(), width: 1, height: 1, frames: 1, sound: false, bytes: 3, sha256: String::new(), at: 1, took_ms: 1 };
        edit(&root, "p1", |p| { p.versions = vec![v.clone(), Version { n: 2, ..v }]; Ok(()) }).unwrap();
        assert_eq!(piece(&root, "p1", 1, 1).unwrap(), json!({ "size": 3, "data": "YmM=" }));
        assert!(piece(&root, "p1", 2, 0).unwrap_err().contains("sudah tidak ada"));
        std::fs::create_dir_all(root.join(".jarwo/productions/p2")).unwrap();
        std::fs::copy(root.join(".jarwo/productions/p1/production.json"), root.join(".jarwo/productions/p2/production.json")).unwrap();
        assert_eq!(list(&root).len(), 1, "a copied folder is not a second production");
        std::fs::remove_dir_all(root).unwrap();
    }
}
