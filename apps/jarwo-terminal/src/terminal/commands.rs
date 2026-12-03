//! The window's calls, through one Tauri command (`terminal_call`) so
//! main.rs — over the 1000-line limit — gets a single entry. Only the
//! Jarwo Terminal window may call it.

use std::path::Path;

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, WebviewWindow};

use super::handoff::{self, Choice};
use super::launch::{self, Start};
use super::{spec, pipeline, jev, design_assets, design_refs, design_tool, draw_tool, ide_files, mcp_install, import_graph, project_docs::{self, DESIGN, DIAGRAM}, project_files, projects, pty, remote, remote_config, remote_transcript, scan, sessions, tailnet, LABEL};

fn arg<'a, T: Deserialize<'a>>(params: &'a Value, key: &str) -> Result<T, String> {
    T::deserialize(params.get(key).unwrap_or(&Value::Null)).map_err(|e| format!("{key}: {e}"))
}

fn size(params: &Value) -> (u16, u16) {
    (arg::<u16>(params, "cols").unwrap_or(120), arg::<u16>(params, "rows").unwrap_or(30))
}

fn to_value<T: serde::Serialize>(v: T) -> Result<Value, String> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

#[derive(Deserialize)]
struct HandoffStart {
    id: String,
    target: String,
    markdown: String,
    choice: Choice,
    base: String,
    source_action: String,
}

