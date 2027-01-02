//! The agent's canvas tools (`jarwo-terminal-hook mcp-design`, arriving on the hook
//! pipe as `JarwoDraw`): read and write a design document, look at a screen,
//! export. The document's rules live in one place, the window
//! (`domains/design/agent/agent.ts`): a request goes there and its answer comes back here, so
//! the owner sees the change on the canvas as it happens. A picture of a
//! screen is taken here, from the HTML the window answers with.

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};
use tokio::sync::oneshot;

use super::{capture, draw_images, refs, server};
use super::tool as design_tool;
use crate::domains::workspace::docs;
use crate::domains::workspace::files as project_files;

/// A batch is applied at once; only a window that is gone takes this long.
const BUDGET: Duration = Duration::from_secs(20);
const MAX_EXPORT: usize = 64 * 1024 * 1024;
/// In a folder an export wrote, so only such a folder is opened from the window.
const MARK: &str = ".jarwo-export";

static PENDING: Mutex<Option<HashMap<u64, oneshot::Sender<Value>>>> = Mutex::new(None);
static NEXT: Mutex<u64> = Mutex::new(0);

pub async fn handle(app: &AppHandle, payload: &Value) -> String {
    let reply = match run(app, payload).await {
        Ok(Answer { text, image, images }) => json!({ "ok": true, "text": text, "image": image, "images": images }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    reply.to_string()
}

/// What goes back to the agent: text, a picture taken here, pictures the window had.
struct Answer {
    text: String,
    image: String,
    /// `{ "data": base64, "mime": … }`
    images: Vec<Value>,
}

fn text_only(text: String) -> Answer {
    Answer { text, image: String::new(), images: Vec::new() }
}

/// "data:image/png;base64,…" → `{ data, mime }`.
fn picture(url: &str) -> Option<Value> {
    let rest = url.strip_prefix("data:")?;
    let (mime, data) = rest.split_once(";base64,")?;
    mime.starts_with("image/").then(|| json!({ "data": data, "mime": mime }))
}

/// The window's answer to a request.
pub fn reply(id: u64, answer: Value) -> Result<(), String> {
    let waiting = PENDING.lock().unwrap().as_mut().and_then(|m| m.remove(&id)).ok_or("permintaan ini sudah tidak menunggu")?;
    waiting.send(answer).map_err(|_| "agen sudah berhenti menunggu".to_string())
}

async fn run(app: &AppHandle, p: &Value) -> Result<Answer, String> {
    let (session, root) = design_tool::session_root(p)?;
    let mut args = p["arguments"].clone();
    if p["tool"] == "kanvas_tulis" {
        draw_images::inline(&root, &mut args)?;
    }
    // Screenshots in the project's references/ folder count without the canvas.
    if p["tool"] == "kanvas_referensi" && args.is_object() {
        args["folder"] = Value::Array(refs::folder(&root));
    }
    let answer = ask(app, &root, &session, &p["tool"], args).await?;
    let text = answer["text"].as_str().unwrap_or_default().to_string();
    // Pictures the design already has (a reference board): as they are.
    if let Some(list) = answer["images"].as_array() {
        let images = list.iter().filter_map(Value::as_str).filter_map(picture).collect();
        return Ok(Answer { text, image: String::new(), images });
    }
    // A presentation: screens in phone frames, taken as one picture and kept.
    if let Some(html) = answer["presentation"].as_str() {
        return present(&root, &answer, &text, html).await;
    }
    let Some(html) = answer["html"].as_str() else { return Ok(text_only(text)) };
    // A screen to look at: the page beside the design, then a picture of it.
    let design = answer["design"].as_str().unwrap_or_default();
    let screen = answer["screen"].as_str().unwrap_or_default();
    let width = answer["width"].as_u64().unwrap_or(390).clamp(240, 2560) as u32;
    let (_, _, page) = docs::export_design(&root, design, screen, &text, html)?;
    let url = server::url(&root, &page)?;
    let shot = capture::screenshot(&url, width, answer["dark"] == true, 0).await?;
    Ok(Answer { text: format!("{text}\n\nPage, for tampilkan_desain: {page}"), image: shot.png, images: Vec::new() })
}

/// One request to the window (domains/design/agent/agent.ts) and its answer.
async fn ask(app: &AppHandle, root: &Path, session: &str, tool: &Value, args: Value) -> Result<Value, String> {
    let id = {
        let mut n = NEXT.lock().unwrap();
        *n += 1;
        *n
    };
    let (tx, rx) = oneshot::channel();
    PENDING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, tx);
    // With nobody there to approve, the boxes of a screen do not wait for the owner.
    let alone = tool == "kanvas_tulis" && crate::domains::pipeline::design_alone(root, args["desain"].as_str().unwrap_or_default());
    let sent = app.emit_to(crate::infra::events::WINDOW, "draw-request", json!({
        "id": id, "root": project_files::plain_path(&root.display().to_string()), "session": session, "tool": tool, "args": args, "alone": alone,
    }));
    let got = if sent.is_ok() { tokio::time::timeout(BUDGET, rx).await.ok().and_then(Result::ok) } else { None };
    PENDING.lock().unwrap().as_mut().map(|m| m.remove(&id));
    let answer = got.ok_or("Jendela Jarwo Terminal tidak menjawab. Minta pemilik membuka Jarwo Terminal, lalu coba lagi.")?;
    if let Some(error) = answer["error"].as_str() {
        return Err(error.to_string());
    }
    Ok(answer)
}

/// A design's screen as a PNG (base64), drawn by the window as kanvas_lihat
/// draws it for an agent: for the phone's Review UI gallery.
pub async fn screen_png(app: &AppHandle, root: &Path, design: &str, screen: &str) -> Result<String, String> {
    let answer = ask(app, root, "", &json!("kanvas_lihat"), json!({ "desain": design, "layar": screen })).await?;
    let html = answer["html"].as_str().ok_or("layar tidak bisa digambar")?;
    let width = answer["width"].as_u64().unwrap_or(390).clamp(240, 2560) as u32;
    let shown = answer["screen"].as_str().unwrap_or(screen);
    let (_, _, page) = docs::export_design(root, design, shown, answer["text"].as_str().unwrap_or_default(), html)?;
    let url = server::url(root, &page)?;
    Ok(capture::screenshot(&url, width, false, 0).await?.png)
}

/// The presentation page beside the design, its picture written to jarwo-export/.
async fn present(root: &Path, answer: &Value, text: &str, html: &str) -> Result<Answer, String> {
    let design = answer["design"].as_str().unwrap_or_default();
    let width = answer["width"].as_u64().unwrap_or(1600) as u32;
    let (file, png) = present_page(root, design, html, width, answer["dark"] == true).await?;
    Ok(Answer { text: format!("{text}\n\nSaved: {file}"), image: png, images: Vec::new() })
}

/// A presentation page as a PNG in jarwo-export/<design>-presentasi/: the file and the picture.
pub async fn present_page(root: &Path, design: &str, html: &str, width: u32, dark: bool) -> Result<(String, String), String> {
    use base64::Engine;
    let name = if dark { "presentasi-gelap" } else { "presentasi-terang" };
    let (_, _, page) = docs::export_design(root, design, name, "", html)?;
    let url = server::url(root, &page)?;
    let shot = capture::screenshot(&url, width.clamp(600, 4000), dark, 0).await?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(&shot.png).map_err(|e| e.to_string())?;
    let dir = root.join("jarwo-export").join(format!("{}-presentasi", design.trim()));
    std::fs::create_dir_all(&dir).map_err(|e| format!("folder ekspor: {e}"))?;
    let file = dir.join(format!("{name}.png"));
    std::fs::write(&file, bytes).map_err(|e| format!("{}: {e}", file.display()))?;
    std::fs::write(dir.join(MARK), "").map_err(|e| e.to_string())?;
    Ok((project_files::plain_path(&file.display().to_string()), shot.png))
}

#[derive(Deserialize)]
pub struct ExportFile {
    path: String,
    content: String,
    /// content is base64: a picture.
    #[serde(default)]
    base64: bool,
}

/// Inside the folder: no way out of it.
fn safe(path: &str) -> bool {
    let p = Path::new(path);
    !path.is_empty() && p.components().all(|c| matches!(c, Component::Normal(_)))
}

/// Writes an export to `<dest>/<name>/`, replacing that folder's files of the
/// same name: exported again, the project keeps one copy. Marked as an export,
/// so it can be opened from the window afterwards.
pub fn write_export(root: &Path, dest: &str, name: &str, files: &[ExportFile]) -> Result<Value, String> {
    if !docs::valid_name(name) {
        return Err("nama ekspor tidak valid".into());
    }
    if files.iter().map(|f| f.content.len()).sum::<usize>() > MAX_EXPORT {
        return Err("ekspor lebih dari 64 MB".into());
    }
    if let Some(bad) = files.iter().find(|f| !safe(&f.path)) {
        return Err(format!("jalur tidak valid: {}", bad.path));
    }
    let base = if dest.is_empty() { root.join("jarwo-export") } else { PathBuf::from(dest) };
    let dir = base.join(name.trim());
    for f in files {
        let target = dir.join(&f.path);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("folder ekspor: {e}"))?;
        }
        if f.base64 {
            use base64::Engine;
            let bytes = base64::engine::general_purpose::STANDARD.decode(f.content.trim()).map_err(|e| format!("{}: {e}", f.path))?;
            std::fs::write(&target, bytes).map_err(|e| format!("{}: {e}", f.path))?;
        } else {
            std::fs::write(&target, &f.content).map_err(|e| format!("{}: {e}", f.path))?;
        }
    }
    std::fs::create_dir_all(&dir).map_err(|e| format!("folder ekspor: {e}"))?;
    std::fs::write(dir.join(MARK), "").map_err(|e| e.to_string())?;
    Ok(json!({ "dir": dir.display().to_string(), "files": files.len() }))
}

