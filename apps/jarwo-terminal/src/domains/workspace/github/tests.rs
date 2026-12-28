use serde_json::json;

use super::*;

const SHA: &str = "a3f9c21a3f9c21a3f9c21a3f9c21a3f9c21a3f9c";

#[test]
fn a_review_goes_with_its_line_comments_on_the_commit_that_was_read() {
    let body = json!({ "sha": SHA, "verdict": "approve", "text": " ", "comments": [
        { "path": "src/a.ts", "line": 43, "side": "new", "text": "dengan +62?" },
        { "path": "src/a.ts", "line": 7, "side": "old", "text": "kenapa dihapus?" },
    ] });
    let sent = review(&body).unwrap();
    assert_eq!((&sent["event"], &sent["commit_id"], &sent["body"]), (&json!("APPROVE"), &json!(SHA), &json!("")));
    assert_eq!(sent["comments"][0], json!({ "path": "src/a.ts", "line": 43, "side": "RIGHT", "body": "dengan +62?" }));
    assert_eq!(sent["comments"][1]["side"], "LEFT");
}

#[test]
fn a_review_that_github_would_refuse_says_why_first() {
    let with = |verdict: &str, text: &str, comments: Value| review(&json!({ "sha": SHA, "verdict": verdict, "text": text, "comments": comments }));
    assert!(with("changes", "", json!([])).unwrap_err().contains("catatan"));
    assert!(with("comment", "", json!([])).unwrap_err().contains("catatan"));
    assert!(with("comment", "", json!([{ "path": "a", "line": 1, "text": "x" }])).is_ok());
    assert!(with("merge", "x", json!([])).is_err());
    assert!(with("approve", "", json!([{ "path": "a", "text": "tanpa baris" }])).is_err());
    assert!(review(&json!({ "sha": "main/../../user", "verdict": "approve" })).is_err());
}

#[test]
fn only_plain_numbers_reach_the_address() {
    assert_eq!(number(&json!({ "number": 128 })), Ok(128));
    for bad in [json!(0), json!(-1), json!("128/merge"), json!(null), json!(1u64 << 40)] {
        assert!(number(&json!({ "number": bad })).is_err());
    }
}

