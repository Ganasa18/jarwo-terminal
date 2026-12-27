//! Setelan › Skill: the agents' skills, switched on or off per agent.
//!
//! A skill is a folder holding SKILL.md. Each CLI reads its own folder, and
//! some read shared ones too: Codex, OpenCode and Pi read ~/.agents/skills,
//! OpenCode also reads Claude Code's. On for an agent = a copy in its own
//! folder. Off = that copy removed; Jarwo keeps one in its library first, so
//! it can come back. A skill in a shared folder switched off for one agent is
//! moved to the library and copied into the own folder of each agent that
//! keeps it, so every agent can be set alone.
//!
//! Skills from GitHub (or another folder) come as packs: the folder above a
//! `skills/` folder (stitch-skills: plugins/stitch-design/skills/…).

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::scan;
use crate::domains::workspace::worktrees;
use crate::infra::platform;

/// One CLI and the skill folders it reads.
#[derive(Clone)]
pub(super) struct Agent {
    pub id: &'static str,
    pub name: &'static str,
    /// Its own folder: where an "on" copy goes.
    pub own: PathBuf,
    /// Every folder it reads, its own first.
    pub reads: Vec<PathBuf>,
}

#[derive(Serialize)]
pub struct AgentInfo {
    pub id: &'static str,
    pub name: &'static str,
}

#[derive(Serialize)]
pub struct Skill {
    pub name: String,
    pub description: String,
    /// The source it came from ("" = it was on this PC).
    pub source: String,
    pub pack: String,
    /// The agents it is on for.
    pub on: Vec<&'static str>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Pack {
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub skills: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Source {
    pub id: String,
    /// What the owner gave: a GitHub link or a folder.
    pub url: String,
    pub packs: Vec<Pack>,
}

#[derive(Serialize)]
pub struct Status {
    pub agents: Vec<AgentInfo>,
    pub skills: Vec<Skill>,
    pub sources: Vec<Source>,
    /// What could not be done in this change; the rest went through.
    pub errors: Vec<String>,
}

/// A source looked at before installing: its packs, with each skill's description.
#[derive(Serialize)]
pub struct Found {
    pub id: String,
    pub url: String,
    pub packs: Vec<FoundPack>,
}

#[derive(Serialize)]
pub struct FoundPack {
    pub name: String,
    pub description: String,
    pub skills: Vec<FoundSkill>,
}

#[derive(Serialize)]
pub struct FoundSkill {
    pub name: String,
    pub description: String,
}

fn root() -> PathBuf {
    platform::state_dir().join("skills")
}

fn library() -> PathBuf {
    root().join("library")
}

fn clones() -> PathBuf {
    root().join("sources")
}

fn sources_file() -> PathBuf {
    root().join("sources.json")
}

/// The CLIs with skills, where they keep them. `home` and the environment
/// overrides each CLI honours.
pub(super) fn all_agents(home: &Path) -> Vec<Agent> {
    let shared = home.join(".agents").join("skills");
    let env_dir = |var: &str, fallback: PathBuf| std::env::var_os(var).map(PathBuf::from).unwrap_or(fallback);
    let codex = env_dir("CODEX_HOME", home.join(".codex")).join("skills");
    let config = env_dir("XDG_CONFIG_HOME", home.join(".config")).join("opencode");
    let pi = env_dir("PI_CODING_AGENT_DIR", home.join(".pi").join("agent")).join("skills");
    let claude = home.join(".claude").join("skills");
    vec![
        Agent { id: "claude", name: "Claude Code", own: claude.clone(), reads: vec![claude.clone()] },
        Agent { id: "codex", name: "Codex", own: codex.clone(), reads: vec![codex, shared.clone()] },
        Agent { id: "opencode", name: "OpenCode", own: config.join("skills"), reads: vec![config.join("skills"), config.join("skill"), claude, shared.clone()] },
        Agent { id: "pi", name: "Pi", own: pi.clone(), reads: vec![pi, shared] },
    ]
}

/// The CLIs with skills that are on this PC.
fn agents() -> Vec<Agent> {
    let Some(home) = platform::home() else { return Vec::new() };
    all_agents(&home).into_iter().filter(|a| scan::cached(a.id).is_some_and(|p| p.found)).collect()
}

/// The CLIs with skills that are on this PC, for other settings per agent.
pub fn installed() -> Vec<AgentInfo> {
    agents().iter().map(|a| AgentInfo { id: a.id, name: a.name }).collect()
}

/// Every CLI with skills Jarwo knows, on this PC or not.
pub fn known() -> Vec<&'static str> {
    all_agents(Path::new("")).iter().map(|a| a.id).collect()
}

