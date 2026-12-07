//! A workspace's files over HTTP on 127.0.0.1 only, for Edge to take pictures
//! of a page (domains/design/capture.rs): a canvas screen, or a screen the agent shows.
//! URLs carry a random token (other programs on the PC and web pages cannot
//! guess them), only GET/HEAD, and nothing outside the workspace is served.

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use rand::Rng;

const MAX_FILE: u64 = 64 * 1024 * 1024;

struct Server {
    port: u16,
    token: String,
    /// Workspace roots, by the number in the URL.
    roots: Mutex<Vec<PathBuf>>,
}

static SERVER: OnceLock<Result<Server, String>> = OnceLock::new();

fn server() -> Result<&'static Server, String> {
    SERVER
        .get_or_init(|| {
            let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
            let port = listener.local_addr().map_err(|e| e.to_string())?.port();
            let token: String = rand::thread_rng().sample_iter(&rand::distributions::Alphanumeric).take(24).map(char::from).collect();
            std::thread::spawn(move || {
                for stream in listener.incoming().flatten() {
                    std::thread::spawn(move || {
                        let _ = handle(stream);
                    });
                }
            });
            Ok(Server { port, token, roots: Mutex::new(Vec::new()) })
        })
        .as_ref()
        .map_err(|e| e.clone())
}

/// The URL of `file` (workspace-relative) in `root`, starting the server.
pub fn url(root: &Path, file: &str) -> Result<String, String> {
    let s = server()?;
    let mut roots = s.roots.lock().unwrap();
    let index = roots.iter().position(|r| r == root).unwrap_or_else(|| {
        roots.push(root.to_path_buf());
        roots.len() - 1
    });
    let encoded: Vec<String> = file.split('/').map(encode).collect();
    Ok(format!("http://127.0.0.1:{}/{}/{index}/{}", s.port, s.token, encoded.join("/")))
}

fn handle(mut stream: TcpStream) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    // Headers are read and ignored.
    let mut header = String::new();
    while reader.read_line(&mut header)? > 2 {
        header.clear();
    }
    let mut parts = line.split_whitespace();
    let (method, target) = (parts.next().unwrap_or_default(), parts.next().unwrap_or_default());
    if method != "GET" && method != "HEAD" {
        return respond(&mut stream, 405, "text/plain", b"", false);
    }
    let path = target.split(['?', '#']).next().unwrap_or_default();
    match resolve(path) {
        Some(Target::File(file)) => {
            let Ok(meta) = file.metadata() else { return respond(&mut stream, 404, "text/plain", b"tidak ada", false) };
            if meta.len() > MAX_FILE {
                return respond(&mut stream, 413, "text/plain", b"terlalu besar", false);
            }
            let bytes = std::fs::read(&file)?;
            respond(&mut stream, 200, mime(&file), &bytes, method == "HEAD")
        }
        None => respond(&mut stream, 404, "text/plain", b"tidak ada", false),
    }
}

enum Target {
    File(PathBuf),
}

/// `/<token>/<root>/<path>` → a file inside that root, or nothing.
fn resolve(path: &str) -> Option<Target> {
    let s = server().ok()?;
    let rest = path.strip_prefix('/')?.strip_prefix(s.token.as_str())?.strip_prefix('/')?;
    let (index, file) = rest.split_once('/').unwrap_or((rest, ""));
    let root = s.roots.lock().unwrap().get(index.parse::<usize>().ok()?)?.clone();
    let decoded = decode(file)?;
    if decoded.split(['/', '\\']).any(|seg| seg == "..") {
        return None;
    }
    let mut full = root.join(decoded.trim_start_matches(['/', '\\']));
    if full.is_dir() {
        full = full.join("index.html");
    }
    // Symlinks and junctions may not lead out of the workspace either.
    let real = full.canonicalize().ok()?;
    (real.starts_with(&root) && real.is_file()).then_some(Target::File(real))
}

fn respond(stream: &mut TcpStream, code: u16, mime: &str, body: &[u8], head_only: bool) -> std::io::Result<()> {
    let reason = match code {
        200 => "OK",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "Error",
    };
    write!(
        stream,
        "HTTP/1.1 {code} {reason}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    if !head_only {
        stream.write_all(body)?;
    }
    stream.flush()
}

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase().as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn encode(segment: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(segment.len());
    for b in segment.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            out.push(char::from(b));
        } else {
            out.push('%');
            out.push(char::from(HEX[(b >> 4) as usize]));
            out.push(char::from(HEX[(b & 15) as usize]));
        }
    }
    out
}

fn decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = std::str::from_utf8(bytes.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_round_trip() {
        assert_eq!(decode(&encode("halaman baru.html")).as_deref(), Some("halaman baru.html"));
        assert_eq!(decode("%2e%2e"), Some("..".into()));
        assert_eq!(decode("%zz"), None);
        assert_eq!(encode("AZaz09-._~"), "AZaz09-._~");
        assert_eq!(encode("a/雪 +%.html"), "a%2F%E9%9B%AA%20%2B%25.html");
        assert_eq!(decode(&encode("a/雪 +%.html")).as_deref(), Some("a/雪 +%.html"));
    }
}
