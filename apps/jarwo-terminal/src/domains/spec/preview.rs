//! A spec document as a picture for the Chat card: its first page, drawn by
//! the window (`spec-preview-request`, answered with `preview_save`) and kept
//! in `.jarwo/previews/`. The name carries a hash of the document, so an
//! edited document gets a new picture and an unchanged one is drawn once.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::json;

use crate::domains::workspace::previews;

/// The window may be closed: ask again after this long.
const ASK_AGAIN: Duration = Duration::from_secs(30);

static ASKED: Mutex<Option<HashMap<String, Instant>>> = Mutex::new(None);

/// The picture's stem for a document's current text.
pub fn stem(slug: &str, file: &str, text: &str) -> String {
    let file = file.strip_suffix(".md").or_else(|| file.strip_suffix(".MD")).unwrap_or(file);
    let hash = crate::helpers::diff::fnv(text.as_bytes());
    format!("spec-{}-{}-{}", previews::stem_part(slug), previews::stem_part(file), &hash[..12])
}

/// The picture of `docs/spec/<slug>/<file>`, when it is drawn; otherwise the
/// window is asked to draw it and None comes back (the card shows it later).
pub fn picture(root: &Path, slug: &str, file: &str, title: &str) -> Option<PathBuf> {
    if slug.contains(['/', '\\']) || slug.contains("..") || file.contains(['/', '\\']) || file.contains("..") {
        return None;
    }
    let text = std::fs::read_to_string(root.join(super::DIR).join(slug).join(file)).ok()?;
    if text.len() as u64 > super::MAX_DOC {
        return None;
    }
    let stem = stem(slug, file, &text);
    let path = previews::path(root, &stem);
    if path.is_file() {
        return Some(path);
    }
    ask(root, &stem, file, title, &text);
    None
}

fn ask(root: &Path, stem: &str, file: &str, title: &str, text: &str) {
    let key = previews::path(root, stem).to_string_lossy().into_owned();
    {
        let mut guard = ASKED.lock().unwrap();
        let asked = guard.get_or_insert_with(HashMap::new);
        asked.retain(|_, at| at.elapsed() < ASK_AGAIN);
        if asked.contains_key(&key) {
            return;
        }
        asked.insert(key, Instant::now());
    }
    crate::domains::session::sessions::to_window("spec-preview-request", json!({
        "root": crate::domains::workspace::files::plain_path(&root.display().to_string()),
        "stem": stem,
        "file": file,
        "title": title,
        "markdown": text,
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stem_follows_the_text() {
        let a = stem("backup dlmodule", "PRD.md", "# A");
        assert!(previews::valid_stem(&a), "{a}");
        assert!(a.starts_with("spec-backup-dlmodule-prd-"));
        assert_ne!(a, stem("backup dlmodule", "PRD.md", "# B"));
        assert_eq!(a, stem("backup dlmodule", "PRD.md", "# A"));
    }

    #[test]
    fn refuses_paths() {
        let root = std::env::temp_dir();
        assert!(picture(&root, "../x", "PRD.md", "").is_none());
        assert!(picture(&root, "x", "../PRD.md", "").is_none());
    }
}
