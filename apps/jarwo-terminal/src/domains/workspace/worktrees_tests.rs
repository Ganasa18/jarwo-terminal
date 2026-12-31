use super::*;

#[test]
fn branch_names_become_folder_names() {
    assert_eq!(slug("jarwo/rapikan-batch"), "jarwo-rapikan-batch");
    assert_eq!(slug("feat/Ünïcode x"), "feat--n-code-x");
}

#[test]
fn worktree_list_keeps_branches() {
    let text = "worktree D:/Dev/my-app\nHEAD abc\nbranch refs/heads/main\n\nworktree C:/Users/a/.jarwo/worktrees/my-app/x\nHEAD def\nbranch refs/heads/jarwo/x\n\nworktree D:/tmp/detached\nHEAD 123\ndetached\n";
    assert_eq!(parse_list(text), vec![("D:/Dev/my-app".to_string(), "main".to_string()), ("C:/Users/a/.jarwo/worktrees/my-app/x".to_string(), "jarwo/x".to_string())]);
}

#[test]
fn status_and_counts_join_by_path_renames_too() {
    let status = "M\tsrc/a.rs\nR100\tsrc/old.rs\tsrc/new.rs\nD\tgone.txt\n";
    let numstat = "3\t1\tsrc/a.rs\n0\t0\tsrc/{old.rs => new.rs}\n0\t7\tgone.txt\n";
    let files = merge_stats(status, numstat);
    assert_eq!(files, vec![
        FileChange { path: "src/a.rs".into(), status: "M".into(), add: 3, del: 1 },
        FileChange { path: "src/new.rs".into(), status: "R".into(), add: 0, del: 0 },
        FileChange { path: "gone.txt".into(), status: "D".into(), add: 0, del: 7 },
    ]);
}

