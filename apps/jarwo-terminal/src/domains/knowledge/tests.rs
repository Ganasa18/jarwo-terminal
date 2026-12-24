use std::path::{Path, PathBuf};

use super::index;
use super::model::*;
use super::store;

/// A fresh folder for one test: data dir plus two repos.
fn scratch(name: &str) -> (PathBuf, String, String) {
    let base = std::env::temp_dir().join(format!("jarwo-knowledge-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let pc = base.join("pc");
    let phone = base.join("phone");
    std::fs::create_dir_all(pc.join("docs")).unwrap();
    std::fs::create_dir_all(phone.join("lib").join("build")).unwrap();
    std::fs::write(pc.join("docs").join("tool-output.md"), "tool_output returns next_offset and next_match\n").unwrap();
    std::fs::write(pc.join("main.rs"), "fn main() { println!(\"hi\"); }\n").unwrap();
    std::fs::write(phone.join("lib").join("remote.dart"), "class ToolOutput {\n  // tool_output reader\n  int nextOffset = 0;\n}\n").unwrap();
    std::fs::write(phone.join("lib").join("build").join("gen.dart"), "tool_output generated\n").unwrap();
    std::fs::write(phone.join(".env"), "TOKEN=tool_output\n").unwrap();
    (base.join("data"), pc.display().to_string(), phone.display().to_string())
}

fn any(_: &str) -> bool {
    true
}

fn linked(dir: &Path, pc: &str, phone: &str) {
    store::link(dir, pc, &[(pc.to_string(), "pc".into()), (phone.to_string(), "mobile".into())], &any).unwrap();
}

#[test]
fn excluded_patterns_match_folders_extensions_and_paths() {
    let p = vec!["build/".to_string(), "*.g.dart".to_string(), "docs/old".to_string()];
    assert!(index::excluded("build/x.dart", &p));
    assert!(index::excluded("lib/build/x.dart", &p));
    assert!(index::excluded("lib/a.g.dart", &p));
    assert!(index::excluded("docs/old/a.md", &p));
    assert!(!index::excluded("lib/builder.dart", &p));
    assert!(!index::excluded("docs/older.md", &p));
}

#[test]
fn refresh_rereads_only_changed_files_and_drops_removed_ones() {
    let (dir, pc, _) = scratch("refresh");
    let repo = LinkedRepo { path: pc.clone(), name: "pc".into(), role: String::new(), read: true, shared: true, propose: true, paused: false, exclude: Vec::new() };
    let first = index::refresh(&dir, &repo, &|_| {}).unwrap();
    assert_eq!(first, index::Refresh { files: 2, changed: 2, removed: 0 });
    let again = index::refresh(&dir, &repo, &|_| {}).unwrap();
    assert_eq!(again.changed, 0);
    std::fs::write(Path::new(&pc).join("main.rs"), "fn main() { refund_retry(); }\n// longer now\n").unwrap();
    std::fs::remove_file(Path::new(&pc).join("docs").join("tool-output.md")).unwrap();
    let third = index::refresh(&dir, &repo, &|_| {}).unwrap();
    assert_eq!(third, index::Refresh { files: 1, changed: 1, removed: 1 });
    let hits = index::search(&dir, &repo, "refund_retry", 5);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].lines[0].0, 1);
}

