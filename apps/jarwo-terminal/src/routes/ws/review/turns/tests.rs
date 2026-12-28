use super::*;
struct Folder(PathBuf);
impl Folder {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("jarwo-turn-{}", rand::random::<u64>()));
        fs::create_dir(&path).unwrap();
        let root = path.canonicalize().unwrap();
        git(&root, &["init"], 8192).unwrap();
        Self(root)
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn review(root: &Path, files: Vec<Edit>) -> Review {
    Review {
        id: "chat".into(),
        root: root.into(),
        files,
        key: "turn".into(),
        partial: false,
        others: 0,
        at: 1,
    }
}
#[test]
fn completed_turn_card_is_pinned_to_its_reply_and_session() {
    let f = Folder::new();
    let root = &f.0;
    let id = crate::domains::session::launch::new_id();
    let target = root.join("test.rs");
    fs::write(&target, "local\n").unwrap();
    prepare(&id, root, "demo".into()).unwrap();
    fs::write(&target, "agent\n").unwrap();
    let path = crate::domains::workspace::files::plain_path(&target.to_string_lossy());
    let mut journal = Journal::default();
    journal.record(
        &json!({"type":"event_msg","payload":{"type":"task_started","turn_id":"demo"}}),
        1,
    );
    journal.record(
        &json!({"type":"event_msg","payload":{"type":"item_completed","item":{"type":"FileChange","status":"completed",
        "changes":{(path):{"type":"update","unified_diff":"@@ -1 +1 @@\n-local\n+agent\n"}}}}}),
        2,
    );
    journal.record(&json!({"type":"event_msg","payload":{"type":"task_complete"}}), 4);
    let mut rows = vec![json!({"at":3,"k":"agent"}), json!({"at":5,"k":"user"})];
    journal.attach_to(&id, root.clone(), true, &mut rows);
    assert_eq!(rows[1]["review"]["files"][0]["can_restore"], true);
    assert_eq!(rows[2]["k"], "user");
    assert_eq!(fs::read_to_string(target).unwrap(), "agent\n");
    let mut other = vec![json!({"at":3})];
    journal.attach_to("other", root.clone(), true, &mut other);
    assert_eq!(other[1]["review"]["files"][0]["can_restore"], false);
}
#[test]
fn restore_selection_preserves_dirty_bytes_and_blocks_all_on_newer_edits() {
    let f = Folder::new();
    let root = &f.0;
    let a = root.join("a.txt");
    let b = root.join("new.txt");
    fs::write(&a, "manual\r\nbefore\r\n").unwrap();
    let base = capture(root, "turn".into()).unwrap();
    fs::write(&a, "manual\r\nafter\r\n").unwrap();
    fs::write(&b, "new\n").unwrap();
    let update = json!({"type":"update","unified_diff":"@@ -1,2 +1,2 @@\n manual\n-before\n+after\n"});
    let add = json!({"type":"add","content":"new\n"});
    let mut r = review(
        root,
        vec![
            change(root, "a.txt".into(), &[&update], Some(&base)).unwrap(),
            change(root, "new.txt".into(), &[&add], Some(&base)).unwrap(),
        ],
    );
    assert!(r.files.iter().all(|e| e.verified));
    for ids in [json!([]), json!([0, 0]), json!([2]), json!([-1])] {
        assert!(selection(&r, &json!({"indices":ids})).is_err())
    }
    fs::write(&b, "owner edit").unwrap();
    assert_eq!(restore(&mut r, &[0, 1]).unwrap()["conflicts"], json!([1]));
    assert_eq!(fs::read_to_string(&a).unwrap(), "manual\r\nafter\r\n");
    restore(&mut r, &[0]).unwrap();
    assert_eq!(fs::read_to_string(&a).unwrap(), "manual\r\nbefore\r\n");
    assert_eq!(fs::read_to_string(&b).unwrap(), "owner edit");
    assert!(selection(&r, &json!({"indices":[0]})).is_err());
    fs::write(&b, "new\n").unwrap();
    restore(&mut r, &[1]).unwrap();
    assert!(!b.exists());
}

#[test]
fn deleted_file_returns_and_unknown_changes_stay_read_only() {
    let f = Folder::new();
    let root = &f.0;
    fs::write(root.join("a.txt"), "unsaved").unwrap();
    fs::write(root.join(".gitignore"), "ignored.txt\n").unwrap();
    fs::write(root.join("ignored.txt"), "secret").unwrap();
    let base = capture(root, "turn".into()).unwrap();
    fs::remove_file(root.join("a.txt")).unwrap();
    let delete = json!({"type":"delete","content":"unsaved"});
    let e = change(root, "a.txt".into(), &[&delete], Some(&base)).unwrap();
    assert!(e.verified);
    let mut r = review(root, vec![e]);
    restore(&mut r, &[0]).unwrap();
    assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(), "unsaved");
    let add = json!({"type":"add","content":"secret"});
    assert!(!change(root, "ignored.txt".into(), &[&add], Some(&base)).unwrap().verified);
    let wrong = json!({"type":"update","unified_diff":"@@ -1 +1 @@\n-other\n+unsaved\n"});
    assert!(!change(root, "a.txt".into(), &[&wrong], Some(&base)).unwrap().verified);
    assert!(!change(root, "a.txt".into(), &[&wrong], None).unwrap().verified);
    for p in ["../a", ".git/config", ".jarwo/design", "x:stream", ".env"] {
        assert!(!safe(root, Path::new(p)), "{}", p)
    }
}

