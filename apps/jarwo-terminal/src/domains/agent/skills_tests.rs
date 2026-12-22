use std::path::{Path, PathBuf};

use super::*;

struct Tmp(PathBuf);
impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
fn tmp(tag: &str) -> Tmp {
    let dir = std::env::temp_dir().join(format!("jarwo-skills-{tag}-{}-{:?}", std::process::id(), std::thread::current().id()).replace(['(', ')'], ""));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    Tmp(dir)
}
fn skill(dir: &Path, name: &str, desc: &str) {
    std::fs::create_dir_all(dir.join(name)).unwrap();
    std::fs::write(dir.join(name).join("SKILL.md"), format!("---\nname: {name}\ndescription: {desc}\n---\nBody\n")).unwrap();
}
fn has(dir: &Path, name: &str) -> bool {
    dir.join(name).join("SKILL.md").is_file()
}

#[test]
fn description_reads_plain_quoted_and_folded_front_matter() {
    let t = tmp("desc");
    skill(&t.0, "a", "\"Rules for UI\"");
    assert_eq!(description(&t.0.join("a")), "Rules for UI");
    std::fs::create_dir_all(t.0.join("b")).unwrap();
    std::fs::write(t.0.join("b/SKILL.md"), "---\nname: b\ndescription: >\n  First line\n  second line\nlicense: MIT\n---\n").unwrap();
    assert_eq!(description(&t.0.join("b")), "First line second line");
    std::fs::create_dir_all(t.0.join("c")).unwrap();
    std::fs::write(t.0.join("c/SKILL.md"), "No front matter").unwrap();
    assert_eq!(description(&t.0.join("c")), "");
}

#[test]
fn a_cli_own_folders_are_not_skills() {
    let t = tmp("list");
    skill(&t.0, "ui-craft", "x");
    skill(&t.0, ".system", "x");
    skill(&t.0, "synced", "x");
    std::fs::create_dir_all(t.0.join("empty")).unwrap();
    let names: Vec<String> = list_dir(&t.0).into_iter().map(|(n, _)| n).collect();
    assert_eq!(names, vec!["ui-craft"]);
}

#[test]
fn packs_are_the_folder_above_skills() {
    let t = tmp("packs");
    let repo = t.0.join("stitch-skills");
    skill(&repo.join("plugins/stitch-design/skills"), "generate-design", "x");
    skill(&repo.join("plugins/stitch-design/skills"), "code-to-design", "x");
    skill(&repo.join("plugins/stitch-build/skills"), "react-components", "x");
    skill(&repo.join(".agents"), "hidden", "x");
    let got: Vec<(String, Vec<String>)> = packs(&repo, "stitch-skills").into_iter().map(|(n, _, s)| (n, s.into_iter().map(|(k, _)| k).collect())).collect();
    assert_eq!(got, vec![
        ("stitch-build".to_string(), vec!["react-components".to_string()]),
        ("stitch-design".to_string(), vec!["code-to-design".to_string(), "generate-design".to_string()]),
    ]);
    let flat = t.0.join("flat");
    skill(&flat.join("skills"), "one", "x");
    assert_eq!(packs(&flat, "flat")[0].0, "flat");
}

#[test]
fn github_links_become_folder_safe_ids() {
    assert_eq!(source_id("https://github.com/google-labs-code/stitch-skills"), "google-labs-code-stitch-skills");
    assert_eq!(source_id("google-labs-code/stitch-skills.git/"), "google-labs-code-stitch-skills");
    assert!(is_remote("https://github.com/a/b") && is_remote("a/b"));
    assert!(!is_remote("D:\\skills") && !is_remote("C:/x/y"));
    assert_eq!(clone_url("a/b"), "https://github.com/a/b");
}

fn setup(t: &Tmp) -> (PathBuf, Vec<Agent>) {
    let home = t.0.join("home");
    (t.0.join("lib"), all_agents(&home))
}

#[test]
fn one_agent_off_keeps_the_others_and_the_library() {
    let t = tmp("off-one");
    let (lib, all) = setup(&t);
    let claude = &all[0];
    let codex = &all[1];
    skill(&claude.own, "ui-craft", "x");
    skill(&codex.own, "ui-craft", "x");
    switch_off(&lib, "ui-craft", &all, &[codex]).unwrap();
    assert!(has(&claude.own, "ui-craft") && !has(&codex.own, "ui-craft") && has(&lib, "ui-craft"));
    switch_on(&lib, "ui-craft", &all, &[codex]).unwrap();
    assert!(has(&codex.own, "ui-craft"));
}

#[test]
fn a_shared_skill_off_for_one_agent_is_copied_to_the_rest() {
    let t = tmp("shared");
    let (lib, all) = setup(&t);
    let shared = all[1].reads[1].clone();
    skill(&shared, "stitch-design", "x");
    let pi = &all[3];
    switch_off(&lib, "stitch-design", &all, &[pi]).unwrap();
    assert!(!has(&shared, "stitch-design"), "the shared copy is moved out");
    assert!(!has(&pi.own, "stitch-design"));
    assert!(has(&all[1].own, "stitch-design") && has(&all[2].own, "stitch-design"), "Codex and OpenCode keep it");
    assert!(!has(&all[0].own, "stitch-design"), "Claude Code never read it");
    assert!(has(&lib, "stitch-design"));
}

#[test]
fn opencode_alone_cannot_drop_a_claude_skill() {
    let t = tmp("oc-claude");
    let (lib, all) = setup(&t);
    skill(&all[0].own, "ui-craft", "x");
    let err = switch_off(&lib, "ui-craft", &all, &[&all[2]]).unwrap_err();
    assert!(err.contains("Claude Code"), "{err}");
    assert!(has(&all[0].own, "ui-craft"), "nothing changed");
    let every: Vec<&Agent> = all.iter().collect();
    switch_off(&lib, "ui-craft", &all, &every).unwrap();
    assert!(!has(&all[0].own, "ui-craft") && has(&lib, "ui-craft"));
}

#[cfg(windows)]
#[test]
fn a_linked_skill_off_removes_only_the_link() {
    let t = tmp("link");
    let (lib, all) = setup(&t);
    let target = t.0.join("elsewhere");
    skill(&target, "typesafe-ai", "x");
    std::fs::create_dir_all(&all[0].own).unwrap();
    let link = all[0].own.join("typesafe-ai");
    let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(target.join("typesafe-ai")).output();
    if !made.is_ok_and(|o| o.status.success()) {
        return;
    }
    switch_off(&lib, "typesafe-ai", &all, &[&all[0]]).unwrap();
    assert!(!link.exists() && has(&target, "typesafe-ai") && has(&lib, "typesafe-ai"));
}