#[tauri::command]
pub async fn terminal_call(app: AppHandle, window: WebviewWindow, method: String, params: Value) -> Result<Value, String> {
    if window.label() != LABEL {
        return Err("tidak diizinkan dari jendela ini".into());
    }
    super::ensure_started(&app);
    if method == "window" {
        return window_action(&window, &arg::<String>(&params, "action")?).map(|_| Value::Null);
    }
    if method == "pick_folder" {
        return pick_folder(&window).await;
    }
    if method == "design_present" {
        let root = project_files::workspace_root(&arg::<String>(&params, "root")?)?;
        let (file, _) = super::draw_tool::present_page(&root, &arg::<String>(&params, "design")?, &arg::<String>(&params, "html")?, arg::<u64>(&params, "width")? as u32, arg::<bool>(&params, "dark").unwrap_or(false)).await?;
        return Ok(Value::String(file));
    }
    if method == "design_export_pick" {
        let owner = owner(&window);
        let picked = tauri::async_runtime::spawn_blocking(move || crate::folder_picker::pick_titled(owner, "Simpan ekspor desain ke folder…")).await.map_err(|e| e.to_string())??;
        return Ok(picked.map(Value::String).unwrap_or(Value::Null));
    }
    tauri::async_runtime::spawn_blocking(move || call(&method, &params)).await.map_err(|e| e.to_string())?
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "ui_language_set" => {
            super::ui_language::save(arg(p, "ui")?, arg(p, "agent")?)?;
            Ok(Value::Null)
        }
        "state" => to_value(json!({
            "sessions": sessions::list(),
            "workspaces": projects::workspaces(),
            "conpty": pty::sideloaded(),
        })),
        "agents" => {
            let fresh = arg::<bool>(p, "rescan").unwrap_or(false);
            let cached: Vec<scan::Profile> = if fresh { Vec::new() } else { scan::all_cached() };
            to_value(if cached.is_empty() { scan::scan() } else { cached })
        }
        "agent_enabled" => {
            let id: String = arg(p, "id")?;
            let on: bool = arg(p, "enabled")?;
            let mut prefs = scan::prefs();
            prefs.disabled.retain(|d| d != &id);
            if !on {
                prefs.disabled.push(id);
            }
            scan::save_prefs(&prefs)?;
            to_value(scan::scan())
        }
        "agent_add" => {
            let path: String = arg(p, "path")?;
            let name = Path::new(&path).file_stem().map(|s| s.to_string_lossy().to_string()).filter(|s| !s.is_empty()).ok_or("perintah kosong")?;
            let mut prefs = scan::prefs();
            let id = format!("custom-{}", name.to_lowercase());
            prefs.custom.retain(|c| c.id != id);
            prefs.custom.push(scan::Custom { id, name, path });
            scan::save_prefs(&prefs)?;
            to_value(scan::scan())
        }
        "spawn" => {
            let (cols, rows) = size(p);
            to_value(launch::start(Start {
                agent: arg(p, "agent")?,
                cwd: arg(p, "cwd")?,
                title: arg(p, "title").ok().flatten(),
                cols,
                rows,
                resume: None,
                prompt: None,
                chain: Vec::new(),
                id: None,
            })?)
        }
        "resume" => {
            let (cols, rows) = size(p);
            to_value(launch::resume(&arg::<String>(p, "id")?, cols, rows)?)
        }
        "write" => {
            let live = sessions::live(arg::<&str>(p, "id")?).ok_or("sesi tidak berjalan")?;
            live.pty.write(arg::<&str>(p, "data")?.as_bytes())?;
            Ok(Value::Null)
        }
        "submit" => {
            let id = arg::<&str>(p, "id")?;
            let info = sessions::get(id).ok_or("sesi tidak ditemukan")?;
            if info.state == "ask" { return Err("Jawab permintaan izin atau pertanyaan agen terlebih dahulu.".into()); }
            let live = sessions::live(id).ok_or("sesi tidak berjalan")?;
            let text = arg::<&str>(p, "text")?;
            if scan::cached(&info.agent).is_some_and(|profile| profile.shell) { live.pty.submit_plain(text)?; }
            else { live.pty.submit(text)?; }
            Ok(Value::Null)
        }
        "resize" => {
            if let Some(live) = sessions::live(arg::<&str>(p, "id")?) {
                let (cols, rows) = size(p);
                live.pty.resize(cols, rows)?;
            }
            Ok(Value::Null)
        }
        "snapshot" => {
            let id: &str = arg(p, "id")?;
            match sessions::snapshot(id) {
                Some((seq, data)) => to_value(json!({ "seq": seq, "data": data })),
                // Not running: the screen it left, if any.
                None => {
                    let data = std::fs::read(sessions::screen_log(id)).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
                    to_value(json!({ "seq": 0, "data": data }))
                }
            }
        }
        "stop" => {
            if let Some(live) = sessions::live(&arg::<String>(p, "id")?) {
                live.pty.kill();
            }
            Ok(Value::Null)
        }
        "forget" => to_value(sessions::forget(&arg::<String>(p, "id")?)),
        "rename" => {
            let title: String = arg(p, "title")?;
            to_value(sessions::update(&arg::<String>(p, "id")?, |s| {
                s.title = sessions::short(title.trim(), 80);
                s.named = true;
            }))
        }
        "handoff_preview" => to_value(handoff::preview(&arg::<String>(p, "id")?, arg(p, "choice")?)?),
        "handoff_start" => {
            let h: HandoffStart = serde_json::from_value(p.clone()).map_err(|e| e.to_string())?;
            let (cols, rows) = size(p);
            to_value(handoff::start(&h.id, &h.target, &h.markdown, h.choice, &h.base, &h.source_action, cols, rows)?)
        }
        "workspace_remove" => to_value(projects::remove(&arg::<String>(p, "path")?)?),
        "tree" => to_value(projects::list(Path::new(&arg::<String>(p, "path")?))?),
        "git" => to_value(projects::state(Path::new(&arg::<String>(p, "path")?))),
        "usage" => to_value(usage()),
        // The Chat view: the same turns the phone reads (remote_transcript).
        "transcript" => Ok(remote_transcript::reply(arg::<&str>(p, "id")?, "", arg::<&str>(p, "after").unwrap_or_default())),
        "tailnet" => to_value(tailnet::status()),
        "ssh_open" => {
            let target: String = arg(p, "target")?;
            if !tailnet::valid_target(&target) {
                return Err("nama mesin tidak sah".into());
            }
            let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).map_err(|_| "folder home tidak diketahui")?;
            let (cols, rows) = size(p);
            let host = target.rsplit_once('@').map_or(target.as_str(), |(_, h)| h);
            to_value(launch::start(Start {
                agent: format!("{}{target}", tailnet::PREFIX),
                cwd: home,
                title: Some(format!("SSH · {}", host.split('.').next().unwrap_or(host))),
                cols,
                rows,
                resume: None,
                prompt: None,
                chain: Vec::new(),
                id: None,
            })?)
        }
        "local_models" => to_value(local_models()),
        // Desain, Diagram, Import Graph: inside a workspace folder only.
        "design_attach" => to_value(project_docs::save_attachment(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "data")?)?),
        "design_export_open" => draw_tool::open_page(Path::new(&arg::<String>(p, "dir")?), &arg::<String>(p, "file")?).map(|_| Value::Null),
        "design_export_reveal" => draw_tool::reveal_folder(Path::new(&arg::<String>(p, "dir")?)).map(|_| Value::Null),
        "spec_list" => to_value(spec::list(&project_files::workspace_root(&arg::<String>(p, "root")?)?)),
        "spec_open" => spec::open(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?),
        "spec_create" => {
            let (name, description, platform) = (arg::<String>(p, "name")?, arg::<String>(p, "description")?, arg::<String>(p, "platform").unwrap_or_default());
            let mut opened = spec::create_for_platform(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &name, &description, &arg::<String>(p, "session").unwrap_or_default(), &platform)?;
            // The writer's task: the same text a blueprint started from the phone gets.
            opened["kickoff"] = Value::String(spec::kickoff(name.trim(), description.trim(), opened["dir"].as_str().unwrap_or_default(), &platform));
            Ok(opened)
        }
        "spec_delete" => spec::archive(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?),
        "spec_doc" => to_value(spec::doc(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<String>(p, "file")?)?),
        "design_refs" => to_value(design_refs::list()?),
        "design_ref_image" => to_value(design_refs::image(&arg::<String>(p, "id")?)?),
        "design_asset_object" => to_value(design_assets::object(&arg::<String>(p, "path")?)?),
        "design_asset_photos" => design_assets::photos(&arg::<String>(p, "query")?),
        "design_asset_photo" => to_value(design_assets::photo(&arg::<String>(p, "id")?)?),
        "design_ref_save" => design_refs::save(arg::<design_refs::SaveItem>(p, "item")?),
        "design_ref_update" => to_value(design_refs::update(&arg::<String>(p, "id")?, &arg::<Value>(p, "patch")?)?),
        "design_ref_open" => design_refs::open_link(&arg::<String>(p, "url")?).map(|_| Value::Null),
        "design_ref_remove" => to_value(design_refs::remove(&arg::<String>(p, "id")?)?),
        // Jev (a second model that settles a vague design choice): its key is set in Connector.
        "jev_status" => to_value(jev::status()),
        "jev_save_key" => to_value(jev::save_key(&arg::<String>(p, "key")?)?),
        "jev_remove" => to_value(jev::remove()?),
        "jev_test" => to_value(jev::test()),
        "jev_set_cap" => to_value(jev::set_cap(arg::<u64>(p, "cap")?)?),
        "jev_set_url" => to_value(jev::set_url(&arg::<String>(p, "url")?)?),
        "jev_decide" => Ok(jev::decide(&arg::<String>(p, "question")?, &arg::<serde_json::Map<String, Value>>(p, "choices")?, &arg::<String>(p, "context").unwrap_or_default()).unwrap_or(Value::Null)),
        "draw_reply" => draw_tool::reply(arg::<u64>(p, "id")?, arg::<Value>(p, "answer")?).map(|_| Value::Null),
        "design_write_export" => {
            let root = project_files::workspace_root(&arg::<String>(p, "root")?)?;
            draw_tool::write_export(&root, &arg::<String>(p, "dest").unwrap_or_default(), &arg::<String>(p, "name")?, &arg::<Vec<draw_tool::ExportFile>>(p, "files")?)
        }
        "flow_open" => pipeline::open(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?),
        "flow_review_start" => pipeline::review_start(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<String>(p, "stage")?, &arg::<String>(p, "mode")?, &arg::<Vec<String>>(p, "agents").unwrap_or_default(), &arg::<String>(p, "target").unwrap_or_default()),
        "flow_review_decide" => pipeline::review_decide(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<String>(p, "stage")?, &arg::<String>(p, "verdict")?, &arg::<String>(p, "notes").unwrap_or_default()),
        "flow_review_skip" => pipeline::review_skip(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<String>(p, "stage")?),
        "flow_revise" => pipeline::revise(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<String>(p, "stage")?, &arg::<String>(p, "session")?, &arg::<String>(p, "notes").unwrap_or_default()),
        "flow_design_ui" => pipeline::design_ui(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<String>(p, "session")?, &arg::<String>(p, "target").unwrap_or_default(), &arg::<String>(p, "platform").unwrap_or_default()),
        "flow_ui_link" => pipeline::link_design(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<String>(p, "target")?),
        "flow_issues_start" => pipeline::issues_start(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<String>(p, "agent")?),
        "flow_settings_save" => pipeline::settings_save(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, arg(p, "settings")?),
        "flow_card_add" => pipeline::card_add(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<Value>(p, "issue")?),
        "flow_card_move" => pipeline::card_move(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, &arg::<String>(p, "id")?, &arg::<String>(p, "status")?),
        "flow_cards_clear" => pipeline::cards_clear(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?),
        "flow_orchestrate" => pipeline::orchestrate(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "name")?, arg::<bool>(p, "run")?, &arg::<String>(p, "agent").unwrap_or_default(), arg::<u32>(p, "parallel").unwrap_or(1)),
        "spec_answer" => spec::answer(arg::<u64>(p, "id")?, &arg::<String>(p, "answer")?).map(|_| Value::Null),
        "diagrams" => to_value(project_docs::list(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DIAGRAM)),
        "diagram_load" => project_docs::load(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DIAGRAM, &arg::<String>(p, "name")?),
        "diagram_save" => {
            project_docs::save(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DIAGRAM, &arg::<String>(p, "name")?, &arg::<Value>(p, "diagram")?)?;
            Ok(Value::Null)
        }
        "diagram_export" => {
            let root = project_files::workspace_root(&arg::<String>(p, "root")?)?;
            let (md, png) = project_docs::export_diagram(&root, &arg::<String>(p, "name")?, &arg::<String>(p, "mermaid")?, &arg::<String>(p, "png").unwrap_or_default())?;
            to_value(json!({ "mermaid": md, "png": png }))
        }
        "diagram_remove" => {
            project_docs::remove(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DIAGRAM, &arg::<String>(p, "name")?)?;
            Ok(Value::Null)
        }
        // Kode (the IDE): files of a workspace.
        "file_read" => to_value(ide_files::read(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "path")?)?),
        "file_stat" => to_value(ide_files::stat(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "path")?)?),
        "dir_create" => ide_files::create_dir(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "path")?).map(|_| Value::Null),
        "file_write" => {
            let root = project_files::workspace_root(&arg::<String>(p, "root")?)?;
            let fp = ide_files::write(
                &root,
                &arg::<String>(p, "path")?,
                &arg::<String>(p, "text")?,
                &arg::<String>(p, "base").unwrap_or_default(),
                &arg::<String>(p, "eol").unwrap_or_else(|_| "lf".into()),
                arg::<bool>(p, "bom").unwrap_or(false),
                arg::<bool>(p, "force").unwrap_or(false),
            )?;
            to_value(fp)
        }
        "file_head" => to_value(ide_files::head(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "path")?)?),
        "file_list" => to_value(ide_files::list(&project_files::workspace_root(&arg::<String>(p, "root")?)?)),
        "file_search" => to_value(ide_files::search(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "query")?)),
        "designs" => to_value(project_docs::list(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DESIGN)),
        "design_doc_load" => project_docs::load(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DESIGN, &arg::<String>(p, "name")?),
        "design_doc_save" => {
            project_docs::save(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DESIGN, &arg::<String>(p, "name")?, &arg::<Value>(p, "doc")?)?;
            Ok(Value::Null)
        }
        // Put away, not deleted: back with design_restore.
        "design_doc_remove" => to_value(project_docs::archive(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DESIGN, &arg::<String>(p, "name")?)?),
        "design_overview" => to_value(pipeline::designs(&project_files::workspace_root(&arg::<String>(p, "root")?)?)),
        "design_archived" => to_value(project_docs::archived(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DESIGN)),
        "design_restore" => to_value(project_docs::restore(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DESIGN, &arg::<String>(p, "id")?)?),
        "design_rename" => {
            pipeline::rename_design(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &arg::<String>(p, "from")?, &arg::<String>(p, "to")?)?;
            Ok(Value::Null)
        }
        "design_duplicate" => to_value(project_docs::duplicate(&project_files::workspace_root(&arg::<String>(p, "root")?)?, &DESIGN, &arg::<String>(p, "name")?)?),
        "shot" => to_value(json!({ "data": design_tool::shot(&arg::<String>(p, "path")?)? })),
        "chat_image" => remote_transcript::desktop_image(arg(p, "id")?, arg(p, "path")?),
        "mcp_status" => to_value(mcp_install::status()),
        "mcp_install" => to_value(mcp_install::set(&arg::<String>(p, "agent")?, arg(p, "on")?)?),
        "hooks_status" => to_value(crate::agent_hooks::status()?),
        "hooks_preview" => to_value(crate::agent_hooks::preview(&arg::<String>(p, "agent")?, arg(p, "install")?)?),
        "hooks_apply" => to_value(crate::agent_hooks::apply(&arg::<String>(p, "agent")?, arg(p, "install")?, &arg::<String>(p, "fingerprint")?)?),
        "import_graph" => {
            let root = project_files::workspace_root(&arg::<String>(p, "root")?)?;
            let sub: String = arg(p, "folder").unwrap_or_default();
            let dir = root.join(&sub);
            if sub.contains("..") || !dir.is_dir() {
                return Err("folder tidak ada di workspace".into());
            }
            to_value(import_graph::build(&dir))
        }
        "remote_status" => remote_status(),
        "remote_enable" => {
            let on: bool = arg(p, "enabled")?;
            let config = remote_config::set_enabled(on)?;
            if on {
                remote::start(config.port);
            } else {
                remote::stop();
            }
            remote_status()
        }
        "remote_pair" => {
            let (code, until_ms) = remote_config::start_pairing();
            to_value(json!({ "code": code, "until_ms": until_ms }))
        }
        "remote_device_remove" => {
            remote_config::remove_device(&arg::<String>(p, "id")?)?;
            remote_status()
        }
        "remote_serve" => {
            remote_config::serve(remote_config::load().port, arg(p, "on")?)?;
            remote_status()
        }
        other => Err(format!("metode tidak dikenal: {other}")),
    }
}

