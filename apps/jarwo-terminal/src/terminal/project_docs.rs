//! Documents a workspace keeps for its owner and agents: diagrams
//! (`.jarwo/diagrams/<name>.diag`) and designs (`.jarwo/designs/<name>.jdsgn`),
//! JSON next to the handoff notes, so they travel with the project and an
//! agent can read them. The views draw and edit; this only lists, reads and
//! writes, by a plain name — and writes what an agent is handed.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

const MAX_BYTES: usize = 1024 * 1024;
/// A design holds every screen of a product.
const MAX_DOC_BYTES: usize = 32 * MAX_BYTES;

pub struct Kind {
    dir: &'static str,
    ext: &'static str,
    word: &'static str,
    /// The JSON shape a file must have to be written.
    valid: fn(&Value) -> bool,
}

pub const DIAGRAM: Kind = Kind { dir: "diagrams", ext: "diag", word: "diagram", valid: |v| v["nodes"].is_array() && v["edges"].is_array() };
pub const DESIGN: Kind = Kind { dir: "designs", ext: "jdsgn", word: "desain", valid: |v| v["screens"].is_array() };

#[derive(Serialize)]
pub struct Entry {
    pub name: String,
    pub modified_ms: u128,
}

fn folder(root: &Path, kind: &Kind) -> PathBuf {
    root.join(".jarwo").join(kind.dir)
}

/// A name the owner typed: letters, digits, space, `-`, `_`; no path.
pub fn valid_name(name: &str) -> bool {
    let name = name.trim();
    !name.is_empty() && name.len() <= 80 && name.chars().all(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_'))
}

fn file(root: &Path, kind: &Kind, name: &str) -> Result<PathBuf, String> {
    if !valid_name(name) {
        return Err(format!("nama {} hanya huruf, angka, spasi, - dan _", kind.word));
    }
    Ok(folder(root, kind).join(format!("{}.{}", name.trim(), kind.ext)))
}

pub fn list(root: &Path, kind: &Kind) -> Vec<Entry> {
    let mut out: Vec<Entry> = std::fs::read_dir(folder(root, kind))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == kind.ext))
        .filter_map(|e| {
            let modified_ms = e.metadata().ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis();
            Some(Entry { name: e.path().file_stem()?.to_string_lossy().to_string(), modified_ms })
        })
        .collect();
    out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    out
}

pub fn load(root: &Path, kind: &Kind, name: &str) -> Result<Value, String> {
    let text = std::fs::read_to_string(file(root, kind, name)?).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| format!("{} rusak: {e}", kind.word))
}

pub fn save(root: &Path, kind: &Kind, name: &str, doc: &Value) -> Result<(), String> {
    let path = file(root, kind, name)?;
    if !(kind.valid)(doc) {
        return Err(format!("bukan {}", kind.word));
    }
    let text = serde_json::to_string_pretty(doc).map_err(|e| e.to_string())?;
    if text.len() > MAX_DOC_BYTES {
        return Err(format!("{} lebih dari 32 MB", kind.word));
    }
    std::fs::create_dir_all(folder(root, kind)).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())
}

pub fn remove(root: &Path, kind: &Kind, name: &str) -> Result<(), String> {
    std::fs::remove_file(file(root, kind, name)?).map_err(|e| e.to_string())
}

/// Where put-away documents wait: `.jarwo/arsip/<dir>/`.
fn archive_folder(root: &Path, kind: &Kind) -> PathBuf {
    root.join(".jarwo").join("arsip").join(kind.dir)
}

fn now_ms() -> u128 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

/// Put away instead of deleted: `<name>~<time>.<ext>` in the archive, with the
/// agent's exported screens folder beside it. The archived file name comes back.
pub fn archive(root: &Path, kind: &Kind, name: &str) -> Result<String, String> {
    let from = file(root, kind, name)?;
    if !from.is_file() {
        return Err(format!("{} \"{}\" tidak ditemukan", kind.word, name.trim()));
    }
    let dir = archive_folder(root, kind);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stem = format!("{}~{}", name.trim(), now_ms());
    std::fs::rename(&from, dir.join(format!("{stem}.{}", kind.ext))).map_err(|e| e.to_string())?;
    let exported = folder(root, kind).join(name.trim());
    if exported.is_dir() {
        // Only a cache of pictures for agents: losing it is not an error.
        let _ = std::fs::rename(&exported, dir.join(&stem));
    }
    Ok(stem)
}