#[test]
fn multiple_hunks_insertions_deletions_and_wrong_positions() {
    assert_eq!(
        apply("one\ntwo\nthree\n", "@@ -1 +1,2 @@\n one\n+more\n@@ -3 +4 @@\n-three\n+end\n").unwrap(),
        "one\nmore\ntwo\nend\n"
    );
    assert_eq!(apply("one\n", "@@ -0,0 +1 @@\n+first\n").unwrap(), "first\none\n");
    assert_eq!(apply("one\n", "@@ -1 +0,0 @@\n-one\n").unwrap(), "");
    assert!(apply("one\n", "@@ -1 +5 @@\n-one\n+two").is_none());
}

#[test]
fn only_completed_file_events_belong_to_the_turn() {
    let mut j = Journal::default();
    for (n,p) in [json!({"type":"task_started","turn_attribution":{"turn_id":"abc"}}),json!({"type":"item_completed","item":{"type":"FileChange","status":"failed"}}),json!({"type":"item_completed","item":{"type":"FileChange","status":"completed","changes":{"a":{"type":"add","content":"hi"}}}}),json!({"type":"task_complete"})].into_iter().enumerate(){
  j.record(&json!({"type":"event_msg","payload":p}),n as u64+1);
 }
    assert_eq!(j.entries[0].key, "abc");
    assert_eq!(j.entries[0].ended, 4);
    assert_eq!(j.entries[0].changes.len(), 1);
}

#[test]
fn claude_edits_get_a_card_and_can_be_undone_without_a_snapshot() {
    let f = Folder::new();
    let root = &f.0;
    let id = crate::domains::session::launch::new_id();
    let target = root.join("a.rs");
    fs::write(&target, "new
").unwrap();
    let path = crate::domains::workspace::files::plain_path(&target.to_string_lossy());
    let line = |v: Value, second: u64| json!({"timestamp": format!("2026-12-24T00:00:0{second}Z")}).as_object().unwrap().clone().into_iter().chain(v.as_object().unwrap().clone()).collect::<serde_json::Map<_, _>>();
    let log = [
        line(json!({"type":"user","uuid":"u1","message":{"role":"user","content":"go"}}), 1),
        line(json!({"type":"user","uuid":"u2","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t"}]},
            "toolUseResult":{"filePath":path,"originalFile":"old
","structuredPatch":[{"oldStart":1,"oldLines":1,"newStart":1,"newLines":1,"lines":["-old","+new"]}]}}), 2),
    ].map(|l| Value::Object(l).to_string()).join("
");
    let read = crate::domains::session::transcript::from_jsonl(&log, "");
    let at = read.journal.entries[0].started;
    let mut running = vec![json!({"at":at + 1000,"k":"agent"})];
    read.journal.attach_to(&id, root.clone(), true, &mut running);
    assert_eq!(running.len(), 1, "no card while the turn is open");
    // The list of edits has it already, to read.
    let info = super::super::edits::sample_session(&id, "busy");
    let listed = |info| super::super::edits::handle(info, &root, &json!({"type":"edits"})).unwrap()["files"].clone();
    assert_eq!((listed(&info)[0]["running"].clone(), listed(&info)[0]["add"].clone()), (json!(true), json!(1)));
    let mut rows = vec![json!({"at":at + 1000,"k":"agent"})];
    read.journal.attach_to(&id, root.clone(), false, &mut rows);
    let file = &rows[1]["review"]["files"][0];
    assert_eq!((&file["path"], &file["add"], &file["del"], &file["can_restore"]), (&json!("a.rs"), &json!(1), &json!(1), &json!(true)));
    let files = listed(&info);
    assert_eq!((files.as_array().unwrap().len(), &files[0]["path"], &files[0]["can_revert"], &files[0]["changed"]), (1, &json!("a.rs"), &json!(true), &json!(false)));
    let mut store = STORE.lock().unwrap();
    let r = store.history.iter_mut().find(|r| r.id == id).unwrap();
    restore(r, &[0]).unwrap();
    assert_eq!(fs::read_to_string(&target).unwrap(), "old
");
}
