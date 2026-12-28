use super::*;
use std::fs;

struct Folder(PathBuf);
impl Folder {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("jarwo-edits-{}", rand::random::<u64>()));
        fs::create_dir(&path).unwrap();
        Self(path.canonicalize().unwrap())
    }
    fn put(&self, name: &str, text: &str) {
        fs::write(self.0.join(name), text).unwrap();
    }
    fn get(&self, name: &str) -> Option<String> {
        fs::read_to_string(self.0.join(name)).ok()
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn session(state: &str, managed: bool) -> SessionInfo {
    SessionInfo { managed, ..sample_session(&format!("s{}", rand::random::<u64>()), state) }
}
fn step(path: &str, before: Option<&str>, after: Option<&str>) -> Step {
    Step { path: path.into(), texts: Some((before.map(Into::into), after.map(Into::into))), patch: String::new(), counts: (0, 0), inside: true }
}
fn edits(s: &SessionInfo, f: &Folder) -> Vec<Value> {
    handle(s, &f.0, &json!({ "type": "edits" })).unwrap()["files"].as_array().unwrap().clone()
}
fn act(s: &SessionInfo, f: &Folder, body: Value) -> Result<Value, String> {
    let mut all = json!({ "type": "edit_decide" });
    all.as_object_mut().unwrap().extend(body.as_object().unwrap().clone());
    handle(s, &f.0, &all)
}
fn lines(changed: &[(usize, &str)]) -> String {
    (1..=30).map(|i| changed.iter().find(|(n, _)| *n == i).map_or(format!("line {i}\n"), |(_, t)| format!("{t}\n"))).collect()
}

#[test]
fn edits_of_several_turns_are_one_change_until_the_owner_decides() {
    let (f, s) = (Folder::new(), session("idle", false));
    f.put("a.txt", "three\n");
    feed(&s.id, &f.0, "t1".into(), 1, vec![step("a.txt", Some("one\n"), Some("two\n"))]);
    feed(&s.id, &f.0, "t2".into(), 2, vec![step("a.txt", Some("two\n"), Some("three\n"))]);
    feed(&s.id, &f.0, "t2".into(), 2, vec![step("a.txt", Some("two\n"), Some("three\n"))]);
    let all = edits(&s, &f);
    assert_eq!((all.len(), &all[0]["add"], &all[0]["del"], &all[0]["changed"]), (1, &json!(1), &json!(1), &json!(false)));
    let out = act(&s, &f, json!({ "path": "a.txt", "action": "revert" })).unwrap();
    assert_eq!(f.get("a.txt").unwrap(), "one\n");
    assert_eq!(out["files"][0]["did"], "reverted");
    assert_eq!(out["turns"][0], json!({ "turn": "t1", "files": 1, "waiting": 0, "kept": 0, "reverted": 1 }));
    act(&s, &f, json!({ "path": "a.txt", "action": "undo" })).unwrap();
    assert_eq!(f.get("a.txt").unwrap(), "three\n");
    assert_eq!(edits(&s, &f)[0]["did"], "");
    act(&s, &f, json!({ "path": "a.txt", "action": "keep" })).unwrap();
    f.put("a.txt", "four\n");
    feed(&s.id, &f.0, "t3".into(), 3, vec![step("a.txt", Some("three\n"), Some("four\n"))]);
    act(&s, &f, json!({ "path": "a.txt", "action": "revert" })).unwrap();
    assert_eq!(f.get("a.txt").unwrap(), "three\n", "what was accepted stays");
}

#[test]
fn one_part_is_put_back_and_the_other_accepted() {
    let (f, s) = (Folder::new(), session("idle", false));
    let (old, new) = (lines(&[]), lines(&[(3, "THREE"), (25, "TWENTY\nFIVE")]));
    f.put("a.txt", &new.replace('\n', "\r\n"));
    feed(&s.id, &f.0, "t1".into(), 1, vec![step("a.txt", Some(&old), Some(&new))]);
    let view = handle(&s, &f.0, &json!({ "type": "edit_diff", "path": "a.txt" })).unwrap();
    assert_eq!(view["patch"].as_str().unwrap().matches("@@ -").count(), 2);
    assert_eq!(view["parts"], true);
    let stamp = view["stamp"].clone();
    act(&s, &f, json!({ "path": "a.txt", "action": "revert", "part": 1, "stamp": stamp })).unwrap();
    assert_eq!(f.get("a.txt").unwrap(), lines(&[(3, "THREE")]).replace('\n', "\r\n"), "line ends stay");
    assert_eq!(act(&s, &f, json!({ "path": "a.txt", "action": "keep", "part": 0, "stamp": stamp })).unwrap_err(), "expired");
    act(&s, &f, json!({ "path": "a.txt", "action": "keep", "part": 0 })).unwrap();
    assert_eq!(edits(&s, &f)[0]["did"], "kept");
    act(&s, &f, json!({ "path": "a.txt", "action": "undo" })).unwrap();
    assert_eq!(f.get("a.txt").unwrap(), new.replace('\n', "\r\n"));
    act(&s, &f, json!({ "path": "a.txt", "action": "keep", "part": 0 })).unwrap();
    act(&s, &f, json!({ "path": "a.txt", "action": "revert" })).unwrap();
    assert_eq!(f.get("a.txt").unwrap(), lines(&[(3, "THREE")]).replace('\n', "\r\n"), "the accepted part stays");
}

#[test]
fn newer_edits_are_never_lost_without_asking() {
    let (f, s) = (Folder::new(), session("idle", false));
    f.put("a.txt", "agent and me\n");
    f.put("b.txt", "agent\n");
    feed(&s.id, &f.0, "t1".into(), 1, vec![step("a.txt", Some("old\n"), Some("agent\n")), step("b.txt", None, Some("agent\n"))]);
    assert_eq!(edits(&s, &f)[0]["changed"], true);
    assert!(handle(&s, &f.0, &json!({ "type": "edit_diff", "path": "a.txt" })).unwrap()["newer"].as_str().unwrap().contains("+agent and me"));
    let out = act(&s, &f, json!({ "action": "revert" })).unwrap();
    assert_eq!((&out["left"], f.get("b.txt")), (&json!(1), None));
    assert_eq!(act(&s, &f, json!({ "path": "a.txt", "action": "revert" })).unwrap_err(), "changed");
    act(&s, &f, json!({ "path": "a.txt", "action": "revert", "force": true })).unwrap();
    assert_eq!(f.get("a.txt").unwrap(), "old\n");
    act(&s, &f, json!({ "path": "a.txt", "action": "undo" })).unwrap();
    assert_eq!(f.get("a.txt").unwrap(), "agent and me\n");
    act(&s, &f, json!({ "path": "b.txt", "action": "undo" })).unwrap();
    assert_eq!(f.get("b.txt").unwrap(), "agent\n");
}

#[test]
fn every_edit_is_listed_even_when_it_cannot_be_put_back() {
    let (f, s) = (Folder::new(), session("busy", false));
    f.put("a.txt", "new\n");
    let known = step("a.txt", Some("old\n"), Some("new\n"));
    let outside = Step { path: "C:/other/b.txt".into(), texts: None, patch: "@@ -1 +1 @@\n-x\n+y\n".into(), counts: (1, 1), inside: false };
    feed(&s.id, &f.0, "t1".into(), 1, vec![known.clone(), outside.clone()]);
    running(&s.id, &f.0, vec![outside.clone()]);
    let all = edits(&s, &f);
    assert_eq!(all.iter().map(|e| (e["can_revert"].clone(), e["running"] == true)).collect::<Vec<_>>(), [(json!(false), false), (json!(true), false), (json!(false), true)]);
    assert!(handle(&s, &f.0, &json!({ "type": "edit_diff", "path": "C:/other/b.txt" })).unwrap()["patch"].as_str().unwrap().contains("+y"));
    // While the agent works nothing is written, accepting is fine.
    assert_eq!(act(&s, &f, json!({ "path": "a.txt", "action": "revert" })).unwrap_err(), "busy");
    act(&s, &f, json!({ "action": "keep" })).unwrap();
    assert!(edits(&s, &f).iter().filter(|e| e["running"] != true).all(|e| e["did"] == "kept"));

    // A card's worker: to read, the board decides.
    let worker = session("done", true);
    feed(&worker.id, &f.0, "t1".into(), 1, vec![known]);
    assert_eq!(edits(&worker, &f)[0]["can_revert"], false);
    assert_eq!(act(&worker, &f, json!({ "action": "keep" })).unwrap_err(), "locked");
}

#[test]
fn a_restart_does_not_ask_again() {
    let (f, s) = (Folder::new(), session("idle", false));
    f.put("a.txt", "two\n");
    let one = vec![step("a.txt", Some("one\n"), Some("two\n")), step("b.txt", Some("x\n"), Some("y\n"))];
    f.put("b.txt", "y\n");
    feed(&s.id, &f.0, "t1".into(), 5, one.clone());
    act(&s, &f, json!({ "path": "a.txt", "action": "keep" })).unwrap();
    LEDGERS.lock().unwrap().remove(&s.id);
    feed(&s.id, &f.0, "t1".into(), 5, one);
    let all = edits(&s, &f);
    assert_eq!((all.len(), &all[0]["path"]), (1, &json!("b.txt")));
}

#[test]
fn a_part_says_where_it_is() {
    let old = "fn first() {\n    1\n}\n\nfn second() {\n    a\n    b\n    c\n    d\n    e\n}\n";
    let (patch, cut) = patch_of(&Some(old.into()), &Some(old.replace("    d\n", "    D\n")));
    assert!(patch.starts_with("@@ -6,6 +6,6 @@ fn second() {\n     a\n"), "{patch}");
    assert!(!cut);
    assert!(patch_of(&None, &Some("a\n".into())).0.starts_with("@@ -0,0 +1,1 @@\n+a"));
}