#[derive(Serialize)]
pub struct Archived {
    /// The archived file's stem, `<name>~<time>`: what `restore` takes.
    pub id: String,
    pub name: String,
    pub archived_ms: u128,
}

pub fn archived(root: &Path, kind: &Kind) -> Vec<Archived> {
    let mut out: Vec<Archived> = std::fs::read_dir(archive_folder(root, kind))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == kind.ext))
        .filter_map(|e| {
            let id = e.path().file_stem()?.to_string_lossy().to_string();
            let (name, stamp) = id.rsplit_once('~')?;
            Some(Archived { name: name.to_string(), archived_ms: stamp.parse().ok()?, id })
        })
        .collect();
    out.sort_by(|a, b| b.archived_ms.cmp(&a.archived_ms));
    out
}

/// Back from the archive under its old name; refused when that name is taken.
pub fn restore(root: &Path, kind: &Kind, id: &str) -> Result<String, String> {
    let (name, stamp) = id.rsplit_once('~').ok_or("arsip tidak dikenal")?;
    if !valid_name(name) || stamp.is_empty() || !stamp.chars().all(|c| c.is_ascii_digit()) {
        return Err("arsip tidak dikenal".into());
    }
    let dir = archive_folder(root, kind);
    let from = dir.join(format!("{id}.{}", kind.ext));
    if !from.is_file() {
        return Err("arsip tidak ditemukan".into());
    }
    let to = file(root, kind, name)?;
    if to.exists() {
        return Err(format!("Sudah ada {} bernama \"{name}\". Ganti nama yang itu dulu.", kind.word));
    }
    std::fs::create_dir_all(folder(root, kind)).map_err(|e| e.to_string())?;
    std::fs::rename(&from, &to).map_err(|e| e.to_string())?;
    let exported = dir.join(id);
    if exported.is_dir() {
        let _ = std::fs::rename(&exported, folder(root, kind).join(name));
    }
    Ok(name.to_string())
}

/// A new name for a document (and its exported screens folder).
pub fn rename(root: &Path, kind: &Kind, from: &str, to: &str) -> Result<(), String> {
    let (a, b) = (file(root, kind, from)?, file(root, kind, to)?);
    if from.trim() == to.trim() {
        return Ok(());
    }
    if !a.is_file() {
        return Err(format!("{} \"{}\" tidak ditemukan", kind.word, from.trim()));
    }
    // Windows names are case-blind: only a change of case may land on itself.
    if b.exists() && !from.trim().eq_ignore_ascii_case(to.trim()) {
        return Err(format!("Sudah ada {} bernama \"{}\".", kind.word, to.trim()));
    }
    std::fs::rename(&a, &b).map_err(|e| e.to_string())?;
    let exported = folder(root, kind).join(from.trim());
    if exported.is_dir() {
        let _ = std::fs::rename(&exported, folder(root, kind).join(to.trim()));
    }
    Ok(())
}

/// A copy under the first free name `<name> salinan`, `<name> salinan 2`, …
pub fn duplicate(root: &Path, kind: &Kind, name: &str) -> Result<String, String> {
    let from = file(root, kind, name)?;
    let base: String = format!("{} salinan", name.trim()).chars().take(72).collect();
    let copy = (1..100)
        .map(|n| if n == 1 { base.clone() } else { format!("{base} {n}") })
        .find(|n| file(root, kind, n).is_ok_and(|p| !p.exists()))
        .ok_or("terlalu banyak salinan")?;
    std::fs::copy(&from, file(root, kind, &copy)?).map_err(|e| e.to_string())?;
    Ok(copy)
}

