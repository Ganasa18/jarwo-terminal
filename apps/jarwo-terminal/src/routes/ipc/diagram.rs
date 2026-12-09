//! Diagram: the diagrams of a workspace, their export as Mermaid + PNG, and
//! the window's answer to an agent's diagram tool.

use serde_json::{json, Value};

use super::{root, Routed};
use crate::domains::diagram;
use crate::domains::workspace::docs::{self, DIAGRAM};
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "diagrams" | "diagram_load" | "diagram_save" | "diagram_export" | "diagram_remove" | "diagram_reply" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    if method == "diagram_reply" {
        return diagram::reply(arg::<u64>(p, "id")?, arg::<Value>(p, "answer")?).map(|_| Value::Null);
    }
    let root = root(p)?;
    match method {
        "diagrams" => to_value(docs::list(&root, &DIAGRAM)),
        "diagram_load" => docs::load(&root, &DIAGRAM, &arg::<String>(p, "name")?),
        "diagram_save" => {
            docs::save(&root, &DIAGRAM, &arg::<String>(p, "name")?, &arg::<Value>(p, "diagram")?)?;
            Ok(Value::Null)
        }
        "diagram_export" => {
            let (md, png) = docs::export_diagram(&root, &arg::<String>(p, "name")?, &arg::<String>(p, "mermaid")?, &arg::<String>(p, "png").unwrap_or_default())?;
            to_value(json!({ "mermaid": md, "png": png }))
        }
        "diagram_remove" => {
            docs::remove(&root, &DIAGRAM, &arg::<String>(p, "name")?)?;
            Ok(Value::Null)
        }
        _ => unreachable!("routed above"),
    }
}
