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
    ]
    .join("\n");
    let t = from_jsonl(&jsonl, "rollout.jsonl");
    assert_eq!(t.first_ask(), Some("pecah coding_batch_io"));
    assert_eq!(t.files, ["src/a.rs", "src/b.rs"]);
    assert_eq!(t.todos, [(true, "pisah modul".to_string())]);
    assert!(t.turns.contains(&Turn::Result("done".into())));
    assert!(!t.turns.iter().any(|x| matches!(x, Turn::Agent(s) if s == "dup")));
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
    let _ = std::fs::remove_dir_all(&dir);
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