/// The phone link: switch, server, paired phones, Tailscale.
fn remote_status() -> Result<Value, String> {
    let config = remote_config::load();
    to_value(json!({
        "enabled": config.enabled,
        "running": remote::running(),
        "port": config.port,
        "devices": remote_config::devices(),
        "pairing_until_ms": remote_config::pairing_open(),
        "tailscale": remote_config::tailscale(config.port),
    }))
}

/// Model servers on this PC's loopback (Connector view): up or not.
fn local_models() -> Value {
    use std::net::{SocketAddr, TcpStream};
    use std::time::Duration;
    let up = |port: u16| TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(250)).is_ok();
    Value::Array(
        [("Ollama", 11434u16), ("LM Studio", 1234)]
            .into_iter()
            .map(|(name, port)| json!({ "name": name, "url": format!("127.0.0.1:{port}"), "up": up(port) }))
            .collect(),
    )
}

/// Claude and Codex limits as the panel already reads them (usage.rs).
fn usage() -> Value {
    let u = crate::usage::read(sessions::now_ms());
    let pct = |w: &Option<crate::usage::Window>| w.as_ref().map(|w| w.used_percent.round());
    let row = |agent: &str, p: &Option<crate::usage::Provider>| {
        p.as_ref().map(|p| json!({ "agent": agent, "fiveHour": pct(&p.session), "week": pct(&p.week) }))
    };
    Value::Array([row("claude", &u.claude), row("codex", &u.codex)].into_iter().flatten().collect())
}

