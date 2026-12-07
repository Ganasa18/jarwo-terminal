//! The canvas's reference library, pictures from outside (Fluent 3D objects,
//! Openverse photos) and pictures attached for an agent.

use serde_json::Value;

use super::{root, Routed};
use crate::domains::design::{assets, refs};
use crate::domains::workspace::docs;
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "design_refs" | "design_ref_image" | "design_ref_save" | "design_ref_update" | "design_ref_open" | "design_ref_remove" | "design_asset_object" | "design_asset_photos"
        | "design_asset_photo" | "design_attach" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "design_refs" => to_value(refs::list()?),
        "design_ref_image" => to_value(refs::image(&arg::<String>(p, "id")?)?),
        "design_ref_save" => refs::save(arg::<refs::SaveItem>(p, "item")?),
        "design_ref_update" => to_value(refs::update(&arg::<String>(p, "id")?, &arg::<Value>(p, "patch")?)?),
        "design_ref_open" => refs::open_link(&arg::<String>(p, "url")?).map(|_| Value::Null),
        "design_ref_remove" => to_value(refs::remove(&arg::<String>(p, "id")?)?),
        "design_asset_object" => to_value(assets::object(&arg::<String>(p, "path")?)?),
        "design_asset_photos" => assets::photos(&arg::<String>(p, "query")?),
        "design_asset_photo" => to_value(assets::photo(&arg::<String>(p, "id")?)?),
        "design_attach" => to_value(docs::save_attachment(&root(p)?, &arg::<String>(p, "data")?)?),
        _ => unreachable!("routed above"),
    }
}
