use super::*;

#[test]
fn claude_lines_become_turns_with_the_plan_and_edited_files() {
    let jsonl = [
        r#"{"type":"user","message":{"role":"user","content":"lanjutkan backup dlmodule"}}"#,
        r#"{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Saya cek dulu."},{"type":"tool_use","name":"Edit","input":{"file_path":"D:\\p\\backup.rs","old_string":"a","new_string":"b"}}]}}"#,
        r#"{"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"ok"}]}}"#,
        r#"{"type":"assistant","message":{"content":[{"type":"tool_use","name":"TodoWrite","input":{"todos":[{"content":"tulis manifest","status":"completed"},{"content":"uji di band","status":"pending"}]}}]}}"#,
        r#"{"type":"user","isMeta":true,"message":{"content":"<system-reminder>x"}}"#,
        "not json",
    ]
    .join("\n");
    let t = from_jsonl(&jsonl, "x.jsonl");
    assert_eq!(t.first_ask(), Some("lanjutkan backup dlmodule"));
    assert_eq!(t.files, ["D:\\p\\backup.rs"]);
    assert_eq!(t.todos, [(true, "tulis manifest".to_string()), (false, "uji di band".to_string())]);
    assert!(t.turns.contains(&Turn::Result("ok".into())));
    assert_eq!(t.last_words(1), [("agen", "Saya cek dulu.")]);
}

#[test]
fn codex_rollout_items_and_patches_are_read() {
    let jsonl = [
        r#"{"type":"session_meta","payload":{"cwd":"D:\\p"}}"#,
        r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"<environment_context>x</environment_context>"}]}}"#,
        r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"pecah coding_batch_io"}]}}"#,
        r#"{"type":"response_item","payload":{"type":"custom_tool_call","name":"apply_patch","input":"*** Begin Patch\n*** Update File: src/a.rs\n@@\n*** Add File: src/b.rs\n"}}"#,
        r#"{"type":"response_item","payload":{"type":"function_call_output","output":"done"}}"#,
        r#"{"type":"response_item","payload":{"type":"function_call","name":"update_plan","arguments":"{\"plan\":[{\"step\":\"pisah modul\",\"status\":\"completed\"}]}"}}"#,
        r#"{"type":"event_msg","payload":{"type":"agent_message","message":"dup"}}"#,
        r#"{"type":"response_item","payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"<tools>
Added deferred tool namespaces"}]}}"#,
    ]
    .join("\n");
    let t = from_jsonl(&jsonl, "rollout.jsonl");
    assert_eq!(t.first_ask(), Some("pecah coding_batch_io"));
    assert_eq!(t.files, ["src/a.rs", "src/b.rs"]);
    assert_eq!(t.todos, [(true, "pisah modul".to_string())]);
    assert!(t.turns.contains(&Turn::Result("done".into())));
    assert!(!t.turns.iter().any(|x| matches!(x, Turn::Agent(s) if s == "dup" || s.contains("<tools>"))));
}

#[test]
fn pi_messages_are_read() {
    let jsonl = [
        r#"{"type":"message","message":{"role":"user","content":[{"type":"text","text":"routing tool Jev"}]}}"#,
        r#"{"type":"message","message":{"role":"assistant","content":[{"type":"toolCall","name":"write","arguments":{"path":"jev.rs"}}]}}"#,
        r#"{"type":"message","message":{"role":"toolResult","content":[{"type":"text","text":"written"}]}}"#,
    ]
    .join("\n");
    let t = from_jsonl(&jsonl, "pi.jsonl");
    assert_eq!(t.first_ask(), Some("routing tool Jev"));
    assert_eq!(t.files, ["jev.rs"]);
    assert!(t.turns.contains(&Turn::Result("written".into())));
}

#[test]
fn a_screen_recording_loses_its_escapes_and_redraws() {
    let raw = b"\x1b[1mhello\x1b[0m\r\nprogress 10%\rprogress 100%\r\n\x1b]0;title\x07done";
    let t = from_screen(raw);
    assert_eq!(t.turns, [Turn::Screen("hello\nprogress 100%\ndone".into())]);
}