#[test]
fn setup_is_guessed_from_env_files_and_the_lockfile() {
    let dir = std::env::temp_dir().join(format!("jarwo-wt-setup-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    for f in [".env", ".env.local", ".env.example", "pnpm-lock.yaml"] {
        std::fs::write(dir.join(f), "x").unwrap();
    }
    assert_eq!(setup_of(&dir), Setup { copy: vec![".env".into(), ".env.local".into()], command: "pnpm install".into() });
    let saved = setup_save(&dir, Setup { copy: vec![".env".into()], command: String::new() }).unwrap();
    assert_eq!(setup_of(&dir), saved);
    assert!(setup_save(&dir, Setup { copy: vec!["../secret".into()], command: String::new() }).is_err());
    let _ = std::fs::remove_dir_all(&dir);
}

/// A real repo: a worktree is made, changed, and merged back; a second one thrown away.
#[test]
fn a_worktree_is_made_changed_and_merged() {
    if host::find_on_path("git").is_none() {
        return;
    }
    let base = std::env::temp_dir().join(format!("jarwo-wt-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let repo = base.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    // Shared with the git pane's test (domains/workspace/git/tests.rs): tests run in parallel.
    std::env::set_var("JARWO_WORKTREES", std::env::temp_dir().join(format!("jarwo-test-home-{}", std::process::id())));
    let g = |args: &[&str]| git(&repo, args, 30).unwrap();
    g(&["init", "-q", "-b", "main"]);
    g(&["config", "user.email", "t@example.com"]);
    g(&["config", "user.name", "t"]);
    std::fs::write(repo.join("a.txt"), "one\n").unwrap();
    std::fs::write(repo.join(".env"), "KEY=1\n").unwrap();
    std::fs::write(repo.join(".gitignore"), ".env\n").unwrap();
    g(&["add", "-A"]);
    g(&["commit", "-qm", "start"]);

    let plan = plan(&repo);
    assert_eq!(plan.current, "main");
    assert_eq!(plan.setup.copy, vec![".env".to_string()]);
    let wt = create(&repo, "jarwo/coba", "").unwrap();
    assert_eq!(wt.base, "main");
    let path = PathBuf::from(&wt.path);
    assert!(path.join(".env").is_file(), ".env copied");
    assert_eq!(repo_name(&path).as_deref(), Some("repo"), "a session there belongs to the repo's workspace");
    assert!(is_ours(&wt.path) && !is_ours(&repo.display().to_string()));
    assert!(create(&repo, "jarwo/coba", "").is_err(), "the same branch twice");

    std::fs::write(path.join("a.txt"), "one\ntwo\n").unwrap();
    std::fs::write(path.join("b.txt"), "new\nfile\n").unwrap();
    let ch = changes(&path).unwrap();
    assert_eq!(ch.files.len(), 2);
    assert_eq!(ch.files.iter().map(|f| f.add).sum::<u32>(), 3);
    let listed = list(&repo);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].files, 2);
    assert!(file_diff(&wt.path, "a.txt").unwrap().contains("+two"));
    assert!(file_diff(&wt.path, "b.txt").unwrap().contains("+file"));

    // The main checkout must be clean and on the base.
    std::fs::write(repo.join("a.txt"), "dirty\n").unwrap();
    assert!(merge(&wt.path, "Coba").unwrap_err().contains("belum di-commit"));
    g(&["checkout", "--", "a.txt"]);
    assert_eq!(merge(&wt.path, "Coba").unwrap(), "jarwo/coba digabung ke main");
    assert_eq!(std::fs::read_to_string(repo.join("a.txt")).unwrap().replace("\r\n", "\n"), "one\ntwo\n");
    assert!(repo.join("b.txt").is_file());
    assert!(!path.exists(), "worktree removed");
    assert!(list(&repo).is_empty());

    // Thrown away: gone with its branch; a folder Jarwo did not make is refused.
    let other = create(&repo, "jarwo/buang", "main").unwrap();
    // An agent linked a folder of the owner's into it: the link goes, the folder keeps its files.
    let owners = base.join("node_modules");
    std::fs::create_dir_all(owners.join("vite")).unwrap();
    std::fs::write(owners.join("vite").join("index.js"), "x").unwrap();
    let link = Path::new(&other.path).join("ui").join("node_modules");
    std::fs::create_dir_all(link.parent().unwrap()).unwrap();
    #[cfg(windows)]
    assert!(std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&link).arg(&owners).output().unwrap().status.success());
    #[cfg(unix)]
    std::os::unix::fs::symlink(&owners, &link).unwrap();
    assert!(link.join("vite").join("index.js").is_file(), "linked");
    remove(&other.path).unwrap();
    assert!(!Path::new(&other.path).exists());
    assert!(owners.join("vite").join("index.js").is_file(), "the owner's files stay");
    assert!(git(&repo, &["rev-parse", "--verify", "--quiet", "refs/heads/jarwo/buang"], 15).is_err());
    assert!(remove(&repo.display().to_string()).is_err());
    let _ = std::fs::remove_dir_all(&base);
}

