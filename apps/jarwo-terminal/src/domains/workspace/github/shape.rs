//! GitHub's answers in the few fields the phone shows.

use serde_json::{json, Value};

/// A patch longer than this is not sent, nor what is left over once all of
/// them together reach `PATCHES`: no phone page reads that.
const PATCH: usize = 120 * 1024;
const PATCHES: usize = 400 * 1024;

fn nodes(v: &Value) -> impl Iterator<Item = &Value> {
    v["nodes"].as_array().into_iter().flatten()
}

/// The account, or "ghost" as GitHub shows a deleted one.
fn author(v: &Value) -> &str {
    v["author"]["login"].as_str().unwrap_or("ghost")
}

fn lower(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_lowercase()
}

/// "approved", "changes", "needed", or "" when the repository asks for none.
fn decision(v: &Value) -> &'static str {
    match v["reviewDecision"].as_str() {
        Some("APPROVED") => "approved",
        Some("CHANGES_REQUESTED") => "changes",
        Some("REVIEW_REQUIRED") => "needed",
        _ => "",
    }
}

/// None: GitHub has not worked it out yet.
fn conflicts(v: &Value) -> Option<bool> {
    match v["mergeable"].as_str() {
        Some("MERGEABLE") => Some(false),
        Some("CONFLICTING") => Some(true),
        _ => None,
    }
}

fn rows(data: &Value) -> &Value {
    if data["rows"].is_object() { &data["rows"] } else { &data["repository"]["rows"] }
}

pub fn unknown_merge(data: &Value) -> bool {
    nodes(rows(data)).any(|r| r["state"] == "OPEN" && r["mergeable"] == "UNKNOWN")
}

pub fn list(data: &Value) -> Value {
    let me = data["viewer"]["login"].as_str().unwrap_or_default();
    let items: Vec<Value> = nodes(rows(data))
        .filter(|r| r["number"].is_u64())
        .map(|r| {
            let mut item = json!({
                "number": r["number"], "title": r["title"], "state": lower(&r["state"]),
                "author": author(r), "mine": r["viewerDidAuthor"], "updated": r["updatedAt"],
            });
            if r["__typename"] == "PullRequest" {
                item["talk"] = r["totalCommentsCount"].clone();
                item["draft"] = r["isDraft"].clone();
                item["asked"] = json!(r["viewerLatestReviewRequest"].is_object());
                item["review"] = json!(decision(r));
                item["conflicts"] = json!(conflicts(r));
                item["checks"] = json!(match nodes(&r["commits"]).next().and_then(|c| c["commit"]["statusCheckRollup"]["state"].as_str()) {
                    Some("SUCCESS") => "pass",
                    Some("FAILURE" | "ERROR") => "fail",
                    Some(_) => "wait",
                    None => "",
                });
            } else {
                item["talk"] = r["comments"]["totalCount"].clone();
                item["assigned"] = json!(nodes(&r["assignees"]).any(|a| a["login"] == me));
            }
            item
        })
        .collect();
    let count = |key: &str| data["counts"][key]["totalCount"].clone();
    json!({
        "me": me, "items": items,
        "counts": { "pulls": count("pulls"), "merged": count("merged"), "issues": count("issues"), "closed": count("closed") },
    })
}

fn comment(c: &Value) -> Value {
    json!({ "id": c["databaseId"], "author": author(c), "mine": c["viewerDidAuthor"], "text": c["body"], "at": c["createdAt"] })
}

/// The checks of the newest commit, counted; the names of those that failed.
fn checks(pull: &Value) -> Value {
    let (mut pass, mut wait, mut failed) = (0, 0, Vec::new());
    for c in nodes(&pull["last"]).flat_map(|c| nodes(&c["commit"]["statusCheckRollup"]["contexts"])) {
        let (name, result) = if c["__typename"] == "CheckRun" { (&c["name"], &c["conclusion"]) } else { (&c["context"], &c["state"]) };
        match result.as_str() {
            Some("SUCCESS" | "NEUTRAL" | "SKIPPED") => pass += 1,
            None | Some("" | "PENDING" | "EXPECTED") => wait += 1,
            Some(_) => failed.push(name.clone()),
        }
    }
    json!({ "pass": pass, "wait": wait, "failed": failed })
}

