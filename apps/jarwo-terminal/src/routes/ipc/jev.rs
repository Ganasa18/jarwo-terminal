//! Jev (a second model that settles a vague design choice): its key and
//! limits are set on the Agen page.

use serde_json::Value;

use super::Routed;
use crate::domains::jev;
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "jev_status" | "jev_save_key" | "jev_remove" | "jev_test" | "jev_set_cap" | "jev_set_use" | "jev_set_url" | "jev_decide" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "jev_status" => to_value(jev::status()),
        "jev_save_key" => to_value(jev::save_key(&arg::<String>(p, "key")?)?),
        "jev_remove" => to_value(jev::remove()?),
        "jev_test" => to_value(jev::test()),
        "jev_set_cap" => to_value(jev::set_cap(arg::<u64>(p, "cap")?)?),
        "jev_set_use" => to_value(jev::set_use(arg::<bool>(p, "on")?)?),
        "jev_set_url" => to_value(jev::set_url(&arg::<String>(p, "url")?)?),
        "jev_decide" => Ok(jev::decide(&arg::<String>(p, "question")?, &arg::<serde_json::Map<String, Value>>(p, "choices")?, &arg::<String>(p, "context").unwrap_or_default()).unwrap_or(Value::Null)),
        _ => unreachable!("routed above"),
    }
}
