//! Where plugins' panels and editors are served from: a small web server on
//! this PC only, a host of its own per plugin (`http://p….localhost:port`),
//! so each has its own storage and none is the app's own address. Every
//! answer carries a policy that lets a panel reach nothing but its plugin's
//! files.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{LazyLock, Mutex, OnceLock};
use std::time::Duration;

use serde_json::json;
use sha2::{Digest, Sha256};

use super::active::{self, Active};
use super::model::{read, safe_path};
use super::{events, log};

const MAX_FILE: u64 = 32 * 1024 * 1024;
const MAX_SOURCE: u64 = 1024 * 1024;
const POLICY: &str = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors http://tauri.localhost https://tauri.localhost tauri://localhost";
/// What Jarwo puts first in every page: the `orca` object, and where `import 'orca'` goes.
const HEAD: &str = r#"<script type="importmap">{"imports":{"orca":"/__orca/orca.js","orca/jsx-runtime":"/__orca/orca.js","orca/jsx-dev-runtime":"/__orca/orca.js"}}</script><script src="/__orca/frame.js"></script>"#;
const SCRIPTS: [&str; 4] = [".ts", ".tsx", ".mts", ".jsx"];

static PORT: OnceLock<u16> = OnceLock::new();

fn slug(id: &str) -> String {
    let hash = Sha256::digest(id.as_bytes());
    format!("p{}", hash.iter().take(8).map(|b| format!("{b:02x}")).collect::<String>())
}

/// A plugin's address, "" when the server could not start.
pub fn origin(id: &str) -> String {
    PORT.get().map(|port| format!("http://{}.localhost:{port}", slug(id))).unwrap_or_default()
}

pub fn start() {
    let Ok(listener) = TcpListener::bind(("127.0.0.1", 0)) else {
        tracing::error!("plugin panels: no port on this PC");
        return;
    };
    let Ok(address) = listener.local_addr() else { return };
    let _ = PORT.set(address.port());
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            std::thread::spawn(move || {
                let _ = answer(stream);
            });
        }
    });
}

struct Reply {
    status: &'static str,
    kind: &'static str,
    body: Vec<u8>,
}

fn reply(kind: &'static str, body: impl Into<Vec<u8>>) -> Reply {
    Reply { status: "200 OK", kind, body: body.into() }
}

fn missing() -> Reply {
    Reply { status: "404 Not Found", kind: "text/plain; charset=utf-8", body: b"tidak ada".to_vec() }
}

fn answer(mut stream: TcpStream) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    let mut reader = BufReader::new(stream.try_clone()?.take(32 * 1024));
    let mut first = String::new();
    reader.read_line(&mut first)?;
    let mut host = String::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("host") {
                host = value.trim().to_lowercase();
            }
        }
    }
    let mut words = first.split_whitespace();
    let (method, target) = (words.next().unwrap_or_default(), words.next().unwrap_or_default());
    let out = if matches!(method, "GET" | "HEAD") { serve(&host, target) } else { missing() };
    let head = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nContent-Security-Policy: {POLICY}\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nX-DNS-Prefetch-Control: off\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        out.status,
        out.kind,
        out.body.len()
    );
    stream.write_all(head.as_bytes())?;
    if method == "GET" {
        stream.write_all(&out.body)?;
    }
    stream.flush()
}

fn serve(host: &str, target: &str) -> Reply {
    let name = host.split('.').next().unwrap_or_default();
    let Some(port) = PORT.get() else { return missing() };
    if host != format!("{name}.localhost:{port}") {
        return missing();
    }
    let path = decode(target.split(['?', '#']).next().unwrap_or_default());
    let path = path.trim_start_matches('/');
    if let Some(own) = path.strip_prefix("__orca/") {
        return match events::asset(&format!("plugin-frame/{own}")) {
            Some(body) => reply("text/javascript; charset=utf-8", body),
            None => missing(),
        };
    }
    match active::all().into_iter().find(|p| slug(&p.id) == name) {
        Some(p) => file(&p, path),
        None => missing(),
    }
}