#[test]
fn a_search_puts_definitions_first_and_leaves_noise_out() {
    let (dir, pc, _) = scratch("search");
    let at = |name: &str| Path::new(&pc).join(name);
    std::fs::write(at("calls.rs"), "refund_order(1);\nrefund_order(2);\nrefund_order(3);\n").unwrap();
    std::fs::write(at("refund.rs"), "// long file\nuse a;\npub async fn refund_order(id: u32) {\n    retry(id);\n}\n").unwrap();
    std::fs::write(at("cart.ts"), "export const cartTotal = () => 0;\n").unwrap();
    std::fs::write(at("other.md"), "the order of things\n").unwrap();
    let repo = LinkedRepo { path: pc.clone(), name: "pc".into(), role: String::new(), read: true, shared: true, propose: true, paused: false, exclude: Vec::new() };
    index::refresh(&dir, &repo, &|_| {}).unwrap();
    let files = |query: &str| index::search(&dir, &repo, query, 5).into_iter().map(|h| h.file).collect::<Vec<_>>();
    assert_eq!(files("refund_order"), vec!["refund.rs", "calls.rs"]);
    assert_eq!(files("where is cartTotal computed today"), vec!["cart.ts"]);
    // One common word of four is not a match.
    assert!(files("order pizza delivery tracking").is_empty());
    // Quotes and operators in a query are only words.
    assert_eq!(files("\"refund_order\" NOT (calls* OR"), files("refund_order not calls or"));
    assert_eq!(index::search(&dir, &repo, "refund_order", 1)[0].lines, vec![(3, "pub async fn refund_order(id: u32) {".to_string())]);
}

#[test]
fn the_index_keeps_no_text_and_forgets_what_is_gone() {
    let (dir, pc, _) = scratch("forget");
    let at = |name: &str| Path::new(&pc).join(name);
    std::fs::write(at("plan.md"), "zebrafish migrate quietly beneath cobalt lanterns\n").unwrap();
    let mut repo = LinkedRepo { path: pc.clone(), name: "pc".into(), role: String::new(), read: true, shared: true, propose: true, paused: false, exclude: Vec::new() };
    // The word list from before is replaced, not kept beside it.
    let folder = dir.join("knowledge-index");
    std::fs::create_dir_all(&folder).unwrap();
    index::refresh(&dir, &repo, &|_| {}).unwrap();
    let file = std::fs::read_dir(&folder).unwrap().map(|e| e.unwrap().path()).find(|p| p.extension().is_some_and(|x| x == "db")).unwrap();
    let old = file.with_extension("json");
    std::fs::write(&old, "{}").unwrap();
    let holds = |text: &str| std::fs::read(&file).unwrap().windows(text.len()).any(|w| w == text.as_bytes());
    assert!(!holds("migrate quietly"), "the words are kept, not the sentences");
    assert_eq!(index::search(&dir, &repo, "zebrafish", 5).len(), 1);
    std::fs::remove_file(at("plan.md")).unwrap();
    index::refresh(&dir, &repo, &|_| {}).unwrap();
    assert!(!old.exists());
    assert!(index::search(&dir, &repo, "zebrafish", 5).is_empty());
    // Left out by the owner: hidden at once, before the index is built again.
    assert_eq!(index::search(&dir, &repo, "tool_output", 5).len(), 1);
    repo.exclude = vec!["docs/".into()];
    assert!(index::search(&dir, &repo, "tool_output", 5).is_empty());
    // A file that is no index of ours is built again, not trusted.
    std::fs::write(&file, "not a database").unwrap();
    assert_eq!(index::stats(&dir, &pc).0, 0);
    assert_eq!(index::refresh(&dir, &repo, &|_| {}).unwrap().files, 1);
    assert_eq!(index::stats(&dir, &pc).0, 1);
    index::clear(&dir, &pc);
    assert!(!file.exists());
}

#[test]
fn the_background_pass_follows_the_owner_settings() {
    let (dir, pc, phone) = scratch("pass");
    linked(&dir, &pc, &phone);
    let mut repo = store::load(&dir).products[0].repos[1].clone();
    repo.paused = true;
    store::repo_save(&dir, &pc, &repo).unwrap();
    // Turned off: nothing is indexed.
    store::set_enabled(&dir, &pc, false).unwrap();
    index::pass(&dir);
    assert!(index::stats(&dir, &pc).0 == 0);
    // Turned on: every repo but the paused one.
    store::set_enabled(&dir, &pc, true).unwrap();
    index::pass(&dir);
    assert_eq!(index::stats(&dir, &pc).0, 2);
    assert!(index::stats(&dir, &phone).0 == 0);
    // Just checked: the next pass leaves it for later.
    std::fs::write(Path::new(&pc).join("new.rs"), "fn added() {}\n").unwrap();
    index::pass(&dir);
    assert_eq!(index::stats(&dir, &pc).0, 2);
    // Unlinked: its index is gone and does not come back.
    store::unlink(&dir, &phone, &pc, "delete").unwrap();
    index::pass(&dir);
    assert!(index::stats(&dir, &pc).0 == 0);
}

