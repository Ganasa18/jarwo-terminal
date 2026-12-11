//! Pictures a design takes from outside (owner 2026-11-08: "nomor 1 dan 4 oke"), fetched here
//! rather than in the window (its CSP allows no outside images) and given back as data URLs:
//! - 3D objects: Microsoft Fluent Emoji 3D (MIT), pinned to one commit of the repo, from
//!   raw.githubusercontent.com with jsDelivr as the second way.
//! - Photos: Openverse (CC licences, no key), searched for commercial use and modification, the
//!   picture through Openverse's own proxy. The licence and author go back with each result.
//!
//! Only these hosts, only pictures, at most 4 MB, kept in `asset-cache/` under the Buddy folder
//! so a design opened again does not fetch again. Nothing about the owner goes out but the
//! words of a photo search.

use std::path::PathBuf;
use std::time::Duration;

use base64::Engine;
use serde_json::{json, Value};

const OBJECTS_COMMIT: &str = "1ffb34c752ecf5d402f04cfb4b392c77f57c54bc";
const MAX_PICTURE: usize = 4 * 1024 * 1024;
const MAX_QUERY: usize = 100;
const PHOTOS_PER_SEARCH: usize = 8;
const TIMEOUT: Duration = Duration::from_secs(20);
const USER_AGENT: &str = concat!("jarwo-buddy/", env!("CARGO_PKG_VERSION"), " (design assets)");

fn cache_dir() -> Result<PathBuf, String> {
    crate::infra::platform::buddy_dir().map(|d| d.join("asset-cache")).ok_or_else(|| "folder data tidak ditemukan".into())
}

fn client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder().user_agent(USER_AGENT).connect_timeout(Duration::from_secs(6)).timeout(TIMEOUT).build().map_err(|e| e.to_string())
}

/// FNV-1a: a cache file name for what was asked.
fn key(text: &str) -> String {
    let hash = text.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x100000001b3));
    format!("{hash:016x}")
}

