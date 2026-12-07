//! The owner's workspaces: adding (a parent folder of repos too) or removing
//! one, its explorer tree, git, the
//! import graph of a folder in it, and isolated worktrees (domains/workspace/worktrees.rs).

use std::path::Path;

use serde_json::Value;

use super::{root, Routed};
use crate::domains::workspace::{import_graph, projects, worktrees};
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "workspace_remove" | "workspace_add" | "tree" | "git" | "import_graph" => Some(call(method, p)),
        m if m.starts_with("worktree_") => Some(worktree(m, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "workspace_remove" => to_value(projects::remove(&arg::<String>(p, "path")?)?),
        // After the folder dialog found several repos: a parent folder, each repo alone, or the folder as one.
        "workspace_add" => {
            let path = arg::<String>(p, "path")?;
            let names: Vec<String> = arg(p, "repos").unwrap_or_default();
            let dir = Path::new(&path);
            to_value(match arg::<String>(p, "mode")?.as_str() {
                "parent" => projects::add_parent(dir, &names)?,
                "each" => projects::add_each(dir, &names)?,
                _ => projects::add(dir)?,
            })
        }
        "tree" => to_value(projects::list(Path::new(&arg::<String>(p, "path")?))?),
        "git" => to_value(projects::state(Path::new(&arg::<String>(p, "path")?))),
        "import_graph" => {
            let root = root(p)?;
            let sub: String = arg(p, "folder").unwrap_or_default();
            let dir = root.join(&sub);
            if sub.contains("..") || !dir.is_dir() {
                return Err("folder tidak ada di workspace".into());
            }
            to_value(import_graph::build(&dir))
        }
        _ => unreachable!("routed above"),
    }
}

/// `root` is a listed workspace; `path` a worktree Jarwo made (checked in worktrees.rs).
fn worktree(method: &str, p: &Value) -> Result<Value, String> {
    let path = || arg::<String>(p, "path");
    match method {
        "worktree_plan" => to_value(worktrees::plan(&root(p)?)),
        "worktree_list" => to_value(worktrees::list(&root(p)?)),
        "worktree_create" => to_value(worktrees::create(&root(p)?, &arg::<String>(p, "branch")?, &arg::<String>(p, "base").unwrap_or_default())?),
        "worktree_setup_save" => to_value(worktrees::setup_save(&root(p)?, arg(p, "setup")?)?),
        "worktree_changes" => {
            let path = path()?;
            if !worktrees::is_ours(&path) {
                return Err("Bukan worktree dari Jarwo".into());
            }
            to_value(worktrees::changes(Path::new(&path))?)
        }
        "worktree_diff" => to_value(worktrees::file_diff(&path()?, &arg::<String>(p, "file")?)?),
        "worktree_merge" => to_value(worktrees::merge(&path()?, &arg::<String>(p, "message").unwrap_or_default())?),
        "worktree_pr" => to_value(worktrees::pull_request(&path()?, &arg::<String>(p, "title").unwrap_or_default())?),
        "worktree_remove" => to_value(worktrees::remove(&path()?)?),
        _ => Err(format!("unknown method {method}")),
    }
}