#[test]
fn a_repo_joins_one_product_only_and_the_last_unlink_removes_it() {
    let (dir, pc, phone) = scratch("link");
    linked(&dir, &pc, &phone);
    let view = store::open(&dir, &phone, &[]);
    let product = view.product.expect("phone is in the product");
    assert_eq!(product.repos.len(), 2);
    assert_eq!(product.repos[1].repo.role, "mobile");
    // A second product cannot take the phone repo.
    let other = dir.parent().unwrap().join("other");
    std::fs::create_dir_all(&other).unwrap();
    let err = store::link(&dir, &other.display().to_string(), &[(phone.clone(), "mobile".into())], &any).unwrap_err();
    assert!(err.contains("sudah tertaut"), "{err}");
    // Folders the owner did not add are refused.
    assert!(store::link(&dir, &pc, &[(other.display().to_string(), String::new())], &|_| false).is_err());
    store::unlink(&dir, &pc, &phone, "archive").unwrap();
    store::unlink(&dir, &pc, &pc, "archive").unwrap();
    assert!(store::load(&dir).products.is_empty());
}

#[test]
fn proposals_wait_for_the_owner_before_agents_see_them() {
    let (dir, pc, phone) = scratch("propose");
    linked(&dir, &pc, &phone);
    let said = store::propose(&dir, &pc, "contract", "tool_output paging", "next_offset pages 8 KiB", "docs/tool-output.md", "ISS-021", "claude").unwrap();
    assert!(said.contains("Proposed"));
    let seen = store::agent_search(&dir, &phone, "tool_output", "contract", "codex").unwrap();
    assert_eq!(seen["notes"].as_array().unwrap().len(), 0);
    let id = store::load(&dir).products[0].notes[0].id.clone();
    store::note_action(&dir, &pc, &id, "keep").unwrap();
    let seen = store::agent_search(&dir, &phone, "tool_output", "", "codex").unwrap();
    assert_eq!(seen["notes"][0]["title"], "tool_output paging");
    assert_eq!(seen["notes"][0]["source_changed"], false);
    // Files come from the other repo only, never .env nor what the owner excluded.
    let files = seen["files"].as_array().unwrap();
    assert!(files.iter().all(|f| f["repo"] == "pc"), "{files:?}");
    let note = &store::load(&dir).products[0].notes[0];
    assert_eq!(note.reads.len(), 1);
    assert_eq!(note.reads[0].agent, "codex");
}

#[test]
fn a_phone_keeps_or_rejects_proposals() {
    use serde_json::json;
    let (dir, pc, phone) = scratch("phone");
    linked(&dir, &pc, &phone);
    let ask = |v: serde_json::Value| super::phone::reply(&dir, &v);
    let list = ask(json!({ "type": "knowledge_proposals", "request_id": "k1" })).unwrap();
    assert_eq!((list["type"].as_str(), list["request_id"].as_str(), list["count"].as_u64()), (Some("knowledge_proposals"), Some("k1"), Some(0)));
    store::propose(&dir, &pc, "contract", "paging", "next_offset", "docs/tool-output.md", "ISS-1", "claude").unwrap();
    store::propose(&dir, &phone, "rule", "names", "English", "", "", "codex").unwrap();
    let list = ask(json!({ "type": "knowledge_proposals" })).unwrap();
    assert_eq!(list["count"], 2);
    let product = list["products"][0]["id"].clone();
    let find = |title: &str| list["products"][0]["proposals"].as_array().unwrap().iter().find(|n| n["title"] == title).unwrap().clone();
    let paging = find("paging");
    assert_eq!((paging["repo"].as_str(), paging["file"].as_str(), paging["by"].as_str()), (Some("pc"), Some("docs/tool-output.md"), Some("claude")));
    let decide = |note: &serde_json::Value, action: &str| ask(json!({ "type": "knowledge_decide", "request_id": "k2", "product": product, "note": note["id"], "action": action }));
    // Only keep and reject: the other note actions stay on the PC.
    assert!(decide(&paging, "forget").is_err());
    assert_eq!(decide(&paging, "keep").unwrap()["count"], 1);
    assert_eq!(decide(&find("names"), "reject").unwrap()["count"], 0);
    // Decided already (a retry, or on the PC): refused, and nothing changes.
    assert!(decide(&paging, "reject").is_err());
    let notes = &store::load(&dir).products[0].notes;
    assert_eq!((notes.len(), notes[0].status.as_str()), (1, ACTIVE));
}

