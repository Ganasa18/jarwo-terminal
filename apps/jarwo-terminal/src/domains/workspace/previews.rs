//! Pictures for the Chat cards: a diagram or a spec document drawn as a PNG
//! by the window, kept in `<workspace>/.jarwo/previews/<stem>.png`. The PC
//! chat and the phone both show them (the phone fetches them with `image`).
//!
//! `generation()` changes whenever a picture is added, so a transcript the
//! phone already has is sent again with its new pictures.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

const MAX_BYTES: usize = 10 * 1024 * 1024;
static GENERATION: AtomicU64 = AtomicU64::new(0);

pub fn dir(root: &Path) -> PathBuf {
    root.join(".jarwo").join("previews")
}

/// A file name without extension: letters, digits, `.`, `-`, `_`; no path.
pub fn valid_stem(stem: &str) -> bool {
    !stem.is_empty()
        && stem.len() <= 160
        && !stem.starts_with('.')
        && stem.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

/// Any text made safe for a stem: "Alur backup" → "alur-backup".
pub fn stem_part(text: &str) -> String {
    let out: String = text
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' { c } else { '-' })
        .collect();
    let out = out.split('-').filter(|s| !s.is_empty()).collect::<Vec<_>>().join("-");
    out.chars().take(60).collect()
}

pub fn path(root: &Path, stem: &str) -> PathBuf {
    dir(root).join(format!("{stem}.png"))
}

/// Writes a picture the window drew; its absolute path back.
pub fn save(root: &Path, stem: &str, png_base64: &str) -> Result<String, String> {
    use base64::Engine;
    if !valid_stem(stem) {
        return Err("nama gambar tidak sah".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(png_base64.trim()).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_BYTES || !bytes.starts_with(b"\x89PNG") {
        return Err("gambar tidak sah".into());
    }
    std::fs::create_dir_all(dir(root)).map_err(|e| e.to_string())?;
    let target = path(root, stem);
    crate::infra::platform::atomic_write(&target, &bytes, "chat-preview")?;
    GENERATION.fetch_add(1, Ordering::Relaxed);
    Ok(target.to_string_lossy().into_owned())
}

pub fn generation() -> u64 {
    GENERATION.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stems_are_plain_file_names() {
        assert!(valid_stem("diagram-alur-backup-lq3x9"));
        assert!(valid_stem("spec-crm_v2-PRD-0123abcd"));
        for bad in ["", "../x", "a/b", r"a\b", ".hidden", "a b", "x:y"] {
            assert!(!valid_stem(bad), "{bad}");
        }
        assert_eq!(stem_part("  Alur Backup / v2 "), "alur-backup-v2");
        assert_eq!(stem_part("PRD.md"), "prd-md");
    }

    #[test]
    fn saves_only_png_and_counts() {
        use base64::Engine;
        let root = std::env::temp_dir().join(format!("jarwo-previews-{}", std::process::id()));
        let before = generation();
        let png = base64::engine::general_purpose::STANDARD.encode(b"\x89PNG\r\n\x1a\nrest");
        let saved = save(&root, "diagram-x-1", &png).unwrap();
        assert!(Path::new(&saved).is_file());
        assert!(generation() > before);
        let text = base64::engine::general_purpose::STANDARD.encode(b"not a png");
        assert!(save(&root, "diagram-x-2", &text).is_err());
        assert!(save(&root, "../escape", &png).is_err());
        let _ = std::fs::remove_dir_all(root);
    }
}
