//! Desain: the designs of a workspace (load, save, put away, restore, rename,
//! duplicate), the canvas tools' replies, screenshots for the Chat view, the
//! Chat cards' pictures (save, and "Simpan PNG" to Downloads) and exports.

use std::path::Path;

use serde_json::{json, Value};

use super::{root, Routed};
use crate::domains::design::{draw_tool, tool};
use crate::domains::pipeline;
use crate::domains::workspace::docs::{self, DESIGN};
use crate::domains::workspace::previews;
use crate::helpers::params::{arg, to_value};
use crate::routes::ws::transcript;

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "designs" | "design_doc_load" | "design_doc_save" | "design_doc_remove" | "design_overview" | "design_archived" | "design_restore" | "design_rename" | "design_duplicate"
        | "design_write_export" | "preview_save" => Some(in_workspace(method, p)),
        "design_export_open" | "design_export_reveal" | "draw_reply" | "shot" | "chat_image" | "chat_image_save" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "design_export_open" => draw_tool::open_page(Path::new(&arg::<String>(p, "dir")?), &arg::<String>(p, "file")?).map(|_| Value::Null),
        "design_export_reveal" => draw_tool::reveal_folder(Path::new(&arg::<String>(p, "dir")?)).map(|_| Value::Null),
        "draw_reply" => draw_tool::reply(arg::<u64>(p, "id")?, arg::<Value>(p, "answer")?).map(|_| Value::Null),
        "shot" => to_value(json!({ "data": tool::shot(&arg::<String>(p, "path")?)? })),
        "chat_image" => transcript::desktop_image(arg(p, "id")?, arg(p, "path")?),
        "chat_image_save" => transcript::save_desktop_image(arg(p, "id")?, arg(p, "path")?, arg(p, "name")?).map(Value::String),
        _ => unreachable!("routed above"),
    }
}

fn in_workspace(method: &str, p: &Value) -> Result<Value, String> {
    let root = root(p)?;
    match method {
        "designs" => to_value(docs::list(&root, &DESIGN)),
        "design_doc_load" => docs::load(&root, &DESIGN, &arg::<String>(p, "name")?),
        "design_doc_save" => {
            docs::save(&root, &DESIGN, &arg::<String>(p, "name")?, &arg::<Value>(p, "doc")?)?;
            Ok(Value::Null)
        }
        // Put away, not deleted: back with design_restore.
        "design_doc_remove" => to_value(docs::archive(&root, &DESIGN, &arg::<String>(p, "name")?)?),
        "design_overview" => to_value(pipeline::designs(&root)),
        "design_archived" => to_value(docs::archived(&root, &DESIGN)),
        "design_restore" => to_value(docs::restore(&root, &DESIGN, &arg::<String>(p, "id")?)?),
        "design_rename" => {
            pipeline::rename_design(&root, &arg::<String>(p, "from")?, &arg::<String>(p, "to")?)?;
            Ok(Value::Null)
        }
        "design_duplicate" => to_value(docs::duplicate(&root, &DESIGN, &arg::<String>(p, "name")?)?),
        // A Chat card's picture (a diagram or a spec page) the window drew.
        "preview_save" => previews::save(&root, &arg::<String>(p, "stem")?, &arg::<String>(p, "png")?).map(Value::String),
        "design_write_export" => draw_tool::write_export(&root, &arg::<String>(p, "dest").unwrap_or_default(), &arg::<String>(p, "name")?, &arg::<Vec<draw_tool::ExportFile>>(p, "files")?),
        _ => unreachable!("routed above"),
    }
}

/// A design's screen for an agent: written beside the design and captured
/// as a PNG (headless Edge). Async: the capture must not hold a thread.
pub async fn present(p: &Value) -> Result<Value, String> {
    let root = root(p)?;
    let (file, _) = draw_tool::present_page(&root, &arg::<String>(p, "design")?, &arg::<String>(p, "html")?, arg::<u64>(p, "width")? as u32, arg::<bool>(p, "dark").unwrap_or(false)).await?;
    Ok(Value::String(file))
}