#[test]
fn the_session_file_is_the_newest_one_about_the_folder() {
    let dir = std::env::temp_dir().join(format!("jt-find-{}", std::process::id()));
    let sub = dir.join("D--p");
    std::fs::create_dir_all(&sub).unwrap();
    std::fs::write(sub.join("a.jsonl"), r#"{"cwd":"D:\\other"}"#).unwrap();
    std::fs::write(sub.join("b.jsonl"), r#"{"cwd":"D:\\p"}"#).unwrap();
    let found = find_jsonl(&dir, "D:\\p", 0).unwrap();
    assert!(found.ends_with("b.jsonl"));
    assert!(find_jsonl(&dir, "D:\\nowhere", 0).is_none());
    assert!(find_jsonl(&dir, "D:\\oth", 0).is_none());
    std::fs::write(sub.join("b.jsonl"), r#"{"cwd":"D:\\other","text":"D:\\p"}"#).unwrap();
    assert!(find_jsonl(&dir, "D:\\p", 0).is_none());
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn scoped_log_requires_matching_thread_and_rejects_ambiguous_files() {
    let dir = std::env::temp_dir().join(format!("jt-log-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let a = dir.join("first.jsonl");
    let b = dir.join("second.jsonl");
    std::fs::write(&a, r#"{"type":"session","cwd":"/app","id":"one"}"#).unwrap();
    std::fs::write(&b, r#"{"type":"user","cwd":"/app","sessionId":"two","message":{"content":"latest"}}"#).unwrap();
    assert!(session_log(&dir, "/app", 0, None, None).is_none());
    assert!(session_log(&dir, "/app", 0, Some("two"), Some(&a)).is_none());
    assert!(session_log(&dir, "/app-other", 0, Some("two"), Some(&b)).is_none());
    assert_eq!(session_log(&dir, "/app", 0, Some("two"), None), Some(b.clone()));
    assert_eq!(handoff_log(&b).unwrap().first_ask(), Some("latest"));
    std::fs::write(&a, r#"{"type":"session","cwd":"/app","id":"one","timestamp":"2026-01-01T00:00:00Z"}"#).unwrap();
    let later = crate::domains::usage::live::iso_to_ms("2026-01-01T04:00:00Z").unwrap();
    assert!(session_log(&dir, "/app", later, None, Some(&a)).is_none());
    assert_eq!(session_log(&dir, "/app", later, Some("one"), Some(&a)), Some(a.clone()));
    assert!(session_log(&dir.join("sub"), "/app", 0, None, Some(&b)).is_none());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn claude_delivered_human_queue_entries_become_owner_messages() {
    let jsonl = [
        r#"{"type":"queue-operation","operation":"enqueue","content":"cek lagi"}"#,
        r#"{"type":"queue-operation","operation":"remove","content":"cek lagi"}"#,
        r#"{"type":"attachment","attachment":{"type":"queued_command","prompt":"cek lagi","commandMode":"prompt","origin":{"kind":"human"},"humanTurn":true,"delivery_id":"first"}}"#,
        r#"{"type":"api-request-blob","message":{"role":"user","content":"cek lagi"}}"#,
        r#"{"type":"attachment","attachment":{"type":"queued_command","prompt":[{"type":"text","text":"cek lagi"}],"commandMode":"prompt","origin":{"kind":"human"},"humanTurn":true,"delivery_id":"second"}}"#,
        r#"{"type":"attachment","attachment":{"type":"queued_command","prompt":"background task","commandMode":"task-notification","origin":{"kind":"task-notification"},"delivery_id":"third"}}"#,
        r#"{"type":"queue-operation","operation":"enqueue","content":"masih antre"}"#,
    ].join("\n");
    let t = from_jsonl(&jsonl, "");
    assert_eq!(t.turns, [Turn::Owner("cek lagi".into()), Turn::Owner("cek lagi".into())]);
}

#[test]
fn claude_bookkeeping_lines_are_not_turns() {
    let jsonl = [
        r#"{"type":"user","message":{"role":"user","content":"halo"}}"#,
        r#"{"type":"api-request-blob","message":{"role":"user","content":[{"type":"text","text":"halo"}]}}"#,
        r#"{"type":"queue-operation","operation":"enqueue","content":"lagi"}"#,
        r#"{"type":"system","subtype":"stop_hook_summary","content":"hook"}"#,
        r#"{"type":"user","message":{"role":"user","content":[{"type":"text","text":"<ide_opened_file>x</ide_opened_file>"}]}}"#,
        r#"{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"siap"}]}}"#,
    ]
    .join("\n");
    let t = from_jsonl(&jsonl, "");
    assert_eq!(t.turns, [Turn::Owner("halo".into()), Turn::Agent("siap".into())]);
}

#[test]
fn repeated_codex_usage_events_do_not_inflate_transcript_totals() {
    let message = r#"{"type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"done"}]}}"#;
    let usage = r#"{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":800},"last_token_usage":{"total_tokens":400}}}}"#;
    let t = from_jsonl(&[message, usage, usage].join("\n"), "");
    assert_eq!(t.meta[0].1, 400);
}

#[test]
fn turns_carry_their_time_and_each_model_call_is_counted_once() {
    let jsonl = [
        // Claude: one message logged per content block, usage repeated on each.
        r#"{"timestamp":"2026-12-19T01:00:00Z","type":"user","message":{"role":"user","content":"cek"}}"#,
        r#"{"timestamp":"2026-12-19T01:00:05Z","type":"assistant","message":{"id":"m1","role":"assistant","content":[{"type":"text","text":"Saya cek."}],"usage":{"input_tokens":10,"cache_read_input_tokens":100,"output_tokens":5}}}"#,
        r#"{"timestamp":"2026-12-19T01:00:06Z","type":"assistant","message":{"id":"m1","role":"assistant","content":[{"type":"tool_use","name":"Bash","input":{"command":"ls"}}],"usage":{"input_tokens":10,"cache_read_input_tokens":100,"output_tokens":5}}}"#,
        // Codex: the call's tokens arrive afterwards as an event.
        r#"{"timestamp":"2026-12-19T01:01:00Z","type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Selesai."}]}}"#,
        r#"{"timestamp":"2026-12-19T01:01:01Z","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"total_tokens":400}}}}"#,
    ]
    .join("\n");
    let t = from_jsonl(&jsonl, "");
    assert_eq!(t.meta.len(), t.turns.len());
    let start = crate::domains::usage::live::iso_to_ms("2026-12-19T01:00:00Z").unwrap();
    assert_eq!(t.meta[0], (start, 0));
    assert_eq!(t.meta[1], (start + 5_000, 115));
    assert_eq!(t.meta[2], (start + 6_000, 0));
    assert_eq!(t.meta[3], (start + 60_000, 400));
}

#[test]
fn pasted_pictures_stay_with_their_message() {
    let jsonl = [
        r#"{"type":"user","message":{"role":"user","content":[{"type":"text","text":"[Image #1] belum ada\ntombol salin?"},{"type":"image","source":{"type":"base64","media_type":"image/png","data":"iVBORw0KGgo="}}]}}"#,
        r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_image","image_url":"data:image/jpeg;base64,/9j/4A=="}]}}"#,
        r#"{"type":"assistant","message":{"role":"assistant","content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"x"}}]}}"#,
    ]
    .join("\n");
    let t = from_jsonl(&jsonl, "");
    assert_eq!(t.turns, [Turn::Owner("belum ada\ntombol salin?".into()), Turn::Owner(String::new()), Turn::Agent("[gambar]".into())]);
    assert_eq!(t.pics, [(0, "data:image/png;base64,iVBORw0KGgo=".to_string()), (1, "data:image/jpeg;base64,/9j/4A==".to_string())]);
    assert_eq!(t.meta.len(), t.turns.len());
    assert_eq!(strip_image_marks("lihat [Image #12] dan [Image #x]"), "lihat  dan [Image #x]");
}

#[test]
fn codex_image_wrappers_stay_with_the_owners_message() {
    let line = r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[
        {"type":"input_text","text":"<image name=[Image #1] path=\"C:\\Temp\\shot.png\">"},
        {"type":"input_image","image_url":"data:image/png;base64,abc"},
        {"type":"input_text","text":"</image>"},
        {"type":"input_text","text":"cek screenshot"},
        {"type":"input_text","text":"dan posisi menu"}
    ]}}"#.replace('\n', "");
    let t = from_jsonl(&line, "test");
    assert_eq!(t.turns, vec![Turn::Owner("cek screenshot\ndan posisi menu".into())]);
    assert_eq!(t.pics, vec![(0, "data:image/png;base64,abc".into())]);

    let text = r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"</image>"}]}}"#;
    assert_eq!(from_jsonl(text, "test").turns, vec![Turn::Owner("</image>".into())]);
}

#[test]
fn codex_lookup_matches_the_launch_when_the_first_prompt_came_late() {
    let root = std::env::temp_dir().join(format!("jt-codex-late-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let path = root.join("rollout-late.jsonl");
    let record = serde_json::json!({
        "type":"session_meta", "timestamp":"2026-01-01T00:02:22.000Z",
        "payload":{"id":"late","source":"cli","cwd":"D:/project","timestamp":"2026-01-01T00:00:10.000Z"}
    });
    std::fs::write(&path, record.to_string()).unwrap();
    let ms = |s: &str| crate::domains::usage::live::iso_to_ms(s).unwrap();
    assert_eq!(codex_path(&root, "D:/project", ms("2026-01-01T00:00:00.000Z"), None, None), Some(path));
    // A terminal opened when the prompt was sent is another session.
    assert_eq!(codex_path(&root, "D:/project", ms("2026-01-01T00:02:20.000Z"), None, None), None);
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn codex_lookup_ignores_reviewers_and_unrelated_workspaces() {
    let root = std::env::temp_dir().join(format!("jt-codex-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let write = |id: &str, cwd: &str, source: Value, second: u8| {
        let path = root.join(format!("rollout-{id}.jsonl"));
        let record = serde_json::json!({
            "type":"session_meta", "timestamp":format!("2026-01-01T00:00:{second:02}.000Z"),
            "payload":{"id":id,"source":source,"cwd":cwd,"note":"D:/project"}
        });
        std::fs::write(&path, record.to_string()).unwrap();
        path
    };
    let start = crate::domains::usage::live::iso_to_ms("2026-01-01T00:00:00.000Z").unwrap();
    let guardian = write("review", "D:/project", serde_json::json!({"subagent":{"other":"guardian"}}), 0);
    write("other", "D:/project-extra", Value::from("vscode"), 0);
    assert_eq!(codex_path(&root, "D:/project", start, None, Some(&guardian)), None);
    assert_eq!(codex_path(&root, "D:/project", start, Some("other"), None), None);
    let primary = write("primary", r"D:\project", Value::from("vscode"), 1);
    let second = write("second", "D:/project", Value::from("cli"), 10);
    assert_eq!(codex_path(&root, "D:/project", start, None, Some(&guardian)), Some(primary));
    assert_eq!(codex_path(&root, "D:/project", start, Some("second"), None), Some(second));
    assert_eq!(codex_path(&root, "D:/project", start, Some("review"), None), None);
    assert!(codex_path(&root, "D:/project", start + 120_000, None, None).is_none());
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn a_pasted_prompt_keeps_only_the_owners_words() {
    let said = |content: &str| {
        let line = serde_json::json!({ "type": "user", "message": { "role": "user", "content": content } }).to_string();
        from_jsonl(&line, "").turns
    };
    assert_eq!(said("\n\n<pasted_content id=\"43ac\">\ncek ini\n\nbaris dua\n</pasted_content id=\"43ac\">\n"), [Turn::Owner("cek ini\n\nbaris dua".into())]);
    assert_eq!(said("lihat: <pasted_content id=\"1\">\na\n</pasted_content id=\"1\"> dan ini"), [Turn::Owner("lihat: a dan ini".into())]);
    // No closing tag with the same id: the owner's own text, left as it is.
    assert_eq!(said("apa itu <pasted_content id=\"9\">?"), [Turn::Owner("apa itu <pasted_content id=\"9\">?".into())]);
    let summary = r#"{"type":"user","isCompactSummary":true,"message":{"role":"user","content":"This session is being continued"}}"#;
    assert!(from_jsonl(summary, "").turns.is_empty());
    assert!(said("<task-notification>\n<task-id>b1</task-id>\n</task-notification>").is_empty());
}
