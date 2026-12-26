//! `pipeline_ui_manifest`: the screens of the design the UI review looks at,
//! each drawn to a PNG in jarwo-export/<design>-mobile/ (the `image` request
//! reads it). Pictures are kept until the design changes.
//!
//! A big design takes a minute or more. It is drawn once, on its own task: a
//! phone that says `partial` gets what is there with `drawing: true` and asks
//! again; an older one waits as long as it can. Asking twice does not start it
//! twice. A screen that cannot be drawn (the window is closed) has an empty
//! path and the phone shows a placeholder.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::domains::design::draw_tool;
use crate::domains::pipeline;
use crate::domains::workspace::files;

/// How long a phone that does not know `partial` waits (it gives up at a minute).
const WAIT: Duration = Duration::from_secs(40);

/// The folders being drawn into now.
static DRAWING: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());

#[derive(Clone)]
struct Gallery {
    root: PathBuf,
    name: String,
    design: String,
    version: u64,
    dir: PathBuf,
    screens: Vec<Value>,
}

pub async fn manifest(r: Value) -> Result<Value, String> {
    let gallery = tauri::async_runtime::spawn_blocking({
        let (root, name) = (r["root"].as_str().unwrap_or_default().to_string(), r["name"].as_str().unwrap_or_default().trim().to_string());
        move || Gallery::read(&files::workspace_root(&root)?, &name)
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Some(turn) = Turn::take(&gallery) {
        tauri::async_runtime::spawn(draw(gallery.clone(), turn));
    }
    if r["partial"] != true {
        let began = Instant::now();
        while drawing(&gallery.dir) && began.elapsed() < WAIT {
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
    }
    Ok(gallery.answer())
}

impl Gallery {
    fn read(root: &Path, name: &str) -> Result<Self, String> {
        let (design, version, screens) = pipeline::ui_screens(root, name)?;
        Ok(Self { root: root.to_path_buf(), name: name.to_string(), dir: folder(root, &design), design, version, screens })
    }

    fn file(&self, i: usize) -> PathBuf {
        self.dir.join(format!("{:02}-{}.png", i + 1, slug(self.screens[i]["name"].as_str().unwrap_or_default())))
    }

    /// The pictures in the folder are of the design as it is now.
    fn current(&self) -> bool {
        std::fs::read_to_string(self.dir.join(".version")).is_ok_and(|v| v.trim() == self.version.to_string())
    }

    fn answer(&self) -> Value {
        // Asked before the files, so the last picture is never missed.
        let drawing = drawing(&self.dir);
        let screens: Vec<Value> = self.screens.iter().enumerate().map(|(i, s)| {
            let file = self.file(i);
            let mut s = s.clone();
            s["path"] = json!(if file.is_file() { files::plain_path(&file.display().to_string()) } else { String::new() });
            if let Some(o) = s.as_object_mut() {
                o.remove("id");
            }
            s
        }).collect();
        json!({ "design": self.design, "version": self.version.to_string(), "screens": screens, "drawing": drawing })
    }
}

fn folder(root: &Path, design: &str) -> PathBuf {
    root.join("jarwo-export").join(format!("{}-mobile", slug(design.trim())))
}

fn drawing(dir: &Path) -> bool {
    DRAWING.lock().unwrap().contains(dir)
}

/// The right to draw into a folder, given back when dropped.
struct Turn(PathBuf);

impl Turn {
    /// None when it is being drawn already or nothing is missing. Pictures of
    /// another version of the design go first.
    fn take(g: &Gallery) -> Option<Self> {
        let mut all = DRAWING.lock().unwrap();
        if g.screens.is_empty() || all.contains(&g.dir) {
            return None;
        }
        if !g.current() {
            let _ = std::fs::remove_dir_all(&g.dir);
        } else if (0..g.screens.len()).all(|i| g.file(i).is_file()) {
            return None;
        }
        all.insert(g.dir.clone());
        Some(Self(g.dir.clone()))
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        DRAWING.lock().unwrap().remove(&self.0);
    }
}

async fn draw(g: Gallery, _turn: Turn) {
    let Some(app) = pipeline::app() else { return };
    let mut drew = false;
    for (i, screen) in g.screens.iter().enumerate() {
        let file = g.file(i);
        if file.is_file() {
            continue;
        }
        let title = screen["name"].as_str().unwrap_or_default();
        let which = screen["id"].as_str().filter(|id| !id.is_empty()).unwrap_or(title);
        match draw_tool::screen_png(&app, &g.root, &g.design, which).await.and_then(|png| write_png(&file, &png)) {
            Ok(()) => drew = true,
            Err(error) => {
                tracing::warn!(%error, design = %g.design, screen = %title, "Pipeline gallery: screen not drawn");
                // The window did not draw one: it will not draw the next either.
                break;
            }
        }
    }
    if drew {
        // Drawing saves the design again (the window normalises it): the
        // pictures belong to what is in the file now.
        let (root, name) = (g.root.clone(), g.name.clone());
        let after = tauri::async_runtime::spawn_blocking(move || Gallery::read(&root, &name)).await;
        let version = after.ok().and_then(Result::ok).map_or(g.version, |a| a.version);
        let _ = std::fs::write(g.dir.join(".version"), version.to_string());
    }
}

fn slug(name: &str) -> String {
    let s: String = name.trim().chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).take(60).collect();
    if s.trim_matches('-').is_empty() { "layar".into() } else { s }
}

/// Whole or not at all: a phone may be reading the folder meanwhile.
fn write_png(file: &Path, png: &str) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(png).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(file.parent().unwrap_or(file)).map_err(|e| e.to_string())?;
    let half = file.with_extension("part");
    std::fs::write(&half, bytes).and_then(|_| std::fs::rename(&half, file)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gallery(tag: &str) -> Gallery {
        let root = std::env::temp_dir().join(format!("jt-gallery-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let screens = vec![json!({ "id": "a", "name": "PC 1" }), json!({ "id": "b", "name": "HP 1" })];
        Gallery { dir: folder(&root, "Toko"), root, name: "Toko".into(), design: "Toko".into(), version: 7, screens }
    }

    #[test]
    fn gallery_files_stay_in_their_folder() {
        assert_eq!(slug("Masuk / Daftar"), "Masuk---Daftar");
        assert_eq!(slug("../.."), "layar");
        let dir = folder(Path::new("C:/w"), "../luar");
        assert!(dir.starts_with("C:/w/jarwo-export"));
        assert!(!dir.to_string_lossy().contains(".."));
    }

    #[test]
    fn what_is_drawn_shows_while_the_rest_is_drawn() {
        let g = gallery("partial");
        let turn = Turn::take(&g).expect("nothing drawn yet");
        write_png(&g.file(0), "AAAA").unwrap();
        // Opening the page again neither starts a second round nor loses the first picture.
        assert!(Turn::take(&g).is_none());
        let now = g.answer();
        assert_eq!((now["drawing"].as_bool(), now["screens"][0]["path"] != "", now["screens"][1]["path"] == ""), (Some(true), true, true), "{now}");
        assert!(now["screens"][0].get("id").is_none());
        drop(turn);
        assert_eq!(g.answer()["drawing"], false);
        let _ = std::fs::remove_dir_all(&g.root);
    }

    #[test]
    fn pictures_are_kept_until_the_design_changes() {
        let mut g = gallery("version");
        drop(Turn::take(&g));
        write_png(&g.file(0), "AAAA").unwrap();
        std::fs::write(g.dir.join(".version"), "7").unwrap();
        // One is missing: only that one is drawn.
        assert!(Turn::take(&g).is_some() && g.file(0).is_file());
        write_png(&g.file(1), "AAAA").unwrap();
        assert!(Turn::take(&g).is_none());
        g.version = 8;
        assert!(Turn::take(&g).is_some() && !g.file(0).is_file());
        let _ = std::fs::remove_dir_all(&g.root);
    }
}