/// A skill folder's name the owner can see; never a path.
fn valid(name: &str) -> bool {
    !name.is_empty() && name.len() <= 100 && !name.starts_with('.') && name.chars().all(|c| c.is_alphanumeric() || "-_.:@ ".contains(c))
}

/// The skills directly in `dir`: (name, folder). Folders the CLI keeps for
/// itself (dot names, Claude's `synced`) are not skills.
pub(super) fn list_dir(dir: &Path) -> Vec<(String, PathBuf)> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<(String, PathBuf)> = entries
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let path = e.path();
            (valid(&name) && name != "synced" && path.join("SKILL.md").is_file()).then_some((name, path))
        })
        .collect();
    out.sort();
    out
}

/// SKILL.md's `description:` (front matter), on one line.
pub(super) fn description(skill: &Path) -> String {
    let Ok(text) = std::fs::read_to_string(skill.join("SKILL.md")) else { return String::new() };
    let mut lines = text.lines();
    if lines.next().map(str::trim) != Some("---") {
        return String::new();
    }
    let mut out = String::new();
    let mut folded = false;
    for line in lines {
        if line.trim() == "---" {
            break;
        }
        if folded {
            if line.starts_with(' ') || line.starts_with('\t') {
                out.push(' ');
                out.push_str(line.trim());
                continue;
            }
            break;
        }
        if let Some(value) = line.strip_prefix("description:") {
            let value = value.trim();
            if matches!(value, ">" | "|" | ">-" | "|-" | "") {
                folded = true;
                continue;
            }
            out = value.trim_matches(|c| c == '"' || c == '\'').to_string();
            break;
        }
    }
    let out = out.trim();
    if out.chars().count() > 240 { format!("{}…", out.chars().take(240).collect::<String>()) } else { out.to_string() }
}

