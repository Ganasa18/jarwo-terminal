//! The blueprint's design on the canvas: which design the UI gate reviews,
//! the flows it must cover, and every design with the blueprints using it.

use super::*;

/// The diagrams of this blueprint in the Diagram view (domains/spec/model/flow.ts names
/// them "spec <blueprint> - <flow>"): the owner's hand-revised flows.
pub(super) fn flow_diagrams(root: &Path, name: &str) -> Vec<String> {
    let prefix = format!("spec {} - ", name.trim()).to_lowercase();
    project_docs::list(root, &project_docs::DIAGRAM).into_iter().map(|e| e.name).filter(|n| n.to_lowercase().starts_with(&prefix)).collect()
}

pub(super) fn design_name(p: &Pipeline) -> String {
    if p.ui.target.trim().is_empty() { p.name.clone() } else { p.ui.target.clone() }
}

/// Nobody is there to approve this design's layout: the workspace runs as a dark
/// factory, or a blueprint is having it designed (the owner judges it in the UI review).
pub fn design_alone(root: &Path, design: &str) -> bool {
    let design = design.trim();
    if design.is_empty() { return false; }
    orchestration(root).mode == "dark"
        || spec::list(root).iter().filter_map(|b| b["name"].as_str()).filter_map(|name| load(root, name).ok())
            .any(|p| p.ui.target.trim() == design && !matches!(p.ui.status.as_str(), "disetujui" | "dilewati"))
}

pub(super) fn require_design(root: &Path, p: &Pipeline, stage: &str) -> Result<(), String> {
    if stage != "ui" { return Ok(()); }
    let name = design_name(p);
    let has_screens = project_docs::load(root, &project_docs::DESIGN, &name).ok()
        .is_some_and(|doc| doc["screens"].as_array().is_some_and(|screens| !screens.is_empty()));
    if has_screens { Ok(()) } else { Err(format!("Desain {name} belum memiliki layar di Kanvas.")) }
}

pub fn link_design(root: &Path, name: &str, target: &str) -> Result<Value, String> {
    if !project_docs::valid_name(target) { return Err("Pilih nama desain yang sah.".into()); }
    edit(root, name, |p| {
        gate(root, p, "ui")?;
        if p.ui.status == "berjalan" { return Err("Selesaikan putaran voting sebelum mengganti desain.".into()); }
        if design_name(p) != target.trim() {
            if p.orch.running || p.cards.iter().any(|c| c.status != "backlog") { return Err("Eksekusi sudah dimulai. Selesaikan pekerjaan sebelum mengganti desain.".into()); }
            p.ui.target = target.trim().into();
            require_design(root, p, "ui")?;
            p.ui.status = "revisi".into();
        }
        require_design(root, p, "ui")
    })?;
    open(root, name)
}

/// The flows of USER_FLOW.md (`## Alur n · Nama` with a table of steps): what
/// Review UI lists as the screens a design needs.
pub(super) fn user_flows(text: &str) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    // Rows count for the flow above them, until another `## ` section starts.
    let mut counting = false;
    for line in text.lines() {
        let line = line.trim();
        if let Some(head) = line.strip_prefix("## ") {
            counting = false;
            let Some(rest) = head.trim().strip_prefix("Alur") else { continue };
            counting = true;
            let rest = rest.trim();
            let (code, title) = rest.split_once(['·', ':', '-', '.']).map_or(("", rest), |(a, b)| (a.trim(), b.trim()));
            let title = if title.is_empty() { rest } else { title };
            out.push(json!({ "code": format!("A{}", if code.is_empty() { (out.len() + 1).to_string() } else { code.to_string() }), "name": title, "steps": 0 }));
        } else if line.starts_with('#') {
            continue;
        } else if counting && line.starts_with('|') && !line.trim_matches(|c| matches!(c, '|' | '-' | ':' | ' ')).is_empty() {
            if let Some(last) = out.last_mut() {
                last["steps"] = json!(last["steps"].as_u64().unwrap_or(0) + 1);
            }
        }
    }
    // The first row of each table is its header.
    for f in &mut out {
        let steps = f["steps"].as_u64().unwrap_or(0);
        f["steps"] = json!(steps.saturating_sub(1));
    }
    out
}

/// The designs in the workspace, each with the blueprints whose Review UI uses it.
pub fn designs(root: &Path) -> Vec<Value> {
    let users: Vec<(String, String)> = spec::list(root)
        .iter()
        .filter_map(|b| b["name"].as_str())
        .filter_map(|name| load(root, name).ok())
        .map(|p| (design_name(&p), p.name))
        .collect();
    project_docs::list(root, &project_docs::DESIGN)
        .iter()
        .map(|entry| {
            let mut v = project_docs::design_summary(root, entry);
            v["used_by"] = json!(users.iter().filter(|(d, _)| d.trim().eq_ignore_ascii_case(entry.name.trim())).map(|(_, b)| b).collect::<Vec<_>>());
            v
        })
        .collect()
}

/// A design renamed: blueprints reviewing it follow the new name.
pub fn rename_design(root: &Path, from: &str, to: &str) -> Result<(), String> {
    project_docs::rename(root, &project_docs::DESIGN, from, to)?;
    for b in spec::list(root) {
        let Some(name) = b["name"].as_str() else { continue };
        let Ok(p) = load(root, name) else { continue };
        if design_name(&p).trim().eq_ignore_ascii_case(from.trim()) {
            edit(root, name, |p| {
                p.ui.target = to.trim().into();
                Ok(())
            })?;
        }
    }
    Ok(())
}
