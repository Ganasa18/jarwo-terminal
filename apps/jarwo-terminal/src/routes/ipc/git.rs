//! The Git pane and the editor's blame (domains/workspace/git). `path` is a
//! folder inside a listed workspace or a worktree Jarwo made (checked there).

use serde_json::Value;

use super::Routed;
use crate::domains::workspace::git::{self, blame, history, pull_request};
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    method.starts_with("git_").then(|| call(method, p))
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    let path = arg::<String>(p, "path")?;
    let text = |key: &str| arg::<String>(p, key).unwrap_or_default();
    match method {
        "git_status" => to_value(git::status(&path)?),
        "git_diff" => to_value(git::diff(&path, &arg::<String>(p, "file")?, arg(p, "full").unwrap_or(false))?),
        "git_commit" => to_value(git::commit(&path, &arg::<Vec<String>>(p, "files")?, &text("message"), &text("branch"))?),
        "git_push" => to_value(git::push(&path)?),
        "git_pull" => to_value(git::pull(&path)?),
        "git_branches" => to_value(git::branches(&path)?),
        "git_switch" => to_value(git::switch(&path, &arg::<String>(p, "branch")?)?),
        "git_log" => to_value(history::log(&path, arg(p, "all").unwrap_or(true), arg(p, "skip").unwrap_or(0), arg(p, "limit").unwrap_or(300))?),
        "git_show" => to_value(history::show(&path, &arg::<String>(p, "hash")?)?),
        "git_commit_diff" => to_value(history::commit_diff(&path, &arg::<String>(p, "hash")?, &arg::<String>(p, "file")?, arg(p, "full").unwrap_or(false))?),
        "git_cherry_pick" => to_value(history::cherry_pick(&path, &arg::<String>(p, "hash")?)?),
        "git_revert" => to_value(history::revert(&path, &arg::<String>(p, "hash")?)?),
        "git_branch_from" => to_value(history::branch_from(&path, &arg::<String>(p, "hash")?, &arg::<String>(p, "name")?)?),
        "git_pr_info" => to_value(pull_request::info(&path, &text("base"))?),
        "git_pr_create" => to_value(pull_request::create(&path, &arg::<String>(p, "base")?, &text("title"), &text("body"), arg(p, "draft").unwrap_or(false))?),
        "git_pr_open" => to_value(pull_request::open_web(&path)?),
        "git_blame" => to_value(blame::blame(&path, &arg::<String>(p, "file")?)?),
        "git_file_log" => to_value(blame::file_log(&path, &arg::<String>(p, "file")?)?),
        _ => Err(format!("metode tidak dikenal: {method}")),
    }
}