#[test]
fn the_list_says_what_needs_the_owner() {
    let row = |number: u64, more: Value| {
        let mut r = json!({ "__typename": "PullRequest", "number": number, "title": "t", "state": "OPEN", "isDraft": false, "viewerDidAuthor": false, "author": null, "totalCommentsCount": 4, "mergeable": "MERGEABLE" });
        r.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        r
    };
    let mut data = json!({
        "viewer": { "login": "aku" },
        "counts": { "pulls": { "totalCount": 2 }, "merged": { "totalCount": 34 }, "issues": { "totalCount": 7 }, "closed": { "totalCount": 58 } },
        "repository": { "rows": { "nodes": [
            row(128, json!({ "author": { "login": "rani" }, "viewerLatestReviewRequest": { "id": "x" }, "reviewDecision": "REVIEW_REQUIRED", "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] } })),
            row(127, json!({ "viewerDidAuthor": true, "mergeable": "UNKNOWN", "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "FAILURE" } } }] } })),
        ] } },
    });
    assert!(shape::unknown_merge(&data));
    let list = shape::list(&data);
    let (first, second) = (&list["items"][0], &list["items"][1]);
    assert_eq!((&first["asked"], &first["review"], &first["checks"], &first["conflicts"], &first["talk"]), (&json!(true), &json!("needed"), &json!("pass"), &json!(false), &json!(4)));
    assert_eq!((&second["mine"], &second["asked"], &second["checks"], &second["conflicts"], &second["author"]), (&json!(true), &json!(false), &json!("fail"), &json!(null), &json!("ghost")));
    assert_eq!(list["counts"], json!({ "pulls": 2, "merged": 34, "issues": 7, "closed": 58 }));

    // Search has its rows at the top, issues have no checks.
    data["rows"] = json!({ "nodes": [{ "__typename": "Issue", "number": 131, "title": "i", "state": "CLOSED", "comments": { "totalCount": 3 }, "assignees": { "nodes": [{ "login": "aku" }] } }, {}] });
    let found = shape::list(&data);
    assert_eq!(found["items"].as_array().unwrap().len(), 1);
    assert_eq!((&found["items"][0]["assigned"], &found["items"][0]["talk"], &found["items"][0]["state"]), (&json!(true), &json!(3), &json!("closed")));
}

#[test]
fn a_pull_request_with_its_checks_reviews_and_threads() {
    let said = |id: u64| json!({ "databaseId": id, "body": "halo", "createdAt": "2026-12-28T04:30:00Z", "diffHunk": "@@ -1 +1 @@\n+a", "viewerDidAuthor": true, "author": { "login": "aku" } });
    let data = json!({ "viewer": { "login": "aku" }, "repository": {
        "viewerPermission": "WRITE", "mergeCommitAllowed": true, "squashMergeAllowed": false, "rebaseMergeAllowed": true,
        "pullRequest": {
            "number": 128, "state": "OPEN", "mergeable": "CONFLICTING", "mergeStateStatus": "BLOCKED", "headRefOid": SHA,
            "last": { "nodes": [{ "commit": { "statusCheckRollup": { "contexts": { "nodes": [
                { "__typename": "CheckRun", "name": "tes", "status": "COMPLETED", "conclusion": "SUCCESS" },
                { "__typename": "CheckRun", "name": "lint", "status": "IN_PROGRESS", "conclusion": null },
                { "__typename": "StatusContext", "context": "deploy", "state": "ERROR" },
            ] } } } }] },
            "commits": { "totalCount": 1, "nodes": [{ "commit": { "oid": SHA, "messageHeadline": "Tolak", "author": { "name": "Rani", "user": null } } }] },
            "comments": { "nodes": [said(1)] },
            "reviews": { "nodes": [{ "state": "COMMENTED", "body": "" }, { "state": "APPROVED", "body": "", "submittedAt": "x" }, { "state": "PENDING", "body": "draf" }] },
            "reviewThreads": { "nodes": [{ "id": "T1", "path": "a.ts", "line": 43, "diffSide": "RIGHT", "isResolved": false, "comments": { "nodes": [said(7), said(8)] } }, { "id": "T2", "comments": { "nodes": [] } }] },
        } } });
    let pr = shape::pull(&data).unwrap()["pr"].clone();
    assert_eq!(pr["checks"], json!({ "pass": 1, "wait": 1, "failed": ["deploy"] }));
    assert_eq!((&pr["ways"], &pr["conflicts"], &pr["blocked"]), (&json!(["merge", "rebase"]), &json!(true), &json!(true)));
    assert_eq!(pr["commits"][0]["author"], "Rani");
    assert_eq!(pr["reviews"].as_array().unwrap().len(), 1);
    assert_eq!(pr["reviews"][0]["verdict"], "approved");
    assert_eq!(pr["threads"].as_array().unwrap().len(), 1);
    assert_eq!((&pr["threads"][0]["comments"][1]["id"], &pr["threads"][0]["hunk"]), (&json!(8), &json!("@@ -1 +1 @@\n+a")));

    let mut reader = data.clone();
    reader["repository"]["viewerPermission"] = json!("READ");
    assert_eq!(shape::pull(&reader).unwrap()["pr"]["ways"], json!([]));
    assert!(shape::pull(&json!({ "repository": { "pullRequest": null } })).is_none());
}

#[test]
fn large_changes_are_named_but_not_sent() {
    let big = "x".repeat(119 * 1024);
    let file = |name: &str, patch: &str| json!({ "filename": name, "status": "modified", "additions": 1, "deletions": 0, "changes": 1, "patch": patch });
    let list = json!([file("1", &big), file("2", &big), file("3", &big), file("4", &big), file("5", "@@ -1 +1 @@"), { "filename": "logo.png", "status": "added", "changes": 0 }]);
    let sent = shape::files(&list);
    let large: Vec<bool> = sent["items"].as_array().unwrap().iter().map(|f| f["large"].as_bool().unwrap()).collect();
    assert_eq!(large, [false, false, false, true, false, false]);
    assert_eq!(sent["items"][3]["patch"], "");
}

#[test]
fn errors_say_what_to_do() {
    assert!(said("To get started with GitHub CLI, please run:  gh auth login").contains("gh auth login"));
    assert!(said("no git remotes found").contains("tidak ada di GitHub"));
    assert_eq!(said("gh: Can not approve your own pull request (HTTP 422)\nmore"), "Can not approve your own pull request (HTTP 422)");
}

/// Reads this very repository on GitHub, writes nothing:
/// cargo test github_live -- --ignored --nocapture
#[test]
#[ignore]
fn github_live() {
    let root = std::env::current_dir().unwrap().ancestors().nth(2).unwrap().to_path_buf();
    let repo = Repo::of(&root).unwrap();
    let merged = repo.list(&json!({ "kind": "pr", "state": "closed" })).unwrap();
    println!("{} pull requests, {} bytes, {}", merged["items"].as_array().unwrap().len(), merged.to_string().len(), merged["counts"]);
    let open = repo.list(&json!({ "kind": "pr" })).unwrap();
    println!("open: {}", open["items"]);
    println!("issues: {}", repo.list(&json!({ "kind": "issue" })).unwrap()["items"]);
    println!("search: {}", repo.list(&json!({ "kind": "pr", "query": "factory" })).unwrap()["items"].as_array().unwrap().len());
    let number = merged["items"][0]["number"].as_u64().unwrap();
    let mut pr = repo.pull(number).unwrap()["pr"].take();
    let commit = pr["commits"][0]["sha"].clone();
    pr["text"] = json!("…");
    println!("{pr}");
    for asked in [json!({ "number": number }), json!({ "sha": commit })] {
        let files = repo.files(&asked).unwrap();
        println!("{} files, {} bytes", files["items"].as_array().unwrap().len(), files.to_string().len());
    }
}