#[test]
fn decisions_and_reads_at_the_same_time_are_all_kept() {
    let (dir, pc, phone) = scratch("together");
    linked(&dir, &pc, &phone);
    let draft = NoteDraft { kind: "rule".into(), title: "shared".into(), body: "text".into(), ..Default::default() };
    store::write_note(&dir, &pc, "", &draft).unwrap();
    std::thread::scope(|s| {
        for n in 0..6 {
            let (dir, pc, phone) = (&dir, &pc, &phone);
            s.spawn(move || store::propose(dir, pc, "rule", &format!("p{n}"), "b", "", "", "claude").unwrap());
            s.spawn(move || store::agent_search(dir, phone, "shared", "", "codex").unwrap());
        }
    });
    let notes = &store::load(&dir).products[0].notes;
    assert_eq!(notes.len(), 7);
    assert_eq!(notes.iter().find(|n| n.title == "shared").unwrap().reads.len(), 6);
}

#[test]
fn a_changed_source_marks_the_note_until_the_owner_updates_or_accepts_it() {
    let (dir, pc, phone) = scratch("stale");
    linked(&dir, &pc, &phone);
    store::propose(&dir, &pc, "contract", "tool_output", "old text", "docs/tool-output.md", "", "claude").unwrap();
    let id = store::load(&dir).products[0].notes[0].id.clone();
    store::note_action(&dir, &pc, &id, "keep").unwrap();
    std::fs::write(Path::new(&pc).join("docs").join("tool-output.md"), "tool_output now has next_match too\n").unwrap();
    let view = store::open(&dir, &pc, &[]).product.unwrap();
    assert!(view.notes[0].stale);
    store::note_action(&dir, &pc, &id, "refresh").unwrap();
    let view = store::open(&dir, &pc, &[]).product.unwrap();
    assert!(!view.notes[0].stale);
    assert!(view.notes[0].body.contains("next_match"));
}

#[test]
fn owner_switches_limit_what_agents_read() {
    let (dir, pc, phone) = scratch("switches");
    linked(&dir, &pc, &phone);
    let mut repo = store::load(&dir).products[0].repos[0].clone();
    repo.shared = false;
    repo.exclude = vec!["docs/".into()];
    store::repo_save(&dir, &pc, &repo).unwrap();
    let seen = store::agent_search(&dir, &phone, "tool_output", "file", "codex").unwrap();
    assert_eq!(seen["files"].as_array().unwrap().len(), 0, "pc is not shared");
    let mut phone_repo = store::load(&dir).products[0].repos[1].clone();
    phone_repo.exclude = vec!["build/".into()];
    store::repo_save(&dir, &pc, &phone_repo).unwrap();
    let seen = store::agent_search(&dir, &pc, "tool_output", "file", "claude").unwrap();
    let files: Vec<&str> = seen["files"].as_array().unwrap().iter().map(|f| f["path"].as_str().unwrap()).collect();
    assert_eq!(files.len(), 1, "{files:?}");
    assert!(files[0].ends_with("remote.dart"));
    phone_repo.propose = false;
    store::repo_save(&dir, &pc, &phone_repo).unwrap();
    assert!(store::propose(&dir, &phone, "rule", "t", "b", "", "", "codex").is_err());
    store::set_enabled(&dir, &pc, false).unwrap();
    let seen = store::agent_search(&dir, &pc, "tool_output", "", "claude").unwrap();
    assert!(seen["use"].as_str().unwrap().contains("turned off"));
}