/// A design's screen for an agent: its JSON and plain HTML written beside
/// the design, then the HTML captured as a PNG (headless Edge, as the
/// agent's own design tools do). Without a picture the rest still stands.
/// The window a dialog is modal to.
fn owner(window: &WebviewWindow) -> isize {
    #[cfg(windows)]
    return window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    #[cfg(not(windows))]
    {
        let _ = window;
        0
    }
}

async fn pick_folder(window: &WebviewWindow) -> Result<Value, String> {
    let owner = owner(window);
    let picked = tauri::async_runtime::spawn_blocking(move || crate::folder_picker::pick(owner)).await.map_err(|e| e.to_string())??;
    match picked {
        Some(path) => to_value(projects::add(Path::new(&path))?),
        None => Ok(Value::Null),
    }
}

fn window_action(window: &WebviewWindow, action: &str) -> Result<(), String> {
    let result = match action {
        "drag" => window.start_dragging(),
        "minimize" => window.minimize(),
        "maximize" => match window.is_maximized() {
            Ok(true) => window.unmaximize(),
            _ => window.maximize(),
        },
        "close" => window.destroy(),
        _ => return Err("aksi tidak dikenal".into()),
    };
    result.map_err(|e| e.to_string())
}

#[cfg(test)]
mod arg_tests {
    use super::*;

