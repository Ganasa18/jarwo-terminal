use super::parse::*;
use super::*;
use crate::domains::agent::host;

#[test]
fn porcelain_becomes_name_status_new_and_renamed_files_too() {
    let porcelain = " M src/a.rs\0?? new.txt\0R  b.rs\0old b.rs\0 D gone.rs\0A  added.rs\0";
    assert_eq!(status_as_name_status(porcelain), "M\tsrc/a.rs\nA\tnew.txt\nR\tb.rs\nD\tgone.rs\nA\tadded.rs");
}

#[test]
fn counts_and_links_are_read() {
    assert_eq!(ahead_behind("2\t5\n"), (2, 5));
    assert_eq!(shortstat(" 6 files changed, 124 insertions(+), 31 deletions(-)"), (6, 124, 31));
    assert_eq!(shortstat(" 1 file changed, 1 deletion(-)"), (1, 0, 1));
    assert_eq!(pr_number("https://github.com/o/r/pull/42\n"), 42);
}

#[test]
fn log_records_keep_parents_refs_and_coauthors() {
    let text = "aaaaaaa1\x1fbbbbbbb2 ccccccc3\x1fYosua\x1fy@x\x1f1700000000\x1fGabung relay\x1fHEAD -> main, origin/main, tag: v1\x1fClaude <noreply@anthropic.com>\x1e\nbbbbbbb2\x1f\x1fYosua\x1fy@x\x1f1690000000\x1fAwal\x1f\x1f\x1e\n";
    let c = commits(text);
    assert_eq!(c.len(), 2);
    assert_eq!(c[0].parents, vec!["bbbbbbb2", "ccccccc3"]);
    assert_eq!(c[0].refs, vec!["HEAD -> main", "origin/main", "tag: v1"]);
    assert!(c[0].coauthors.contains("Claude"));
    assert!(c[1].parents.is_empty() && c[1].refs.is_empty());
}

#[test]
fn blame_porcelain_gives_each_line_its_commit() {
    let h1 = "1".repeat(40);
    let h2 = "2".repeat(40);
    let text = format!("{h1} 1 1 2\nauthor Ana\nauthor-mail <ana@x>\nauthor-time 100\nsummary Awal\nfilename a.rs\n\tfn a() {{\n{h1} 2 2\n\t}}\n{h2} 3 3 1\nauthor Not Committed Yet\nauthor-time 200\nsummary Version of a.rs\nfilename a.rs\n\t// baru\n");
    let b = blame(&text);
    assert_eq!(b.lines, vec![h1.clone(), h1.clone(), h2.clone()]);
    assert_eq!(b.commits[&h1].author, "Ana");
    assert_eq!(b.commits[&h1].email, "ana@x");
    assert_eq!(b.commits[&h2].time, 200);
}

