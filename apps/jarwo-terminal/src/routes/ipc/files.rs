//! Kode (the IDE): the files of a workspace.

use serde_json::Value;

use super::{root, Routed};
use crate::domains::workspace::ide_files;
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "file_read" | "file_stat" | "dir_create" | "file_write" | "file_head" | "file_list" | "file_search" | "file_bytes_read" | "file_bytes_write" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    let root = root(p)?;
    match method {
        "file_read" => to_value(ide_files::read(&root, &arg::<String>(p, "path")?)?),
        "file_stat" => to_value(ide_files::stat(&root, &arg::<String>(p, "path")?)?),
        "dir_create" => ide_files::create_dir(&root, &arg::<String>(p, "path")?).map(|_| Value::Null),
        "file_write" => {
            let fingerprint = ide_files::write(
                &root,
                &arg::<String>(p, "path")?,
                &arg::<String>(p, "text")?,
                &arg::<String>(p, "base").unwrap_or_default(),
                &arg::<String>(p, "eol").unwrap_or_else(|_| "lf".into()),
                arg::<bool>(p, "bom").unwrap_or(false),
                arg::<bool>(p, "force").unwrap_or(false),
            )?;
            to_value(fingerprint)
        }
        "file_bytes_read" => {
            let (data, fingerprint) = ide_files::read_bytes(&root, &arg::<String>(p, "path")?)?;
            Ok(serde_json::json!({ "data": data, "fingerprint": fingerprint }))
        }
        "file_bytes_write" => to_value(ide_files::write_bytes(&root, arg(p, "path")?, arg(p, "data")?, arg(p, "base")?, arg(p, "force").unwrap_or(false))?),
        "file_head" => to_value(ide_files::head(&root, &arg::<String>(p, "path")?)?),
        "file_list" => to_value(ide_files::list(&root)),
        "file_search" => to_value(ide_files::search(&root, &arg::<String>(p, "query")?)),
        _ => unreachable!("routed above"),
    }
}
