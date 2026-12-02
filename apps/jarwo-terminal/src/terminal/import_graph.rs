//! Which file uses which, for the Import Graph view: Rust (`mod`, `use
//! crate::` / `super::`), TypeScript/JavaScript (relative `import`,
//! `export … from`, `require`, `import()`), Python (relative and
//! in-project `from … import`). Only edges between files of the folder are
//! kept; packages from outside are left out. Read as text, line by line —
//! no compiler, so a clever macro or path alias may be missed.

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::project_files::{has_ext, rel, walk};

const MAX_FILES: usize = 800;
const MAX_DEPTH: usize = 9;
const EXTS: &[&str] = &["rs", "ts", "tsx", "js", "jsx", "mjs", "cjs", "py"];
const JS_TRY: &[&str] = &["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", "/index.ts", "/index.tsx", "/index.js"];

#[derive(Serialize)]
pub struct Node {
    /// Path relative to the folder.
    pub id: String,
    pub lang: &'static str,
    pub lines: usize,
}

#[derive(Serialize)]
pub struct Graph {
    pub nodes: Vec<Node>,
    /// (from, to): `from` uses `to`.
    pub edges: Vec<(String, String)>,
    /// The folder had more files than were read.
    pub truncated: bool,
}

pub fn build(dir: &Path) -> Graph {
    let files = walk(dir, MAX_DEPTH, MAX_FILES, &|p| has_ext(p, EXTS));
    let known: HashSet<PathBuf> = files.iter().cloned().collect();
    let mut nodes = Vec::new();
    let mut edges = BTreeMap::new();
    for file in &files {
        let Ok(text) = std::fs::read_to_string(file) else { continue };
        let lang = lang(file);
        nodes.push(Node { id: rel(dir, file), lang, lines: text.lines().count() });
        for target in targets(file, &text, lang, dir) {
            if let Some(found) = target.into_iter().find(|t| known.contains(t)) {
                if &found != file {
                    edges.insert((rel(dir, file), rel(dir, &found)), ());
                }
            }
        }
    }
    Graph { truncated: files.len() >= MAX_FILES, nodes, edges: edges.into_keys().collect() }
}

fn lang(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or_default() {
        "rs" => "rust",
        "py" => "python",
        _ => "js",
    }
}

/// For each import in the file: the paths it may resolve to, best first.
fn targets(file: &Path, text: &str, lang: &str, dir: &Path) -> Vec<Vec<PathBuf>> {
    let here = file.parent().unwrap_or(dir);
    match lang {
        "rust" => rust_targets(file, text),
        "python" => text.lines().filter_map(|l| python_spec(l.trim())).map(|spec| python_paths(here, dir, &spec)).collect(),
        _ => text.lines().flat_map(js_specs).filter(|s| s.starts_with('.')).map(|s| JS_TRY.iter().map(|ext| normal(&here.join(format!("{s}{ext}")))).collect()).collect(),
    }
}

/// `./x` and `../y` without the dots, so it matches the walked paths.
fn normal(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    out
}

/// Quoted module names after `from`, bare `import "x"`, `require(` and `import(`.
pub fn js_specs(line: &str) -> Vec<String> {
    let line = line.trim();
    if line.starts_with("//") || line.starts_with('*') {
        return Vec::new();
    }
    let mut out = Vec::new();
    for key in [" from ", "import ", "require(", "import("] {
        let mut rest = line;
        while let Some(at) = rest.find(key) {
            rest = &rest[at + key.len()..];
            let trimmed = rest.trim_start();
            if let Some(q) = trimmed.chars().next().filter(|c| matches!(c, '"' | '\'' | '`')) {
                if let Some(end) = trimmed[1..].find(q) {
                    out.push(trimmed[1..1 + end].to_string());
                }
            }
        }
    }
    out.sort();
    out.dedup();
    out
}

/// `from .a.b import c` → ".a.b"; `import a.b` → "a.b".
pub fn python_spec(line: &str) -> Option<String> {
    let rest = line.strip_prefix("from ").or_else(|| line.strip_prefix("import "))?;
    let spec = rest.split([' ', ',']).next()?.to_string();
    (!spec.is_empty()).then_some(spec)
}

fn python_paths(here: &Path, dir: &Path, spec: &str) -> Vec<PathBuf> {
    let dots = spec.chars().take_while(|c| *c == '.').count();
    let mut base = if dots > 0 { here.to_path_buf() } else { dir.to_path_buf() };
    for _ in 1..dots.max(1) {
        base.pop();
    }
    let module = spec[dots..].replace('.', "/");
    let stem = if module.is_empty() { base.clone() } else { base.join(&module) };
    vec![stem.with_extension("py"), stem.join("__init__.py")]
}