pub fn pull(data: &Value) -> Option<Value> {
    let repo = &data["repository"];
    let p = &repo["pullRequest"];
    p["number"].as_u64()?;
    let writes = matches!(repo["viewerPermission"].as_str(), Some("ADMIN" | "MAINTAIN" | "WRITE"));
    let ways: Vec<&str> = [("merge", "mergeCommitAllowed"), ("squash", "squashMergeAllowed"), ("rebase", "rebaseMergeAllowed")].into_iter().filter(|(_, key)| repo[*key] == true).map(|(way, _)| way).collect();
    let commits: Vec<Value> = nodes(&p["commits"])
        .map(|n| {
            let c = &n["commit"];
            let who = c["author"]["user"]["login"].as_str().or(c["author"]["name"].as_str()).unwrap_or("ghost");
            json!({ "sha": c["oid"], "title": c["messageHeadline"], "author": who, "at": c["committedDate"], "add": c["additions"], "del": c["deletions"] })
        })
        .collect();
    let threads: Vec<Value> = nodes(&p["reviewThreads"])
        .filter_map(|t| {
            let first = nodes(&t["comments"]).next()?;
            Some(json!({
                "id": t["id"], "path": t["path"], "line": t["line"], "old": t["diffSide"] == "LEFT",
                "solved": t["isResolved"], "outdated": t["isOutdated"], "can_solve": t["viewerCanResolve"],
                "hunk": first["diffHunk"], "at": first["createdAt"],
                "comments": nodes(&t["comments"]).map(comment).collect::<Vec<_>>(),
            }))
        })
        .collect();
    // A review with nothing said is only the envelope of its line comments.
    let reviews: Vec<Value> = nodes(&p["reviews"])
        .filter_map(|r| {
            let verdict = match r["state"].as_str()? {
                "APPROVED" => "approved",
                "CHANGES_REQUESTED" => "changes",
                "COMMENTED" if r["body"].as_str().is_some_and(|b| !b.trim().is_empty()) => "comment",
                _ => return None,
            };
            let mut review = comment(r);
            review["at"] = r["submittedAt"].clone();
            review["verdict"] = json!(verdict);
            Some(review)
        })
        .collect();
    Some(json!({
        "me": data["viewer"]["login"],
        "pr": {
            "number": p["number"], "title": p["title"], "text": p["body"], "url": p["url"], "state": lower(&p["state"]), "draft": p["isDraft"],
            "author": author(p), "mine": p["viewerDidAuthor"], "at": p["createdAt"],
            "base": p["baseRefName"], "head": p["headRefName"], "sha": p["headRefOid"],
            "asked": p["viewerLatestReviewRequest"].is_object(), "review": decision(p), "checks": checks(p),
            "conflicts": conflicts(p), "blocked": p["mergeStateStatus"] == "BLOCKED", "ways": if writes { ways } else { Vec::new() },
            "files": p["changedFiles"], "commits_total": p["commits"]["totalCount"], "commits": commits,
            "comments": nodes(&p["comments"]).map(comment).collect::<Vec<_>>(), "reviews": reviews, "threads": threads,
        },
    }))
}

pub fn issue(data: &Value) -> Option<Value> {
    let i = &data["repository"]["issue"];
    i["number"].as_u64()?;
    Some(json!({
        "me": data["viewer"]["login"],
        "issue": {
            "number": i["number"], "title": i["title"], "text": i["body"], "url": i["url"], "state": lower(&i["state"]),
            "author": author(i), "mine": i["viewerDidAuthor"], "at": i["createdAt"],
            "labels": nodes(&i["labels"]).map(|l| l["name"].clone()).collect::<Vec<_>>(),
            "comments": nodes(&i["comments"]).map(comment).collect::<Vec<_>>(),
        },
    }))
}

pub fn files(list: &Value) -> Value {
    let mut left = PATCHES;
    let items: Vec<Value> = list
        .as_array()
        .into_iter()
        .flatten()
        .map(|f| {
            let patch = f["patch"].as_str().unwrap_or_default();
            let sent = patch.len() <= PATCH.min(left);
            if sent {
                left -= patch.len();
            }
            json!({
                "path": f["filename"], "was": f["previous_filename"], "status": f["status"], "add": f["additions"], "del": f["deletions"],
                "patch": if sent { patch } else { "" },
                // GitHub leaves the patch out of a very large file itself.
                "large": !sent || patch.is_empty() && f["changes"].as_u64().unwrap_or(0) > 0,
            })
        })
        .collect();
    json!({ "items": items })
}