#[test]
fn unlinking_archives_notes_and_linking_again_brings_them_back() {
    let (dir, pc, phone) = scratch("archive");
    linked(&dir, &pc, &phone);
    store::propose(&dir, &phone, "decision", "phone pages results", "via tool_output", "", "", "codex").unwrap();
    let id = store::load(&dir).products[0].notes[0].id.clone();
    store::note_action(&dir, &pc, &id, "keep").unwrap();
    store::unlink(&dir, &pc, &phone, "archive").unwrap();
    assert_eq!(store::load(&dir).products[0].notes[0].status, ARCHIVED);
    store::link(&dir, &pc, &[(phone.clone(), "mobile".into())], &any).unwrap();
    assert_eq!(store::load(&dir).products[0].notes[0].status, ACTIVE);
    store::unlink(&dir, &pc, &phone, "delete").unwrap();
    assert!(store::load(&dir).products[0].notes.is_empty());
}

#[test]
fn card_prompt_reach_follows_the_owner() {
    let (dir, pc, phone) = scratch("reach");
    assert!(store::reach(&dir, &pc).is_none());
    linked(&dir, &pc, &phone);
    let r = store::reach(&dir, &format!("{pc}/docs")).unwrap();
    assert!(r.read && r.propose);
    assert_eq!(r.others, vec!["phone".to_string()]);
    let mut repo = store::load(&dir).products[0].repos.iter().find(|r| store::same(&r.path, &pc)).unwrap().clone();
    repo.propose = false;
    store::repo_save(&dir, &pc, &repo).unwrap();
    let r = store::reach(&dir, &pc).unwrap();
    assert!(r.read && !r.propose);
    store::set_enabled(&dir, &pc, false).unwrap();
    assert!(store::reach(&dir, &pc).is_none());
}

