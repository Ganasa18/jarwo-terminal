use super::*;

#[test]
fn reads_only_the_bound_result_and_invalidates_replacement_or_deletion() {
    let file = std::env::temp_dir().join(format!("jarwo-result-{}.jsonl", super::super::launch::new_id()));
    let log = |body: &str| format!("{}\r\n{}\r\n",
        json!({"type":"user","message":{"role":"user","content":"é private instruction"}}),
        json!({"type":"user","message":{"role":"user","content":[
            {"type":"tool_result","tool_use_id":"a","content":"first"},
            {"type":"tool_result","tool_use_id":"b","content":body}
        ]}}));
    let body = format!("{}\nfailed checkout.rs:45\nexit code 17", "界".repeat(9000));
    let input = log(&body);
    std::fs::write(&file, &input).unwrap();
    let parsed = transcript::from_jsonl(&input, "");
    let (pos, part) = parsed.result_rows[&2];
    assert!(from_log(&file, 0, 0).is_none());
    assert!(from_log(&file, pos + 1, part).is_none());
    let text = from_log(&file, pos, part).unwrap();
    assert_eq!(text, body);
    let mut request = json!({"find":"failed"});
    attach(&mut request, "session", &pos.to_string(), part, &text);
    let read = |id: &str, part, text: &str| checked_page(id, &pos.to_string(), part, text, &request);
    let hit = read("session", part, &text).unwrap();
    assert_eq!(hit["text"], "failed checkout.rs:45\nexit code 17");
    assert_eq!(hit["partial"], true);
    assert!(read("other", part, &text).is_err());
    assert!(read("session", 0, &text).is_err());
    std::fs::write(&file, log("replaced")).unwrap();
    assert!(read("session", part, &from_log(&file, pos, part).unwrap()).is_err());
    std::fs::remove_file(&file).unwrap();
    assert!(from_log(&file, pos, part).is_none());
}

#[test]
fn unicode_pages_are_lossless_and_search_is_bounded() {
    let text = format!("failure\n{}\nfailure\nincomplete scan", "界".repeat(50000));
    let mut collected = String::new();
    loop {
        let p = page(&text, Selection { offset: collected.len(), ..Default::default() }).unwrap();
        let s = p["text"].as_str().unwrap();
        assert!(!s.is_empty() && s.len() <= PAGE);
        collected.push_str(s);
        if p["next_offset"].is_null() { break; }
        assert_eq!(p["next_offset"], collected.len());
    }
    assert_eq!(text, collected);
    let lines = page(&text, Selection { line: Some(3), end_line: Some(4), ..Default::default() }).unwrap();
    assert_eq!(lines["text"], "failure\nincomplete scan");
    let first = page(&text, Selection { find: Some("failure".into()), ..Default::default() }).unwrap();
    assert_eq!(first["next_match"], text.rfind("failure").unwrap());
    assert!(page(&text, Selection { offset: 9, ..Default::default() }).is_err());
    assert!(page(&text, Selection { line: Some(0), ..Default::default() }).is_err());
    assert!(page(&text, Selection { find: Some("absent".into()), ..Default::default() }).is_err());
}

#[test]
fn json_fields_and_secret_exclusion() {
    let data = json!({"log":"x".repeat(9000),"tests":[{"exit":2}],"scan":{"complete":false}}).to_string();
    for (key, expected) in [("/tests/0/exit", "2"), ("/scan/complete","false")] {
        let p = page(&data, Selection { pointer:Some(key.into()), ..Default::default() }).unwrap();
        assert_eq!(p["text"], expected);
        assert_eq!(p["partial"], true);
    }
    let mut item = json!({"result":"hidden"});
    let text = "Authorization: Bearer sample";
    attach(&mut item, "s", "0", 0, text);
    assert!(item.get("artifact").is_none());
    assert!(!item.to_string().contains("sample"));
    let forged = json!({"artifact":{"digest":fingerprint("s", "0", 0, text)}});
    assert!(checked_page("s", "0", 0, text, &forged).is_err());
}

#[test]
fn capped_results_keep_the_failure_at_the_end() {
    let text = format!("running 300 tests\n{}\nFAILED checkout::pays\nexit code 101", "ok\n".repeat(5000));
    let shown = excerpt(&text, 4096);
    assert!(shown.len() < 4200);
    assert!(shown.starts_with("running 300 tests"));
    assert!(shown.ends_with("FAILED checkout::pays\nexit code 101"));
    assert!(shown.contains("[parsial,"));
    assert_eq!(excerpt("short", 4096), "short");
    let wide = "界".repeat(3000);
    assert!(excerpt(&wide, 101).contains("byte dilewati"));
}