/// `mod x;` → x.rs / x/mod.rs beside the file (or in its own folder for a
/// non-root module); `use crate::a` / `use super::a` → the module file.
fn rust_targets(file: &Path, text: &str) -> Vec<Vec<PathBuf>> {
    let here = file.parent().unwrap_or(Path::new(""));
    let stem = file.file_stem().and_then(|s| s.to_str()).unwrap_or_default();
    let owns_folder = matches!(stem, "main" | "lib" | "mod");
    let module_dir = if owns_folder { here.to_path_buf() } else { here.join(stem) };
    let crate_root = crate_src(file);
    let mut out = Vec::new();
    for line in text.lines().map(str::trim) {
        let line = line.strip_prefix("pub ").or_else(|| line.strip_prefix("pub(crate) ")).or_else(|| line.strip_prefix("pub(super) ")).unwrap_or(line);
        if let Some(name) = line.strip_prefix("mod ").and_then(|r| r.strip_suffix(';')) {
            out.push(vec![module_dir.join(format!("{name}.rs")), module_dir.join(name).join("mod.rs")]);
        } else if let Some(path) = line.strip_prefix("use ") {
            let (head, tail) = path.split_once("::").unwrap_or((path, ""));
            let base = match head {
                "crate" => crate_root.clone(),
                "super" if owns_folder => here.parent().map(Path::to_path_buf),
                "super" => Some(here.to_path_buf()),
                _ => continue,
            };
            let Some(base) = base else { continue };
            for item in use_items(tail) {
                let segs: Vec<&str> = item.split("::").collect();
                let first = segs[0];
                let mut tries = vec![base.join(format!("{first}.rs")), base.join(first).join("mod.rs")];
                if let Some(second) = segs.get(1).filter(|s| !s.is_empty()) {
                    tries.insert(0, base.join(first).join(format!("{second}.rs")));
                }
                out.push(tries);
            }
        }
    }
    out
}

/// `a::b;` → ["a::b"]; `{a, b::c, self}` → ["a", "b::c"] (one level of braces).
pub fn use_items(tail: &str) -> Vec<String> {
    let tail = tail.trim().trim_end_matches(';');
    let inner = tail.strip_prefix('{').map(|t| t.trim_end_matches('}')).unwrap_or(tail);
    let clean = |s: &str| s.split(" as ").next().unwrap_or("").trim().trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != ':').to_string();
    let mut out = Vec::new();
    let mut depth = 0;
    let mut start = 0;
    for (i, c) in inner.char_indices() {
        match c {
            '{' => depth += 1,
            '}' => depth -= 1,
            ',' if depth == 0 => {
                out.push(clean(&inner[start..i]));
                start = i + 1;
            }
            _ => {}
        }
    }
    out.push(clean(&inner[start..]));
    out.into_iter().map(|s| s.split("::{").next().unwrap_or("").to_string()).filter(|s| !s.is_empty() && s != "self" && s != "*").collect()
}

/// The folder of the crate's main.rs / lib.rs above `file`.
fn crate_src(file: &Path) -> Option<PathBuf> {
    file.ancestors().skip(1).take(8).find(|d| d.join("main.rs").is_file() || d.join("lib.rs").is_file()).map(Path::to_path_buf)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_js_imports() {
        assert_eq!(js_specs(r#"import { a } from "./a";"#), ["./a"]);
        assert_eq!(js_specs(r#"export * from '../b'"#), ["../b"]);
        assert_eq!(js_specs(r#"import "./c.css";"#), ["./c.css"]);
        assert_eq!(js_specs(r#"const d = require("./d"), e = await import("./e");"#), ["./d", "./e"]);
        assert!(js_specs("// import x from './no'").is_empty());
    }

    #[test]
    fn reads_python_imports() {
        assert_eq!(python_spec("from .db import open").as_deref(), Some(".db"));
        assert_eq!(python_spec("import myapp.security").as_deref(), Some("myapp.security"));
        let paths = python_paths(Path::new("/p/pkg"), Path::new("/p"), "..util");
        assert_eq!(paths[0], Path::new("/p/util.py"));
    }

    #[test]
    fn reads_rust_use_lists() {
        assert_eq!(use_items("{design_server, diagram::save, self};"), ["design_server", "diagram::save"]);
        assert_eq!(use_items("handoff::{self, Choice};"), ["handoff"]);
        assert_eq!(use_items("x as y;"), ["x"]);
    }

    #[test]
    fn resolves_dots() {
        assert_eq!(normal(Path::new("/a/b/./../c/x.ts")), Path::new("/a/c/x.ts"));
    }
}