#[test]
fn a_worktree_counts_as_its_repo() {
    if crate::domains::agent::host::find_on_path("git").is_none() {
        return;
    }
    let (dir, pc, phone) = scratch("worktree");
    let run = |cwd: &str, args: &[&str]| assert!(std::process::Command::new("git").current_dir(cwd).args(args).output().unwrap().status.success(), "git {args:?}");
    run(&pc, &["init", "-q", "-b", "main"]);
    run(&pc, &["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "start"]);
    let wt = Path::new(&pc).parent().unwrap().join("pc-issue");
    run(&pc, &["worktree", "add", "-q", "-b", "issue/ISS-1", &wt.display().to_string()]);
    linked(&dir, &pc, &phone);
    let wt = wt.display().to_string();
    assert!(store::reach(&dir, &wt).is_some_and(|r| r.read && r.propose));
    std::fs::write(Path::new(&wt).join("new.md"), "made on the issue branch\n").unwrap();
    assert!(store::propose(&dir, &wt, "decision", "new file", "only in the worktree", "new.md", "ISS-1", "claude").is_ok());
    assert_eq!(store::load(&dir).products[0].notes[0].repo, pc);
}

#[test]
fn the_owner_writes_and_edits_notes() {
    let (dir, pc, phone) = scratch("write");
    linked(&dir, &pc, &phone);
    let draft = |title: &str, repo: &str, file: &str| NoteDraft { kind: "rule".into(), title: title.into(), body: "errors are English".into(), repo: repo.into(), file: file.into() };
    // Written by the owner: active at once, for every repo.
    let id = store::write_note(&dir, &pc, "", &draft("English errors", "", "")).unwrap();
    let seen = store::agent_search(&dir, &phone, "errors", "", "codex").unwrap();
    assert_eq!(seen["notes"][0]["id"], id.as_str());
    // A source must be a file of a linked repo.
    assert!(store::write_note(&dir, &pc, "", &draft("x", "", "docs/tool-output.md")).is_err());
    assert!(store::write_note(&dir, &pc, "", &draft("x", &pc, "docs/missing.md")).is_err());
    assert!(store::write_note(&dir, &pc, "", &draft("x", &pc, "../phone/lib/remote.dart")).is_err());
    assert!(store::write_note(&dir, &pc, "", &draft("  ", "", "")).is_err());
    // An agent's proposal edited by the owner is kept with it and says so.
    let said = store::propose(&dir, &pc, "contract", "paging", "old", "", "ISS-1", "claude").unwrap();
    let pid = said.split_whitespace().nth(2).unwrap().trim_end_matches('.').to_string();
    store::write_note(&dir, &pc, &pid, &draft("paging", &pc, "docs/tool-output.md")).unwrap();
    let n = store::load(&dir).products[0].notes.iter().find(|n| n.id == pid).cloned().unwrap();
    assert_eq!((n.status.as_str(), n.edited, n.by.as_str(), n.kind.as_str()), (ACTIVE, true, "claude", "rule"));
    assert!(!store::stale(&n));
    // A kept note can still be edited once its file is gone, or its repo unlinked; it stays marked.
    std::fs::remove_file(Path::new(&pc).join("docs").join("tool-output.md")).unwrap();
    store::write_note(&dir, &pc, &pid, &draft("paging v2", &pc, "docs/tool-output.md")).unwrap();
    store::unlink(&dir, &phone, &pc, "keep").unwrap();
    store::write_note(&dir, &phone, &pid, &draft("paging v3", &pc, "docs/tool-output.md")).unwrap();
    let n = store::load(&dir).products[0].notes.iter().find(|n| n.id == pid).cloned().unwrap();
    assert_eq!((n.title.as_str(), n.status.as_str()), ("paging v3", ACTIVE));
    assert!(store::stale(&n));
    // Moving it to another file of an unlinked repo is still refused.
    assert!(store::write_note(&dir, &phone, &pid, &draft("x", &pc, "main.rs")).is_err());
}

#[test]
fn a_parent_folder_plans_with_every_shared_repo() {
    let (dir, pc, phone) = scratch("parent");
    linked(&dir, &pc, &phone);
    let parent = Path::new(&pc).parent().unwrap().display().to_string();
    let r = store::reach(&dir, &parent).unwrap();
    assert!(r.read && !r.propose, "the generator reads, never proposes");
    assert_eq!(r.others, vec!["pc".to_string(), "phone".to_string()]);
}

#[test]
fn each_role_gets_its_own_rule() {
    use super::{rule_text, Role};
    let r = store::Reach { product: "acme".into(), others: vec!["phone".into()], read: true, propose: true };
    let work = rule_text(&r, Role::Work, "ISS-7", true);
    assert!(work.contains("pengetahuan_cari") && work.contains("pengetahuan_usul (kode \"ISS-7\")"));
    let chat = rule_text(&r, Role::Chat, "", true);
    assert!(chat.contains("pengetahuan_cari") && !chat.contains("pengetahuan_usul"), "{chat}");
    let review = rule_text(&r, Role::Review, "ISS-7", true);
    assert!(review.contains("jenis contract") && review.contains("BLOCKING") && !review.contains("pengetahuan_usul"));
    let plan = rule_text(&r, Role::Plan, "", false);
    assert!(plan.contains("pengetahuan_cari") && plan.contains("kriteria") && !plan.contains("pengetahuan_usul"));
    let off = store::Reach { read: false, ..r };
    assert_eq!(rule_text(&off, Role::Review, "ISS-7", true), "");
    assert_eq!(rule_text(&off, Role::Plan, "", true), "");
    assert!(rule_text(&off, Role::Work, "ISS-7", true).contains("pengetahuan_usul"), "proposals stay on alone");
}