/// A real repo: changes are committed by choice, on a new branch, then seen in the history.
#[test]
fn a_repo_is_committed_branched_and_read_back() {
    if host::find_on_path("git").is_none() {
        return;
    }
    // A worktree Jarwo made is a folder git may run in (worktrees_tests.rs sets the same home).
    let home = std::env::temp_dir().join(format!("jarwo-test-home-{}", std::process::id()));
    std::env::set_var("JARWO_WORKTREES", &home);
    let repo = home.join("gitpane");
    let _ = std::fs::remove_dir_all(&repo);
    std::fs::create_dir_all(&repo).unwrap();
    let at = repo.display().to_string();
    let g = |args: &[&str]| git(&repo, args, 30).unwrap();
    g(&["init", "-q", "-b", "main"]);
    g(&["config", "user.email", "t@example.com"]);
    g(&["config", "user.name", "t"]);
    std::fs::write(repo.join("a.txt"), "one\n").unwrap();
    g(&["add", "-A"]);
    g(&["commit", "-qm", "Awal"]);

    std::fs::write(repo.join("a.txt"), "one\ntwo\n").unwrap();
    std::fs::write(repo.join("b.txt"), "new\n").unwrap();
    std::fs::write(repo.join("scratch.log"), "x\ny\n").unwrap();
    let s = status(&at).unwrap();
    assert_eq!((s.branch.as_str(), s.base.as_str()), ("main", "main"));
    assert_eq!(s.files.len(), 3);
    let b = s.files.iter().find(|f| f.path == "b.txt").unwrap();
    assert_eq!((b.status.as_str(), b.add), ("A", 1));
    assert!(diff(&at, "a.txt", false).unwrap().contains("+two"));
    // The whole file around the change, for the pane's viewer.
    assert!(diff(&at, "a.txt", true).unwrap().contains("@@ -1 +1,2 @@
 one
+two"));
    assert!(diff(&at, "../x", false).is_err());

    assert!(commit(&at, &["a.txt".into()], " ", "").is_err(), "a message is needed");
    // Two of three files, on a new branch: the third stays uncommitted.
    let head = commit(&at, &["a.txt".into(), "b.txt".into()], "Tambah dua\n\nIsi pesan", "feat/dua").unwrap();
    assert!(head.ends_with("Tambah dua"), "{head}");
    let s = status(&at).unwrap();
    assert_eq!(s.branch, "feat/dua");
    assert_eq!(s.files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), vec!["scratch.log"]);
    assert_eq!(s.ahead, 2, "no remote: every commit is unpushed");
    assert!(commit(&at, &["scratch.log".into()], "x", "-bad").is_err());

    // Pushed to a remote (a bare repo beside it): the upstream is set, nothing left to push.
    let remote = home.join("gitpane-remote.git");
    let _ = std::fs::remove_dir_all(&remote);
    git(&home, &["init", "-q", "--bare", &remote.display().to_string()], 30).unwrap();
    g(&["remote", "add", "origin", &remote.display().to_string()]);
    assert_eq!(push(&at).unwrap(), "feat/dua");
    let s = status(&at).unwrap();
    assert_eq!((s.upstream.as_str(), s.ahead, s.behind), ("origin/feat/dua", 0, 0));
    assert!(pull(&at).is_ok());

    let log = history::log(&at, true, 0, 50).unwrap();
    assert_eq!(log.len(), 2);
    assert_eq!(log[0].subject, "Tambah dua");
    assert!(log[0].refs.iter().any(|r| r == "HEAD -> feat/dua"));
    assert!(log[1].refs.iter().any(|r| r == "main"));
    let d = history::show(&at, &log[0].hash).unwrap();
    assert_eq!(d.body, "Isi pesan");
    assert_eq!(d.files.len(), 2);
    assert!(history::commit_diff(&at, &log[0].hash, "b.txt", false).unwrap().contains("+new"));
    assert_eq!(history::show(&at, &log[1].hash).unwrap().files.len(), 1, "the first commit, against nothing");

    let bl = blame::blame(&at, "a.txt").unwrap();
    assert_eq!(bl.lines.len(), 2);
    assert_eq!(bl.commits[&bl.lines[1]].summary, "Tambah dua");
    assert_eq!(blame::file_log(&at, "a.txt").unwrap().len(), 2);

    // Revert undoes the commit with a new one; a new branch from the first commit.
    history::revert(&at, &log[0].hash).unwrap();
    assert!(!repo.join("b.txt").exists());
    history::branch_from(&at, &log[1].hash, "dari-awal").unwrap();
    assert_eq!(status(&at).unwrap().branch, "dari-awal");
    assert!(branches(&at).unwrap().contains(&"feat/dua".to_string()));
    switch(&at, "main").unwrap();

    // Outside a workspace or a worktree of ours: refused.
    assert!(status(&std::env::temp_dir().display().to_string()).is_err());
    let _ = std::fs::remove_dir_all(&repo);
    let _ = std::fs::remove_dir_all(&remote);
}
