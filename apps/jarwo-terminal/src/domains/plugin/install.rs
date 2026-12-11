//! Putting a plugin on this PC and taking it off. From a catalog: exactly the
//! commit it lists. From the team: a copy of what its repo holds now. A folder
//! on this PC is read in place, so an edit shows the next time it loads.

use std::path::{Path, PathBuf};

use super::model::{safe_id, Manifest, Origin, Support};
use super::{catalog, mine, store};
use crate::domains::workspace::worktrees;

const MAX_FILES: usize = 2000;
const MAX_BYTES: u64 = 50 * 1024 * 1024;
const GIT_SECS: u64 = 120;

/// Git for a repo that is not the owner's: no links, hooks or LFS downloads, https and ssh only.
fn git(cwd: &Path, args: &[&str]) -> Result<String, String> {
    const SAFE: [&str; 12] = [
        "-c", "core.symlinks=false",
        "-c", "core.hooksPath=/dev/null",
        "-c", "protocol.allow=never",
        "-c", "protocol.https.allow=always",
        "-c", "protocol.ssh.allow=always",
        "-c", "filter.lfs.required=false",
    ];
    let args: Vec<&str> = SAFE.iter().chain(["-c", "filter.lfs.smudge=", "-c", "filter.lfs.process="].iter()).chain(args).copied().collect();
    worktrees::git(cwd, &args, GIT_SECS)
}

/// A folder of its own under `plugins/`, removed when dropped.
struct Temp(PathBuf);