/// One design for the design list: how many screens, phone or wider, and a
/// colour of its own for the row's picture.
pub fn design_summary(root: &Path, entry: &Entry) -> Value {
    let doc = load(root, &DESIGN, &entry.name).unwrap_or(Value::Null);
    let screens = doc["screens"].as_array().map(Vec::as_slice).unwrap_or_default();
    let phone = screens.iter().filter(|s| s["w"].as_f64().is_some_and(|w| w < 600.0)).count();
    let tokens = doc["tokens"].as_object();
    let colour = |t: &Value| t["light"].as_str().or_else(|| t.as_object()?.values().next()?.as_str()).filter(|c| c.starts_with('#')).map(str::to_string);
    let accent = tokens.and_then(|t| {
        ["accent", "primary", "brand", "aksen"].iter().find_map(|k| t.get(*k).and_then(colour)).or_else(|| t.values().find_map(colour))
    });
    serde_json::json!({
        "name": entry.name,
        "modified_ms": entry.modified_ms,
        "screens": screens.len(),
        "phone": phone,
        "pages": doc["pages"].as_array().map_or(1, Vec::len).max(1),
        "accent": accent,
    })
}

fn rel(root: &Path, p: &Path) -> String {
    p.strip_prefix(root).unwrap_or(p).to_string_lossy().replace('\\', "/")
}

/// For an agent: a diagram as Markdown with Mermaid blocks (`<name>.md`)
/// and as a picture (`<name>.png`) beside it. Workspace-relative paths.
pub fn export_diagram(root: &Path, name: &str, markdown: &str, png_base64: &str) -> Result<(String, String), String> {
    let diag = file(root, &DIAGRAM, name)?;
    if markdown.len() > MAX_BYTES {
        return Err("teks diagram lebih dari 1 MB".into());
    }
    std::fs::create_dir_all(folder(root, &DIAGRAM)).map_err(|e| e.to_string())?;
    let md = diag.with_extension("md");
    std::fs::write(&md, markdown).map_err(|e| e.to_string())?;
    if png_base64.is_empty() {
        return Ok((rel(root, &md), String::new()));
    }
    let png = diag.with_extension("png");
    write_png(&png, png_base64)?;
    Ok((rel(root, &md), rel(root, &png)))
}

/// A picture the owner attached for an agent ("make it look like this"):
/// `.jarwo/attachments/<time>-<n>.<ext>` in the workspace, its path back
/// (workspace-relative, for the message). PNG, JPEG, WebP or GIF, 10 MB at most.
pub fn save_attachment(root: &Path, data_base64: &str) -> Result<String, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data_base64.trim()).map_err(|e| e.to_string())?;
    let ext = if bytes.starts_with(b"\x89PNG") {
        "png"
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "jpg"
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "webp"
    } else if bytes.starts_with(b"GIF8") {
        "gif"
    } else {
        return Err("lampiran harus gambar PNG, JPEG, WebP atau GIF".into());
    };
    if bytes.len() > 10 * 1024 * 1024 {
        return Err("gambar lebih dari 10 MB".into());
    }
    let dir = root.join(".jarwo").join("attachments");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let mut n = 0;
    let name = loop {
        let name = format!("{stamp}-{n}.{ext}");
        if !dir.join(&name).exists() {
            break name;
        }
        n += 1;
    };
    std::fs::write(dir.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(format!(".jarwo/attachments/{name}"))
}

pub fn write_png(path: &Path, png_base64: &str) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(png_base64).map_err(|e| e.to_string())?;
    if bytes.len() > 8 * MAX_BYTES || !bytes.starts_with(b"\x89PNG") {
        return Err("gambar tidak sah".into());
    }
    std::fs::write(path, bytes).map_err(|e| e.to_string())
}

