//! The owner's workspaces: removing one, its explorer tree, git and the
//! import graph of a folder in it.

use std::path::Path;

use serde_json::Value;

use super::{root, Routed};
use crate::domains::workspace::{import_graph, projects};
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "workspace_remove" | "tree" | "git" | "import_graph" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "workspace_remove" => to_value(projects::remove(&arg::<String>(p, "path")?)?),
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
