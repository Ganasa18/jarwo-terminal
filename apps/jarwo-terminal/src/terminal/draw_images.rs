//! Pictures an agent names by path (`src="assets/hero.jpg"` in markup, or
//! `"src": …` in a set) are read from the workspace here and put next to the
//! path as a data URL before the request reaches the window: an agent cannot
//! write base64, and the window cannot read the disk. Only files inside the
//! workspace, only pictures, only up to a size.

use std::path::{Component, Path};

use base64::Engine;
use serde_json::Value;

const MAX_PICTURE: u64 = 6 * 1024 * 1024;

fn mime(path: &str) -> Option<&'static str> {
    let ext = path.rsplit('.').next()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        _ => return None,
    })
}

/// The picture at `rel` inside `root` as a data URL; None when it is not one.
pub fn data_url(root: &Path, rel: &str) -> Result<Option<String>, String> {
    let rel = rel.trim().trim_start_matches("./");
    if rel.starts_with("picked/") || rel.contains("://") || rel.starts_with("data:") {
        return Ok(None);
    }
    let Some(kind) = mime(rel) else { return Ok(None) };
    let p = Path::new(rel);
    if p.is_absolute() || !p.components().all(|c| matches!(c, Component::Normal(_))) {
        return Err(format!("src=\"{rel}\": use a path inside the workspace"));
    }
    let file = root.join(p);
    let Ok(meta) = std::fs::metadata(&file) else { return Err(format!("src=\"{rel}\": no such file in the workspace")) };
    if meta.len() > MAX_PICTURE {
        return Err(format!("src=\"{rel}\": larger than 6 MB; use a smaller picture"));
    }
    let bytes = std::fs::read(&file).map_err(|e| format!("src=\"{rel}\": {e}"))?;
    Ok(Some(format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))))
}

/// `src="path"` in a markup string gains `image="data:…"` right after it.
fn inline_markup(root: &Path, text: &str) -> Result<String, String> {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find("src=") {
        let (before, after) = rest.split_at(at);
        out.push_str(before);
        let quote = after[4..].chars().next();
        let Some(q) = quote.filter(|c| *c == '"' || *c == '\'') else {
            out.push_str("src=");
            rest = &after[4..];
            continue;
        };
        let body = &after[5..];
        let Some(end) = body.find(q) else {
            out.push_str(after);
            rest = "";
            break;
        };
        let path = &body[..end];
        out.push_str(&after[..5 + end + 1]);
        if let Some(url) = data_url(root, path)? {
            out.push_str(&format!(" image={q}{url}{q}"));
        }
        rest = &body[end + 1..];
    }
    out.push_str(rest);
    Ok(out)
}

/// Every string of a kanvas_tulis request, and every `"src"` of a set.
pub fn inline(root: &Path, v: &mut Value) -> Result<(), String> {
    match v {
        Value::String(s) if s.contains("src=") => *s = inline_markup(root, s)?,
        Value::Array(list) => {
            for x in list {
                inline(root, x)?;
            }
        }
        Value::Object(map) => {
            if let Some(src) = map.get("src").and_then(Value::as_str).map(str::to_string) {
                if let Some(url) = data_url(root, &src)? {
                    map.insert("image".into(), Value::String(url));
                }
            }
            for (_, x) in map.iter_mut() {
                inline(root, x)?;
            }
        }
        _ => {}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_path_in_markup_gets_its_picture() {
        let dir = std::env::temp_dir().join(format!("jarwo-images-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        std::fs::write(dir.join("assets/a.png"), b"\x89PNG").unwrap();
        let mut v = json!({ "ops": [{ "op": "screen", "markup": "<Image src=\"assets/a.png\" w=\"10\"/>" }, { "op": "set", "props": { "src": "assets/a.png" } }] });
        inline(&dir, &mut v).unwrap();
        let markup = v["ops"][0]["markup"].as_str().unwrap();
        assert!(markup.contains("src=\"assets/a.png\" image=\"data:image/png;base64,iVBORw==\""), "{markup}");
        assert!(v["ops"][1]["props"]["image"].as_str().unwrap().starts_with("data:image/png"));
        assert!(inline(&dir, &mut json!("<Image src=\"../secret.png\"/>")).is_err());
        assert!(inline(&dir, &mut json!("<Image src=\"assets/none.png\"/>")).is_err());
        let mut picked = json!("<Image src=\"picked/1a2b3c4d\"/>");
        inline(&dir, &mut picked).unwrap();
        assert_eq!(picked, json!("<Image src=\"picked/1a2b3c4d\"/>"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