/// A design's screen, for an agent: `.jarwo/designs/<name>/<screen>.md`
/// (the JSON slice and coordinates) and `.html` (the screen drawn as plain
/// HTML/CSS). Returns the folder, the two paths, and the HTML's path from
/// the workspace root (to be captured as a PNG beside them).
pub fn export_design(root: &Path, name: &str, screen: &str, markdown: &str, html: &str) -> Result<(PathBuf, String, String), String> {
    file(root, &DESIGN, name)?;
    let slug: String = screen.trim().chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).take(60).collect();
    let slug = if slug.trim_matches('-').is_empty() { "layar".to_string() } else { slug };
    // A screen with photos carries them in its page.
    if markdown.len() > MAX_BYTES || html.len() > MAX_DOC_BYTES {
        return Err("layar lebih dari 32 MB".into());
    }
    let dir = folder(root, &DESIGN).join(name.trim());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let md = dir.join(format!("{slug}.md"));
    let page = dir.join(format!("{slug}.html"));
    std::fs::write(&md, markdown).map_err(|e| e.to_string())?;
    std::fs::write(&page, html).map_err(|e| e.to_string())?;
    Ok((dir.join(format!("{slug}.png")), rel(root, &md), rel(root, &page)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_stay_inside_the_folder() {
        assert!(valid_name("alur backup"));
        assert!(valid_name("handoff_v2"));
        assert!(!valid_name("../x"));
        assert!(!valid_name("a/b"));
        assert!(!valid_name("a\\b"));
        assert!(!valid_name("  "));
    }

    fn temp_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("jarwo-docs-{tag}-{}", now_ms()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_design_is_archived_and_restored_not_deleted() {
        let root = temp_root("archive");
        save(&root, &DESIGN, "todo lama", &serde_json::json!({ "screens": [{ "w": 390 }, { "w": 1440 }], "tokens": { "accent": { "light": "#2f6f5e" } } })).unwrap();
        std::fs::create_dir_all(folder(&root, &DESIGN).join("todo lama")).unwrap();
        let id = archive(&root, &DESIGN, "todo lama").unwrap();
        assert!(list(&root, &DESIGN).is_empty());
        assert!(!folder(&root, &DESIGN).join("todo lama").exists(), "the exported screens go along");
        let shelf = archived(&root, &DESIGN);
        assert_eq!((shelf.len(), shelf[0].name.as_str(), shelf[0].id.as_str()), (1, "todo lama", id.as_str()));
        // A new design took the name meanwhile: restoring must not overwrite it.
        save(&root, &DESIGN, "todo lama", &serde_json::json!({ "screens": [] })).unwrap();
        assert!(restore(&root, &DESIGN, &id).is_err());
        remove(&root, &DESIGN, "todo lama").unwrap();
        assert_eq!(restore(&root, &DESIGN, &id).unwrap(), "todo lama");
        let summary = design_summary(&root, &list(&root, &DESIGN)[0]);
        assert_eq!((summary["screens"].as_u64(), summary["phone"].as_u64(), summary["accent"].as_str()), (Some(2), Some(1), Some("#2f6f5e")));
        assert!(restore(&root, &DESIGN, "../x~1").is_err());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn rename_and_duplicate_keep_names_apart() {
        let root = temp_root("rename");
        save(&root, &DESIGN, "a", &serde_json::json!({ "screens": [] })).unwrap();
        save(&root, &DESIGN, "b", &serde_json::json!({ "screens": [] })).unwrap();
        assert!(rename(&root, &DESIGN, "a", "b").is_err(), "never over another design");
        rename(&root, &DESIGN, "a", "c").unwrap();
        assert_eq!(duplicate(&root, &DESIGN, "c").unwrap(), "c salinan");
        assert_eq!(duplicate(&root, &DESIGN, "c").unwrap(), "c salinan 2");
        let mut names: Vec<String> = list(&root, &DESIGN).into_iter().map(|e| e.name).collect();
        names.sort();
        assert_eq!(names, ["b", "c", "c salinan", "c salinan 2"]);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn each_kind_checks_its_shape() {
        assert!((DIAGRAM.valid)(&serde_json::json!({ "nodes": [], "edges": [] })));
        assert!(!(DIAGRAM.valid)(&serde_json::json!({ "screens": [] })));
        assert!((DESIGN.valid)(&serde_json::json!({ "screens": [] })));
    }
}