fn read_sources() -> Vec<Source> {
    std::fs::read(sources_file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn write_sources(sources: &[Source]) -> Result<(), String> {
    std::fs::create_dir_all(root()).map_err(|e| e.to_string())?;
    let text = serde_json::to_vec_pretty(sources).map_err(|e| e.to_string())?;
    std::fs::write(sources_file(), text).map_err(|e| e.to_string())
}

pub fn status() -> Status {
    status_with(Vec::new())
}

fn status_with(errors: Vec<String>) -> Status {
    let agents = agents();
    let sources = read_sources();
    let mut on: BTreeMap<String, BTreeSet<&'static str>> = BTreeMap::new();
    let mut seen: BTreeMap<String, PathBuf> = BTreeMap::new();
    for a in &agents {
        for dir in &a.reads {
            for (name, path) in list_dir(dir) {
                on.entry(name.clone()).or_default().insert(a.id);
                seen.entry(name).or_insert(path);
            }
        }
    }
    for (name, path) in list_dir(&library()) {
        on.entry(name.clone()).or_default();
        seen.entry(name).or_insert(path);
    }
    let mut from: BTreeMap<&str, (&str, &str)> = BTreeMap::new();
    for s in &sources {
        for p in &s.packs {
            for k in &p.skills {
                from.insert(k, (&s.id, &p.name));
            }
        }
    }
    let skills = on
        .into_iter()
        .map(|(name, agents_on)| {
            let (source, pack) = from.get(name.as_str()).copied().unwrap_or(("", ""));
            Skill {
                description: seen.get(&name).map(|p| description(p)).unwrap_or_default(),
                source: source.to_string(),
                pack: pack.to_string(),
                on: agents_on.into_iter().collect(),
                name,
            }
        })
        .collect();
    Status { agents: agents.iter().map(|a| AgentInfo { id: a.id, name: a.name }).collect(), skills, sources, errors }
}

/// Copies a folder's files (links followed; `.git` left out).
pub(super) fn copy_dir(from: &Path, to: &Path) -> Result<(), String> {
    std::fs::create_dir_all(to).map_err(|e| format!("{}: {e}", to.display()))?;
    for entry in std::fs::read_dir(from).map_err(|e| format!("{}: {e}", from.display()))?.flatten() {
        let name = entry.file_name();
        if name == ".git" {
            continue;
        }
        let (src, dst) = (entry.path(), to.join(&name));
        if src.is_dir() {
            copy_dir(&src, &dst)?;
        } else {
            std::fs::copy(&src, &dst).map_err(|e| format!("{}: {e}", src.display()))?;
        }
    }
    Ok(())
}

/// Removes a skill folder, or only the link when it is one (its target stays).
pub(super) fn remove_skill(path: &Path) -> Result<(), String> {
    let Ok(meta) = std::fs::symlink_metadata(path) else { return Ok(()) };
    let r = if meta.file_type().is_symlink() {
        std::fs::remove_dir(path).or_else(|_| std::fs::remove_file(path))
    } else {
        std::fs::remove_dir_all(path)
    };
    r.map_err(|e| format!("{}: {e}", path.display()))
}

/// Where a copy of the skill can be taken from: the library first.
fn any_copy(lib: &Path, name: &str, agents: &[Agent]) -> Option<PathBuf> {
    std::iter::once(lib.to_path_buf())
        .chain(agents.iter().flat_map(|a| a.reads.iter().cloned()))
        .map(|d| d.join(name))
        .find(|p| p.join("SKILL.md").is_file())
}

/// The library keeps a copy, so a skill switched off everywhere can come back.
fn keep(lib: &Path, name: &str, agents: &[Agent]) -> Result<(), String> {
    let dst = lib.join(name);
    if dst.join("SKILL.md").is_file() {
        return Ok(());
    }
    let src = any_copy(lib, name, agents).ok_or_else(|| format!("{name}: skill tidak ditemukan"))?;
    copy_dir(&src, &dst)
}

/// Switches skills on or off: for one agent, or (None) for every agent.
pub fn set(names: &[String], agent: Option<&str>, on: bool) -> Result<Status, String> {
    let all = agents();
    let targets: Vec<&Agent> = match agent {
        Some(id) => vec![all.iter().find(|a| a.id == id).ok_or("CLI ini tidak ditemukan di PC")?],
        None => all.iter().collect(),
    };
    let mut errors = Vec::new();
    for name in names {
        if !valid(name) {
            errors.push(format!("{name}: nama skill tidak sah"));
            continue;
        }
        if let Err(e) = if on { switch_on(&library(), name, &all, &targets) } else { switch_off(&library(), name, &all, &targets) } {
            errors.push(e);
        }
    }
    Ok(status_with(errors))
}

fn sees(a: &Agent, name: &str) -> bool {
    a.reads.iter().any(|d| d.join(name).join("SKILL.md").is_file())
}

pub(super) fn switch_on(lib: &Path, name: &str, all: &[Agent], targets: &[&Agent]) -> Result<(), String> {
    let src = any_copy(lib, name, all).ok_or_else(|| format!("{name}: skill tidak ditemukan"))?;
    for a in targets.iter().filter(|a| !sees(a, name)) {
        copy_dir(&src, &a.own.join(name))?;
    }
    Ok(())
}

pub(super) fn switch_off(lib: &Path, name: &str, all: &[Agent], targets: &[&Agent]) -> Result<(), String> {
    let off: BTreeSet<&str> = targets.iter().map(|a| a.id).collect();
    // Another agent's own folder read here (OpenCode reads Claude Code's): only
    // switching it off there as well takes it away.
    for a in targets {
        for d in a.reads.iter().skip(1) {
            if let Some(owner) = all.iter().find(|b| b.own == *d && b.id != a.id) {
                if d.join(name).join("SKILL.md").is_file() && !off.contains(owner.id) {
                    return Err(format!("{name}: {} juga membaca skill dari folder {}. Matikan di {} juga, atau di semua agen.", a.name, owner.name, owner.name));
                }
            }
        }
    }
    keep(lib, name, all)?;
    for a in targets {
        remove_skill(&a.own.join(name))?;
    }
    // Shared folders: the agents keeping it get their own copy first.
    let owned: BTreeSet<&PathBuf> = all.iter().map(|a| &a.own).collect();
    let shared: BTreeSet<PathBuf> = targets.iter().flat_map(|a| a.reads.iter()).filter(|d| !owned.contains(d)).filter(|d| d.join(name).exists()).cloned().collect();
    for d in shared {
        for b in all.iter().filter(|b| !off.contains(b.id) && b.reads.contains(&d)) {
            if !b.own.join(name).join("SKILL.md").is_file() {
                copy_dir(&d.join(name), &b.own.join(name))?;
            }
        }
        remove_skill(&d.join(name))?;
    }
    Ok(())
}

/// A folder-safe id for a source: "google-labs-code/stitch-skills" for a GitHub link.
fn source_id(input: &str) -> String {
    let t = input.trim().trim_end_matches('/').trim_end_matches(".git");
    let t = t.strip_prefix("https://github.com/").or_else(|| t.strip_prefix("http://github.com/")).or_else(|| t.strip_prefix("github.com/")).unwrap_or(t);
    let id = worktrees::slug(&t.replace(['/', '\\', ':'], "-"));
    id.chars().rev().take(60).collect::<Vec<_>>().into_iter().rev().collect()
}

fn is_remote(input: &str) -> bool {
    let t = input.trim();
    t.starts_with("https://") || t.starts_with("http://") || t.starts_with("github.com/") || (t.matches('/').count() == 1 && !t.contains('\\') && !t.contains(':') && !Path::new(t).exists())
}

fn clone_url(input: &str) -> String {
    let t = input.trim();
    if t.starts_with("https://") || t.starts_with("http://") {
        t.to_string()
    } else {
        format!("https://github.com/{}", t.trim_start_matches("github.com/"))
    }
}

/// Git for a repo that is not the owner's: no links, hooks or LFS, https only.
fn git(cwd: &Path, args: &[&str]) -> Result<String, String> {
    let safe = ["-c", "core.symlinks=false", "-c", "core.hooksPath=/dev/null", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "filter.lfs.required=false", "-c", "filter.lfs.smudge=", "-c", "filter.lfs.process="];
    let args: Vec<&str> = safe.iter().chain(args).copied().collect();
    worktrees::git(cwd, &args, 120)
}

/// The folder a source's skills are read from: a fresh clone, or the folder given.
fn fetch(input: &str) -> Result<(String, PathBuf), String> {
    if !is_remote(input) {
        let dir = PathBuf::from(input.trim());
        if !dir.is_dir() {
            return Err("Folder itu tidak ada.".into());
        }
        return Ok((source_id(input), dir));
    }
    let id = source_id(input);
    let dir = clones().join(&id);
    std::fs::create_dir_all(clones()).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_dir_all(&dir);
    let url = clone_url(input);
    git(&clones(), &["clone", "-q", "--depth", "1", "--", &url, &dir.to_string_lossy()]).inspect_err(|_| drop(std::fs::remove_dir_all(&dir)))?;
    Ok((id, dir))
}

/// The skills under `root` grouped by pack: the folder above a `skills/`
/// folder, or the folder the skill sits in.
pub(super) fn packs(root: &Path, fallback: &str) -> Vec<(String, PathBuf, Vec<(String, PathBuf)>)> {
    let mut found: Vec<PathBuf> = Vec::new();
    walk(root, 0, &mut found);
    let mut out: BTreeMap<String, (PathBuf, Vec<(String, PathBuf)>)> = BTreeMap::new();
    for skill in found {
        let Some(parent) = skill.parent() else { continue };
        let pack_dir = if parent.file_name().is_some_and(|n| n == "skills") { parent.parent().unwrap_or(parent) } else { parent };
        let pack = if pack_dir == root { fallback.to_string() } else { pack_dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| fallback.to_string()) };
        let name = skill.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if valid(&name) {
            out.entry(pack).or_insert_with(|| (pack_dir.to_path_buf(), Vec::new())).1.push((name, skill));
        }
    }
    out.into_iter().map(|(name, (dir, mut skills))| {
        skills.sort();
        (name, dir, skills)
    }).collect()
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > 6 || out.len() > 500 {
        return;
    }
    if depth > 0 && dir.join("SKILL.md").is_file() {
        out.push(dir.to_path_buf());
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name == "node_modules" || e.file_type().is_ok_and(|t| t.is_symlink()) {
            continue;
        }
        if e.path().is_dir() {
            walk(&e.path(), depth + 1, out);
        }
    }
}

fn pack_description(dir: &Path) -> String {
    std::fs::read(dir.join("plugin.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|v| v["description"].as_str().map(str::to_string))
        .unwrap_or_default()
}

fn repo_name(id: &str) -> String {
    id.rsplit('-').next().map(str::to_string).filter(|s| !s.is_empty()).unwrap_or_else(|| id.to_string())
}

/// Looks at a GitHub link or a folder: the packs and skills it holds.
pub fn check(input: &str) -> Result<Found, String> {
    if input.trim().is_empty() {
        return Err("Isi link GitHub atau folder.".into());
    }
    let (id, dir) = fetch(input)?;
    let fallback = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| repo_name(&id));
    let packs: Vec<FoundPack> = packs(&dir, &fallback)
        .into_iter()
        .map(|(name, pack_dir, skills)| FoundPack {
            description: pack_description(&pack_dir),
            skills: skills.iter().map(|(n, p)| FoundSkill { name: n.clone(), description: description(p) }).collect(),
            name,
        })
        .collect();
    if packs.is_empty() {
        return Err("Tidak ada skill (folder dengan SKILL.md) di situ.".into());
    }
    Ok(Found { id, url: input.trim().to_string(), packs })
}

/// Installs the chosen packs of a source checked before: into the library and,
/// switched on, into every agent's own folder.
pub fn install(input: &str, chosen: &[String]) -> Result<Status, String> {
    let (id, dir) = if is_remote(input) {
        let id = source_id(input);
        let dir = clones().join(&id);
        if !dir.is_dir() {
            return Err("Periksa link itu dulu.".into());
        }
        (id, dir)
    } else {
        fetch(input)?
    };
    let fallback = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| repo_name(&id));
    let mut sources = read_sources();
    let others: BTreeSet<String> = sources.iter().filter(|s| s.id != id).flat_map(|s| s.packs.iter().flat_map(|p| p.skills.clone())).collect();
    let all = agents();
    let mut errors = Vec::new();
    let mut packs_kept: Vec<Pack> = sources.iter().find(|s| s.id == id).map(|s| s.packs.clone()).unwrap_or_default();
    let ours: BTreeSet<String> = packs_kept.iter().flat_map(|p| p.skills.clone()).collect();
    for (name, pack_dir, skills) in packs(&dir, &fallback).into_iter().filter(|(n, _, _)| chosen.contains(n)) {
        let mut installed = Vec::new();
        for (skill, path) in skills {
            let taken = others.contains(&skill) || (!ours.contains(&skill) && any_copy(&library(), &skill, &all).is_some());
            if taken {
                errors.push(format!("{skill}: sudah ada skill bernama sama, dilewati"));
                continue;
            }
            let step = (|| {
                remove_skill(&library().join(&skill))?;
                copy_dir(&path, &library().join(&skill))?;
                for a in &all {
                    remove_skill(&a.own.join(&skill))?;
                    copy_dir(&path, &a.own.join(&skill))?;
                }
                Ok::<(), String>(())
            })();
            match step {
                Ok(()) => installed.push(skill),
                Err(e) => errors.push(e),
            }
        }
        packs_kept.retain(|p| p.name != name);
        if !installed.is_empty() {
            packs_kept.push(Pack { description: pack_description(&pack_dir), name, skills: installed });
        }
    }
    packs_kept.sort_by(|a, b| a.name.cmp(&b.name));
    sources.retain(|s| s.id != id);
    if !packs_kept.is_empty() {
        sources.push(Source { id, url: input.trim().to_string(), packs: packs_kept });
    }
    write_sources(&sources)?;
    Ok(status_with(errors))
}

/// Takes a source's skills off every agent and out of the library.
pub fn remove_source(id: &str) -> Result<Status, String> {
    let mut sources = read_sources();
    let source = sources.iter().find(|s| s.id == id).cloned().ok_or("Sumber itu tidak ada.")?;
    let all = agents();
    let mut errors = Vec::new();
    for skill in source.packs.iter().flat_map(|p| p.skills.iter()) {
        for path in all.iter().map(|a| a.own.join(skill)).chain(std::iter::once(library().join(skill))) {
            if let Err(e) = remove_skill(&path) {
                errors.push(e);
            }
        }
    }
    let _ = std::fs::remove_dir_all(clones().join(id));
    sources.retain(|s| s.id != id);
    write_sources(&sources)?;
    Ok(status_with(errors))
}

#[cfg(test)]
#[path = "skills_tests.rs"]
mod tests;