/// The Kanban's branches (pipeline/branches.rs): a dev branch and issue
/// branches in folders of ours, merged without touching the main checkout,
/// a conflict undone and named, a done folder removed with its branch kept.
#[test]
fn issue_branches_merge_into_a_dev_branch_apart_from_the_main_checkout() {
    if host::find_on_path("git").is_none() {
        return;
    }
    let base = std::env::temp_dir().join(format!("jarwo-wt-dev-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let repo = base.join("proj");
    std::fs::create_dir_all(&repo).unwrap();
    std::env::set_var("JARWO_WORKTREES", std::env::temp_dir().join(format!("jarwo-test-home-{}", std::process::id())));
    let g = |dir: &Path, args: &[&str]| git(dir, args, 30).unwrap();
    g(&repo, &["init", "-q", "-b", "main"]);
    g(&repo, &["config", "user.email", "t@example.com"]);
    g(&repo, &["config", "user.name", "t"]);
    std::fs::write(repo.join("a.txt"), "one\n").unwrap();
    std::fs::write(repo.join(".env"), "KEY=1\n").unwrap();
    g(&repo, &["add", "a.txt"]);
    g(&repo, &["commit", "-qm", "start"]);

    let dev = checkout(&repo, "dev/toko", "main").unwrap();
    assert!(is_ours(&dev.display().to_string()));
    assert_eq!(checkout(&repo, "dev/toko", "main").unwrap(), dev, "the same folder the second time");
    let one = checkout(&repo, "issue/ISS-001", "dev/toko").unwrap();
    let two = checkout(&repo, "issue/ISS-002", "dev/toko").unwrap();
    assert_eq!(main_checkout(&one).map(|p| norm(&p.display().to_string())), Some(norm(&repo.display().to_string())));
    assert!(main_checkout(&repo).is_none());
    // One made beside the repo (an agent's own git worktree add) belongs to it too, from a subfolder as well.
    let beside = base.join("proj-ISS-009");
    g(&repo, &["worktree", "add", "-q", "-b", "issue/ISS-009", &beside.display().to_string()]);
    std::fs::create_dir_all(beside.join("src")).unwrap();
    assert_eq!(main_checkout(&beside.join("src")).map(|p| norm(&p.display().to_string())), Some(norm(&repo.display().to_string())));
    assert!(main_checkout(&base).is_none(), "not a repo");
    g(&repo, &["worktree", "remove", "--force", &beside.display().to_string()]);

    // Left uncommitted by the worker: committed on merge, the copied .env (not ignored here) left out.
    std::fs::write(one.join("a.txt"), "one\nfrom one\n").unwrap();
    std::fs::write(one.join("b.txt"), "b\n").unwrap();
    merge_branch(&dev, "issue/ISS-001", "ISS-001: satu").unwrap();
    assert!(dev.join("b.txt").is_file());
    assert!(!g(&dev, &["ls-files"]).contains(".env"), ".env never committed");
    assert_eq!(projects_branch(&repo), "main", "the main checkout stays where it was");
    assert_eq!(std::fs::read_to_string(repo.join("a.txt")).unwrap().replace("\r\n", "\n"), "one\n");

    // The same line changed on another branch: undone, the file named.
    std::fs::write(two.join("a.txt"), "one\nfrom two\n").unwrap();
    assert_eq!(merge_branch(&dev, "issue/ISS-002", "ISS-002: dua"), Err(MergeFail::Conflict(vec!["a.txt".into()])));
    assert!(g(&dev, &["status", "--porcelain", "--untracked-files=no"]).trim().is_empty(), "merge aborted");

    // A worker that rebased instead and stopped on the conflict: git lists the
    // folder detached, yet it is still the branch's folder, and is not merged.
    assert!(git(&two, &["rebase", "dev/toko"], 30).is_err(), "the rebase stops on the conflict");
    let at = |p: Option<PathBuf>| p.map(|p| norm(&p.display().to_string()));
    assert_eq!(rebasing(&two).as_deref(), Some("issue/ISS-002"));
    assert_eq!(at(checked_out(&repo, "issue/ISS-002")), at(Some(two.clone())));
    assert_eq!(at(checkout(&repo, "issue/ISS-002", "dev/toko").ok()), at(Some(two.clone())));
    assert!(matches!(merge_branch(&dev, "issue/ISS-002", "ISS-002: dua"), Err(MergeFail::Error(e)) if e.contains("rebase")));
    g(&two, &["rebase", "--abort"]);
    assert_eq!(rebasing(&two), None);

    release(&one).unwrap();
    assert!(!one.exists());
    assert!(has_branch(&repo, "issue/ISS-001"), "the branch stays");
    assert!(release(&repo).is_err(), "a folder Jarwo did not make");
    for p in [&two, &dev] {
        release(p).unwrap();
    }
    let _ = std::fs::remove_dir_all(&base);
}

fn projects_branch(dir: &Path) -> String {
    crate::domains::workspace::projects::branch(dir)
}