    #[test]
    fn language_command_validates_both_language_choices() {
        for params in [json!({"ui": "fr", "agent": "follow"}), json!({"ui": "en", "agent": "fr"})] {
            let error = call("ui_language_set", &params).unwrap_err();
            assert!(error.starts_with(if params["ui"] == "fr" { "ui:" } else { "agent:" }), "{error}");
        }
    }

    #[test]
    fn input_arguments_can_borrow_the_original_json_storage() {
        let params = json!({ "id": "session", "data": "x".repeat(1024 * 1024), "cols": 120 });
        let data: &str = arg(&params, "data").unwrap();
        assert_eq!(data.as_ptr(), params["data"].as_str().unwrap().as_ptr());
        assert_eq!(arg::<&str>(&params, "id").unwrap(), "session");
        assert_eq!(arg::<u16>(&params, "cols").unwrap(), 120);
        assert_eq!(arg::<String>(&params, "id").unwrap(), "session");
    }

    #[test]
    fn argument_errors_and_optional_defaults_stay_compatible() {
        let params = json!({ "data": false });
        assert_eq!(arg::<Option<bool>>(&params, "active").unwrap(), None);
        assert!(arg::<&str>(&params, "id").unwrap_err().starts_with("id:"));
        assert!(arg::<&str>(&params, "data").unwrap_err().starts_with("data:"));
    }
}