/// A picture's type from its first bytes; anything else is refused.
fn picture_type(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

fn data_url(bytes: &[u8]) -> Result<String, String> {
    let mime = picture_type(bytes).ok_or("not a picture")?;
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// One picture from a URL this module built: from the cache, or fetched and kept.
pub fn picture(urls: &[String], cache: &str) -> Result<String, String> {
    let dir = cache_dir()?;
    let file = dir.join(key(cache));
    if let Ok(bytes) = std::fs::read(&file) {
        if let Ok(url) = data_url(&bytes) {
            return Ok(url);
        }
    }
    let client = client()?;
    let mut last = String::from("no source");
    for url in urls {
        match client.get(url).send().and_then(|r| r.error_for_status()) {
            Ok(r) => {
                let bytes = r.bytes().map_err(|e| e.to_string())?;
                if bytes.len() > MAX_PICTURE {
                    last = "the picture is larger than 4 MB".into();
                    continue;
                }
                let url = data_url(&bytes)?;
                if std::fs::create_dir_all(&dir).is_ok() {
                    let _ = std::fs::write(&file, &bytes);
                }
                return Ok(url);
            }
            Err(e) => last = e.to_string(),
        }
    }
    Err(format!("could not fetch the picture: {last}"))
}

/// A Fluent Emoji 3D file path as the index gives it ("Hot beverage/3D/hot_beverage_3d.png").
fn object_path_ok(path: &str) -> bool {
    let Some((folder, rest)) = path.split_once('/') else { return false };
    let folder_ok = !folder.is_empty() && folder.len() <= 80 && folder.chars().all(|c| c.is_ascii_alphanumeric() || " -_'().,&!".contains(c));
    let rest_ok = (rest.starts_with("3D/") || rest.starts_with("Default/3D/")) && (rest.ends_with("_3d.png") || rest.ends_with("_3d_default.png")) && rest.chars().all(|c| c.is_ascii_alphanumeric() || "/_-.".contains(c));
    folder_ok && rest_ok && !path.contains("..")
}

/// Path segments for a URL: spaces and the few signs in folder names percent-encoded.
fn encode_path(path: &str) -> String {
    path.chars().map(|c| match c {
        c if c.is_ascii_alphanumeric() || "/-_.".contains(c) => c.to_string(),
        c => format!("%{:02X}", c as u32),
    }).collect()
}

pub fn object(path: &str) -> Result<String, String> {
    if !object_path_ok(path) {
        return Err("not a 3D object path".into());
    }
    let p = encode_path(path);
    let urls = [
        format!("https://raw.githubusercontent.com/microsoft/fluentui-emoji/{OBJECTS_COMMIT}/assets/{p}"),
        format!("https://cdn.jsdelivr.net/gh/microsoft/fluentui-emoji@{OBJECTS_COMMIT}/assets/{p}"),
    ];
    picture(&urls, &format!("object:{path}"))
}

/// Photos for words, licensed for commercial use and changes, with who made them and how to credit.
pub fn photos(query: &str) -> Result<Value, String> {
    let q = query.trim();
    if q.is_empty() || q.chars().count() > MAX_QUERY {
        return Err(format!("a photo search is 1 to {MAX_QUERY} characters"));
    }
    let size = PHOTOS_PER_SEARCH.to_string();
    let url = format!("https://api.openverse.org/v1/images/?q={}&license_type=commercial%2Cmodification&category=photograph&page_size={size}&mature=false", encode_query(q));
    let r: Value = client()?
        .get(url)
        .send()
        .and_then(|r| r.error_for_status())
        .and_then(|r| r.text())
        .map_err(|e| format!("photo search failed: {e}"))
        .and_then(|t| serde_json::from_str(&t).map_err(|e| e.to_string()))?;
    let list = r["results"].as_array().cloned().unwrap_or_default();
    Ok(Value::Array(list.iter().filter(|x| photo_id_ok(x["id"].as_str().unwrap_or_default())).map(|x| json!({
        "id": x["id"],
        "title": x["title"],
        "creator": x["creator"],
        "license": x["license"],
        "license_version": x["license_version"],
        "license_url": x["license_url"],
        "landing": x["foreign_landing_url"],
        "width": x["width"],
        "height": x["height"],
        "tags": x["tags"].as_array().map(|t| t.iter().filter_map(|t| t["name"].as_str()).take(20).map(Value::from).collect::<Vec<_>>()).unwrap_or_default(),
    })).collect()))
}

/// A query value: letters and digits as they are, everything else percent-encoded (UTF-8).
fn encode_query(q: &str) -> String {
    q.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

fn photo_id_ok(id: &str) -> bool {
    id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// One photo by its Openverse id, at full size through Openverse's proxy.
pub fn photo(id: &str) -> Result<String, String> {
    if !photo_id_ok(id) {
        return Err("not an Openverse photo id".into());
    }
    picture(&[format!("https://api.openverse.org/v1/images/{id}/thumb/?full_size=true")], &format!("photo:{id}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_object_paths_and_photo_ids_go_into_urls() {
        assert!(object_path_ok("Hot beverage/3D/hot_beverage_3d.png"));
        assert!(object_path_ok("Person running/Default/3D/person_running_3d_default.png"));
        assert!(!object_path_ok("../../etc/3D/x_3d.png"));
        assert!(!object_path_ok("Pizza/3D/pizza.svg"));
        assert!(!object_path_ok("Pizza/Color/pizza_color.png"));
        assert_eq!(encode_path("Hot beverage/3D/hot_beverage_3d.png"), "Hot%20beverage/3D/hot_beverage_3d.png");
        assert!(photo_id_ok("de441509-2e6d-425a-8fe9-042c9847ce81"));
        assert!(!photo_id_ok("de441509/../x"));
        assert_eq!(picture_type(b"\x89PNG\r\n\x1a\nrest"), Some("image/png"));
        assert_eq!(picture_type(b"<html>"), None);
        assert_eq!(encode_query("latte art & kopi"), "latte%20art%20%26%20kopi");
    }
}
