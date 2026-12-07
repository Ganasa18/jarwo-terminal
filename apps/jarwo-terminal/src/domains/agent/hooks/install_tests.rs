use super::*;

const EXE: &str = r"C:\Users\owner\AppData\Local\JarwoTerminal\jarwo-terminal-hook.exe";
const SPACED: &str = r"C:\Users\Some Owner\AppData\Local\JarwoTerminal\jarwo-terminal-hook.exe";

fn home() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("jarwo-terminal-hooks-{}-{}", std::process::id(), rand::random::<u32>()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn commands_are_quoted_for_the_shell_that_runs_them() {
    assert_eq!(Agent::Claude.command(EXE), "\"C:/Users/owner/AppData/Local/JarwoTerminal/jarwo-terminal-hook.exe\"");
    assert_eq!(Agent::Codex.command(EXE), format!("{EXE} --agent codex"));
    assert_eq!(Agent::Codex.command(SPACED), format!("\"{SPACED}\" --agent codex"));
}

#[test]
fn foreign_hooks_stay_and_installing_twice_leaves_one_entry_per_event() {
    let mine = json!({ "model": "opus", "hooks": { "PostToolUse": [{ "matcher": "Edit", "hooks": [{ "type": "command", "command": "my-linter" }] }] } });
    let once = installed(&mine, Agent::Claude, EXE).unwrap();
    let twice = installed(&once, Agent::Claude, EXE).unwrap();
    assert_eq!(once, twice);
    assert_eq!(twice["model"], "opus");
    let post = twice["hooks"]["PostToolUse"].as_array().unwrap();
    assert_eq!(post.len(), 2);
    assert_eq!(post[0]["hooks"][0]["command"], "my-linter");
    assert!(post[1]["hooks"][0]["command"].as_str().unwrap().ends_with("jarwo-terminal-hook.exe\" PostToolUse"));
    assert_eq!(twice["hooks"]["PermissionRequest"][0]["hooks"][0]["timeout"], 120);
    assert!(has_ours(&twice, Agent::Claude));
    assert!(!has_ours(&twice, Agent::Codex));

    let back = removed(&twice, Agent::Claude).unwrap();
    assert_eq!(back, mine);
}

#[test]
fn codex_and_claude_entries_are_told_apart() {
    let both = installed(&installed(&json!({}), Agent::Claude, EXE).unwrap(), Agent::Codex, EXE).unwrap();
    let only_claude = removed(&both, Agent::Codex).unwrap();
    assert!(has_ours(&only_claude, Agent::Claude) && !has_ours(&only_claude, Agent::Codex));
    assert_eq!(removed(&only_claude, Agent::Claude).unwrap(), json!({}));
    let codex = installed(&json!({}), Agent::Codex, EXE).unwrap();
    assert_eq!(codex["hooks"]["PermissionRequest"][0]["hooks"][0]["statusMessage"], "Menunggu jawabanmu di notch Jarwo");
    assert!(codex["hooks"].get("Notification").is_none());
}

#[test]
fn unexpected_types_are_refused_not_replaced() {
    assert!(installed(&json!({ "hooks": [] }), Agent::Claude, EXE).is_err());
    assert!(installed(&json!({ "hooks": { "Stop": "x" } }), Agent::Codex, EXE).is_err());
    assert!(removed(&json!({ "hooks": 3 }), Agent::Claude).is_err());
    assert!(parse(Some(b"[1]"), "f").is_err());
    assert!(parse(Some(b"{nope"), "f").is_err());
    assert_eq!(parse(Some(b"\xEF\xBB\xBF{\"a\":1}"), "f").unwrap(), json!({ "a": 1 }));
    assert_eq!(parse(Some(b"  \n"), "f").unwrap(), json!({}));
}

#[test]
fn a_file_changed_after_the_preview_is_not_written() {
    let home = home();
    let path = Agent::Codex.file(&home);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, br#"{"hooks":{"Stop":[{"hooks":[{"command":"mine"}]}]}}"#).unwrap();
    let plan = preview(Agent::Codex, &home, EXE, true, 1_760_976_000).unwrap();
    assert!(plan.preview.added > 0);
    assert!(plan.backup.ends_with("hooks.json.bak-20251020-160000"));
    std::fs::write(&path, br#"{"hooks":{}}"#).unwrap();
    assert!(apply(Agent::Codex, &home, EXE, true, &plan.fingerprint, 1_760_976_000).is_err());
    assert_eq!(std::fs::read(&path).unwrap(), br#"{"hooks":{}}"#);
    std::fs::remove_dir_all(home).unwrap();
}

#[test]
fn applying_backs_up_first_and_uninstall_restores_the_rest() {
    let home = home();
    let path = Agent::Claude.file(&home);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let original = br#"{"theme":"dark"}"#;
    std::fs::write(&path, original).unwrap();
    let plan = preview(Agent::Claude, &home, EXE, true, 1_760_976_000).unwrap();
    let backup = apply(Agent::Claude, &home, EXE, true, &plan.fingerprint, 1_760_976_000).unwrap();
    assert_eq!(std::fs::read(&backup).unwrap(), original);
    assert!(status(Agent::Claude, &home).unwrap());

    // Same second: the first backup is never overwritten.
    let plan = preview(Agent::Claude, &home, EXE, false, 1_760_976_000).unwrap();
    let second = apply(Agent::Claude, &home, EXE, false, &plan.fingerprint, 1_760_976_000).unwrap();
    assert_ne!(second, backup);
    assert!(!status(Agent::Claude, &home).unwrap());
    let now: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    assert_eq!(now, json!({ "theme": "dark" }));
    std::fs::remove_dir_all(home).unwrap();
}

#[test]
fn a_missing_config_is_created_and_shows_as_all_additions() {
    let home = home();
    let plan = preview(Agent::Codex, &home, EXE, true, 0).unwrap();
    assert!(plan.preview.created && plan.preview.removed == 0 && plan.backup.is_empty());
    assert_eq!(plan.fingerprint, "none");
    apply(Agent::Codex, &home, EXE, true, &plan.fingerprint, 0).unwrap();
    assert!(status(Agent::Codex, &home).unwrap());
    std::fs::remove_dir_all(home).unwrap();
}

#[test]
fn stamps_are_utc_calendar_dates() {
    assert_eq!(stamp(0), "19700101-000000");
    assert_eq!(stamp(951_782_400), "20000229-000000");
    assert_eq!(stamp(1_760_976_000 + 3_723), "20251020-170203");
}
