//! Spec: the blueprints of a workspace and the interview the writer agent
//! holds with the owner.

use serde_json::Value;

use super::{root, Routed};
use crate::domains::spec;
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "spec_list" | "spec_open" | "spec_create" | "spec_delete" | "spec_doc" | "spec_answer" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    if method == "spec_answer" {
        return spec::answer(arg::<u64>(p, "id")?, &arg::<String>(p, "answer")?).map(|_| Value::Null);
    }
    let root = root(p)?;
    match method {
        "spec_list" => to_value(spec::list(&root)),
        "spec_open" => spec::open(&root, &arg::<String>(p, "name")?),
        // A project that already exists: no interview; the agent reads the repo.
        "spec_create" if arg::<bool>(p, "existing").unwrap_or(false) => {
            let name = arg::<String>(p, "name")?;
            let flows = arg::<bool>(p, "flows").unwrap_or(false);
            let mut opened = spec::create_existing(&root, &name, &arg::<String>(p, "session").unwrap_or_default())?;
            crate::domains::pipeline::stages_set(&root, &name, flows, arg::<bool>(p, "design").unwrap_or(false), "")?;
            opened["kickoff"] = Value::String(spec::kickoff_existing(name.trim(), opened["dir"].as_str().unwrap_or_default(), flows));
            Ok(opened)
        }
        "spec_create" => {
            let (name, description, platform) = (arg::<String>(p, "name")?, arg::<String>(p, "description")?, arg::<String>(p, "platform").unwrap_or_default());
            let mut opened = spec::create_for_platform(&root, &name, &description, &arg::<String>(p, "session").unwrap_or_default(), &platform)?;
            // The writer's task: the same text a blueprint started from the phone gets.
            opened["kickoff"] = Value::String(spec::kickoff(name.trim(), description.trim(), opened["dir"].as_str().unwrap_or_default(), &platform));
            Ok(opened)
        }
        "spec_delete" => spec::archive(&root, &arg::<String>(p, "name")?),
        "spec_doc" => to_value(spec::doc(&root, &arg::<String>(p, "name")?, &arg::<String>(p, "file")?)?),
        _ => unreachable!("routed above"),
    }
}