/// `%20` and the like, as UTF-8.
fn decode(path: &str) -> String {
    let bytes = path.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = (bytes[i] == b'%').then(|| path.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(h, 16).ok());
        out.push(hex.unwrap_or(bytes[i]));
        i += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn kind(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or_default().to_ascii_lowercase().as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" | "cjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "map" => "application/json",
        "wasm" => "application/wasm",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn file(p: &Active, path: &str) -> Reply {
    // A panel whose entry is a script: a page that runs it.
    if let Some(entry) = path.strip_prefix("__page/") {
        return reply("text/html; charset=utf-8", page(p, entry));
    }
    let Some(path) = exact(&p.dir, path) else { return missing() };
    if SCRIPTS.iter().any(|end| path.ends_with(end)) {
        return reply("text/javascript; charset=utf-8", script(p, &path));
    }
    let Ok(bytes) = read(&p.dir, &path, MAX_FILE) else { return missing() };
    let kind = kind(&path);
    if kind.starts_with("text/html") {
        return reply(kind, with_head(&String::from_utf8_lossy(&bytes)));
    }
    reply(kind, bytes)
}

/// The file an import names: itself, or with the ending it left out.
fn exact(dir: &Path, path: &str) -> Option<String> {
    let there = |p: &str| safe_path(p) && dir.join(p).is_file();
    if there(path) {
        return Some(path.into());
    }
    let stem = [".mjs", ".js", ".jsx"].iter().find_map(|e| path.strip_suffix(e));
    let ends = [".tsx", ".ts", ".jsx", ".js", ".mts", ".mjs", "/index.tsx", "/index.ts", "/index.js"];
    std::iter::once(path).chain(stem).flat_map(|b| ends.map(|end| format!("{b}{end}"))).find(|p| there(p))
}

/// The page as the plugin wrote it, with Jarwo's part before anything of its own.
fn with_head(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let after = |tag: &str| lower.find(tag).and_then(|at| lower[at..].find('>').map(|end| at + end + 1));
    match after("<head>").or_else(|| after("<head ")).or_else(|| after("<html")).or_else(|| after("<!doctype")) {
        Some(at) => format!("{}{HEAD}{}", &html[..at], &html[at..]),
        None => format!("<!doctype html>{HEAD}{html}"),
    }
}

fn page(p: &Active, entry: &str) -> String {
    let entry = entry.replace(['"', '\'', '<', '>', '&', '\\', '`'], "");
    let parts = p.manifest.list("panels").iter().any(|x| x["entry"] == entry.as_str() && x["ui"] == "components");
    // A panel of components exports its component; another script just runs.
    let run = if parts { format!("import {{ boot }} from 'orca'; boot(() => import('/{entry}'))") } else { format!("import '/{entry}'") };
    format!("<!doctype html><html><head><meta charset=\"utf-8\">{HEAD}</head><body><div id=\"root\"></div><script type=\"module\">{run}</script></body></html>")
}

// ── TypeScript and JSX ──────────────────────────────────────────────────────

type Compiled = Result<String, String>;

/// Scripts the window is compiling, and those it compiled (by their hash).
static WAITING: LazyLock<Mutex<HashMap<u64, Sender<Compiled>>>> = LazyLock::new(Mutex::default);
static DONE: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Mutex::default);

/// The window compiled a script.
pub fn compiled(id: u64, result: Compiled) {
    if let Some(tx) = WAITING.lock().unwrap().remove(&id) {
        let _ = tx.send(result);
    }
}

/// A `.ts`/`.tsx` file as JavaScript; one that cannot be read becomes a script that says so.
fn script(p: &Active, path: &str) -> String {
    let code = read(&p.dir, path, MAX_SOURCE).map(|b| String::from_utf8_lossy(&b).into_owned()).and_then(|source| compile(path, &source));
    code.unwrap_or_else(|e| {
        log::add(&p.id, "error", &format!("{path}: {e}"));
        format!("throw new Error({})", json!(format!("{path}: {e}")))
    })
}

fn compile(path: &str, source: &str) -> Compiled {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let key: String = Sha256::digest(format!("{path}\0{source}")).iter().map(|b| format!("{b:02x}")).collect();
    if let Some(code) = DONE.lock().unwrap().get(&key) {
        return Ok(code.clone());
    }
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = channel();
    WAITING.lock().unwrap().insert(id, tx);
    events::emit("plugin-compile", json!({ "id": id, "path": path, "source": source }));
    let code = rx.recv_timeout(Duration::from_secs(15)).unwrap_or_else(|_| {
        WAITING.lock().unwrap().remove(&id);
        Err("tidak selesai disiapkan".into())
    })?;
    let mut done = DONE.lock().unwrap();
    if done.len() > 500 {
        done.clear();
    }
    done.insert(key, code.clone());
    Ok(code)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jarwos_part_comes_before_the_plugins_own() {
        let html = with_head("<!doctype html><html><head><script>x</script></head></html>");
        assert!(html.find("frame.js").unwrap() < html.find("<script>x").unwrap());
        assert!(with_head("<p>hi</p>").contains("frame.js"));
        assert!(with_head("<html><header>x</header></html>").starts_with("<html><script"));
    }

    #[test]
    fn addresses_are_one_per_plugin_and_decoded() {
        assert_ne!(slug("a.b"), slug("a.c"));
        assert_eq!(decode("a%20b/%C3%A9%zz"), "a b/é%zz");
        assert!(serve("evil.com", "/x").status.starts_with("404"));
    }
}