/// "Open folder" after an export: only a folder an export wrote.
pub fn reveal_folder(dir: &Path) -> Result<(), String> {
    if !dir.is_absolute() || !dir.join(MARK).is_file() {
        return Err("not an export folder".into());
    }
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("explorer.exe").arg(dir).spawn();
    }
    Ok(())
}

/// An exported page in the PC's browser (the canvas Preview): only an .html file directly in a
/// folder this tool wrote (it holds MARK), so nothing else on the PC can be opened this way.
pub fn open_page(dir: &Path, file: &str) -> Result<(), String> {
    if !dir.is_absolute() || !dir.join(MARK).is_file() {
        return Err("not an export folder".into());
    }
    if !page_name_ok(file) {
        return Err("not a page of the export".into());
    }
    let page = dir.join(file);
    if !page.is_file() {
        return Err(format!("{file} is not in the export"));
    }
    #[cfg(windows)]
    {
        // explorer.exe hands the .html to the default browser.
        std::process::Command::new("explorer.exe").arg(&page).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open").arg(&page).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn page_name_ok(file: &str) -> bool {
    file.ends_with(".html") && !file.starts_with('.') && file.chars().all(|c| c.is_alphanumeric() || "-_. ".contains(c)) && !file.contains("..")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_html_pages_open() {
        assert!(page_name_ok("kopi-preview.html"));
        assert!(!page_name_ok("../x.html"));
        assert!(!page_name_ok("a/b.html"));
        assert!(!page_name_ok("run.exe"));
        assert!(!page_name_ok("x.html.lnk"));
        assert!(!page_name_ok(".hidden.html"));
    }

    #[test]
    fn export_paths_stay_inside_the_folder() {
        assert!(safe("components/Kartu.tsx"));
        assert!(!safe("../luar.txt"));
        assert!(!safe("a/../../b"));
        assert!(!safe("/etc/x"));
        assert!(!safe(""));
    }
}