impl Temp {
    fn new() -> Result<Self, String> {
        let dir = store::root().join(format!("tmp-{:016x}", rand::random::<u64>()));
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(Temp(dir))
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Copies a plugin's files; links and `.git` are left out, the size is limited.
fn copy(from: &Path, to: &Path) -> Result<(), String> {
    let (mut files, mut bytes) = (0, 0);
    let mut queue = vec![(from.to_path_buf(), to.to_path_buf())];
    while let Some((from, to)) = queue.pop() {
        std::fs::create_dir_all(&to).map_err(|e| e.to_string())?;
        for entry in std::fs::read_dir(&from).map_err(|e| e.to_string())?.flatten() {
            let kind = entry.file_type().map_err(|e| e.to_string())?;
            let name = entry.file_name();
            if kind.is_dir() {
                if name != ".git" && name != "node_modules" {
                    queue.push((entry.path(), to.join(&name)));
                }
            } else if kind.is_file() {
                files += 1;
                bytes += entry.metadata().map_err(|e| e.to_string())?.len();
                if files > MAX_FILES || bytes > MAX_BYTES {
                    return Err("Plugin terlalu besar (paling banyak 2.000 file, 50 MB)".into());
                }
                std::fs::copy(entry.path(), to.join(&name)).map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

/// The catalog's release of a plugin, checked out: only its folder, only that commit.
fn checkout(entry: &catalog::Entry, dir: &Path) -> Result<String, String> {
    let commit = &entry.release().ok_or("tidak ada rilis")?.commit;
    git(dir, &["init", "-q"])?;
    git(dir, &["remote", "add", "--", "origin", &entry.source.url])?;
    if !entry.source.path.is_empty() {
        git(dir, &["sparse-checkout", "set", "--no-cone", &format!("/{}/", entry.source.path)])?;
    }
    git(dir, &["fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", commit])?;
    git(dir, &["checkout", "-q", "--detach", commit])?;
    Ok(commit.clone())
}

/// Swaps a plugin's files in: the old ones stay until the new ones are complete.
fn place(id: &str, from: &Path) -> Result<(), String> {
    let dir = store::installed_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let (new, old, target) = (dir.join(format!(".{id}.new")), dir.join(format!(".{id}.old")), dir.join(id));
    let _ = std::fs::remove_dir_all(&new);
    let _ = std::fs::remove_dir_all(&old);
    copy(from, &new).inspect_err(|_| drop(std::fs::remove_dir_all(&new)))?;
    let had = target.exists();
    if had {
        std::fs::rename(&target, &old).map_err(|e| format!("Plugin lama sedang dipakai: {e}"))?;
    }
    if let Err(e) = std::fs::rename(&new, &target) {
        if had {
            let _ = std::fs::rename(&old, &target);
        }
        return Err(e.to_string());
    }
    let _ = std::fs::remove_dir_all(&old);
    Ok(())
}

/// What the owner saw a plugin asks for.
#[derive(serde::Deserialize)]
pub struct Shown {
    runs_code: bool,
    capabilities: Vec<String>,
}

impl Shown {
    fn covers(&self, m: &Manifest) -> bool {
        (self.runs_code || !m.runs_code()) && m.capabilities.iter().all(|c| self.capabilities.contains(c))
    }
}

fn usable(m: &Manifest) -> Result<(), String> {
    if m.item(m.id.clone(), Origin::Folder, String::new()).support == Support::No {
        return Err(format!("{} belum bisa dipakai di Jarwo", m.name));
    }
    Ok(())
}

/// Installs a plugin, or brings it to its newest version. `source` is the
/// team's repo or folder it is in; a catalog's plugin needs none. `shown` is
/// what the owner was shown and allowed: a plugin that turns out to want more
/// is installed but waits for permission.
pub fn install(origin: Origin, id: &str, source: &str, shown: Option<&Shown>) -> Result<(), String> {
    if !safe_id(id) {
        return Err("id plugin tidak sah".into());
    }
    let _guard = store::lock();
    let mut saved = store::load();
    let (path, commit, source) = match origin {
        Origin::Orca | Origin::Community => {
            let entry = catalog::entry(origin, id)?;
            let temp = Temp::new()?;
            let commit = checkout(&entry, &temp.0)?;
            let dir = if entry.source.path.is_empty() { temp.0.clone() } else { temp.0.join(&entry.source.path) };
            usable(&Manifest::load(&dir)?)?;
            place(id, &dir)?;
            (entry.source.path.clone(), commit, entry.source.url.clone())
        }
        Origin::Git => {
            if !saved.sources.iter().any(|s| s == source) {
                return Err("Sumber ini belum ditambahkan".into());
            }
            let (path, manifest) = mine::locate(origin, source, id)?;
            usable(&manifest)?;
            let repo = source_dir(source);
            place(id, &repo.join(&path))?;
            (path, git(&repo, &["rev-parse", "HEAD"])?.trim().to_string(), source.to_string())
        }
        Origin::Folder => {
            if !saved.folders.iter().any(|s| s == source) {
                return Err("Folder ini belum ditambahkan".into());
            }
            let (path, manifest) = mine::locate(origin, source, id)?;
            usable(&manifest)?;
            (path, String::new(), source.to_string())
        }
    };
    let old = saved.installed.iter().find(|p| p.id == id);
    let (enabled, consent) = old.map(|p| (p.enabled, p.consent.clone())).unwrap_or((true, String::new()));
    saved.installed.retain(|p| p.id != id);
    let mut plugin = store::Installed { id: id.into(), origin, source, path, commit, enabled, consent };
    if let Some(shown) = shown {
        let m = Manifest::load(&plugin.dir())?;
        if shown.covers(&m) {
            plugin.consent = m.fingerprint();
        }
    }
    saved.installed.push(plugin);
    store::save(&saved)
}

pub fn remove(id: &str) -> Result<(), String> {
    let _guard = store::lock();
    let mut saved = store::load();
    let at = saved.installed.iter().position(|p| p.id == id).ok_or("Plugin ini tidak terpasang")?;
    let gone = saved.installed.remove(at);
    store::drop_choices(&mut saved, id);
    store::save(&saved)?;
    // A folder of the owner's own stays where it is.
    if gone.origin != Origin::Folder && safe_id(id) {
        let _ = std::fs::remove_dir_all(store::installed_dir().join(id));
    }
    if safe_id(id) {
        let _ = std::fs::remove_dir_all(store::data_dir(id));
    }
    Ok(())
}

/// Where Jarwo keeps its copy of a team's repo.
pub fn source_dir(url: &str) -> PathBuf {
    let hash = url.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x100000001b3));
    let name: String = worktrees::slug(url.rsplit('/').next().unwrap_or("repo").trim_end_matches(".git")).chars().take(40).collect();
    store::sources_dir().join(format!("{name}-{hash:016x}"))
}

/// Brings a team's repo to what it holds now (cloned the first time).
pub fn pull(url: &str) -> Result<(), String> {
    let dir = source_dir(url);
    if dir.join(".git").is_dir() {
        git(&dir, &["fetch", "-q", "--depth", "1", "origin", "HEAD"])?;
        git(&dir, &["reset", "-q", "--hard", "FETCH_HEAD"])?;
        return Ok(());
    }
    let parent = store::sources_dir();
    std::fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_dir_all(&dir);
    git(&parent, &["clone", "-q", "--depth", "1", "--", url, &dir.to_string_lossy()]).map(drop).inspect_err(|_| drop(std::fs::remove_dir_all(&dir)))
}
