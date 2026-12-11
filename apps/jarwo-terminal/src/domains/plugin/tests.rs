use std::path::PathBuf;

use super::catalog;
use super::mine::valid_url;
use super::model::{find, read, safe_id, safe_path, support, Manifest, Origin, Support};

/// A folder for one test, removed at the end.
struct Dir(PathBuf);

impl Dir {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("jarwo-plugin-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Dir(dir)
    }

    fn write(&self, path: &str, text: &str) {
        let file = self.0.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn kinds(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

#[test]
fn support_says_what_works() {
    assert_eq!(support(&kinds(&["themes", "panels"]), &kinds(&["agent:read"]), false), (Support::Ok, vec![]));
    assert_eq!(support(&kinds(&["panels", "fonts"]), &[], false), (Support::Part, kinds(&["fonts"])));
    assert_eq!(support(&kinds(&["panels"]), &kinds(&["automation:read"]), true), (Support::Part, kinds(&["automation:read"])));
    assert_eq!(support(&[], &[], true).0, Support::Ok);
    assert_eq!(support(&kinds(&["fonts"]), &[], false).0, Support::No);
    assert_eq!(support(&[], &[], false).0, Support::No);
}

#[test]
fn ids_paths_and_addresses_cannot_leave_their_place() {
    for id in ["", "..", "a/b", "a\\b", ".x", "-x", "a..b", "x."] {
        assert!(!safe_id(id), "{id}");
    }
    assert!(safe_id("stablyai.orca-prisma"));
    for path in ["", "/x", "a/../b", "..", "C:/x", "a\\b", "a//b", "-x", "a/."] {
        assert!(!safe_path(path), "{path}");
    }
    assert!(safe_path("plugins/prisma"));
    for url in ["file:///x", "ext::sh -c x", "--upload-pack=x", "http://x/y", "https://u:p@x/y", "https://x/a b", "C:/x"] {
        assert!(!valid_url(url), "{url}");
    }
    assert!(valid_url("https://github.com/acme/plugins.git") && valid_url("git@github.com:acme/plugins.git"));
}

#[test]
fn a_file_outside_the_plugin_is_never_read() {
    let dir = Dir::new("outside");
    dir.write("secret.txt", "x");
    dir.write("plugin/in.txt", "ok");
    assert_eq!(read(&dir.0.join("plugin"), "in.txt", 10).unwrap(), b"ok");
    assert!(read(&dir.0.join("plugin"), "../secret.txt", 10).is_err());
    assert!(read(&dir.0.join("plugin"), "in.txt", 1).is_err());
}

#[test]
fn plugins_are_found_in_a_repo_and_read() {
    let dir = Dir::new("find");
    dir.write("plugins/a/orca-plugin.json", r#"{"id":"a","name":"Alpha","version":"1.0.0","execution":"data","contributes":{"themes":[{"id":"x"}],"panels":[]}}"#);
    dir.write("plugins/b/orca-plugin.json", "not json");
    dir.write("node_modules/c/orca-plugin.json", r#"{"id":"c"}"#);
    let found = find(&dir.0);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].0, "plugins/a");
    assert_eq!(found[0].1.kinds(), kinds(&["themes"]));
    dir.write("bad/orca-plugin.json", r#"{"id":"../x"}"#);
    assert!(Manifest::load(&dir.0.join("bad")).is_err());
}

#[test]
fn more_than_looks_needs_permission_and_asks_again_when_it_grows() {
    let dir = Dir::new("consent");
    let load = |json: &str| {
        dir.write("orca-plugin.json", json);
        Manifest::load(&dir.0).unwrap()
    };
    assert!(!load(r#"{"id":"a","execution":"data","contributes":{"themes":[{"id":"x"}]}}"#).asks());
    let panel = load(r#"{"id":"a","version":"1","execution":"sandboxed-ui","contributes":{"panels":[{"id":"x"}]},"capabilities":[{"kind":"agent:read"}]}"#);
    assert!(panel.asks() && !panel.runs_code());
    let newer = load(r#"{"id":"a","version":"2","execution":"sandboxed-ui","contributes":{"panels":[{"id":"x"},{"id":"y"}]},"capabilities":[{"kind":"agent:read"}]}"#);
    assert_eq!(panel.fingerprint(), newer.fingerprint());
    let more = load(r#"{"id":"a","version":"3","execution":"trusted-worker","main":"m.mjs","contributes":{},"capabilities":[{"kind":"agent:read"},{"kind":"terminal:send"}]}"#);
    assert!(more.runs_code() && more.fingerprint() != panel.fingerprint());
}

#[test]
fn a_catalog_entry_that_is_not_sound_is_left_out() {
    let entry = |id: &str, url: &str, commit: &str| format!(r#"{{"id":"{id}","source":{{"kind":"git","url":"{url}"}},"releases":[{{"version":"1.0.0","commit":"{commit}","execution":"data","contributes":[{{"kind":"themes"}}]}}]}}"#);
    let sha = "a".repeat(40);
    let json = format!(r#"{{"plugins":[{},{},{},{},{{"id":1}}]}}"#, entry("a.b", "https://x/y", &sha), entry("../b", "https://x/y", &sha), entry("a.c", "ext::x", &sha), entry("a.d", "https://x/y", "main"));
    let list = catalog::parse(json.as_bytes()).unwrap();
    assert_eq!(list.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["a.b"]);
}

/// The real catalogs and real installs (network, git), in a folder of its own:
/// `cargo test orca_live -- --ignored --nocapture`.
#[test]
#[ignore]
fn orca_live() {
    let state = Dir::new("live");
    std::env::set_var("LOCALAPPDATA", &state.0);
    let list = catalog::list(true).unwrap();
    let count = |o, s| list.plugins.iter().filter(|p| p.origin == o && p.support == s).count();
    for o in [Origin::Orca, Origin::Community] {
        println!("{o:?}: ok {} part {} no {}", count(o, Support::Ok), count(o, Support::Part), count(o, Support::No));
    }
    for id in ["stablyai.orca-tokyo-night-theme", "stablyai.orca-material-icons", "stablyai.orca-prisma"] {
        super::install(Origin::Orca, id, "", None).unwrap();
    }
    super::install(Origin::Orca, "stablyai.orca-excalidraw", "", None).unwrap();
    let community = list.plugins.iter().find(|p| p.origin == Origin::Community && p.support == Support::Ok).unwrap();
    super::install(Origin::Community, &community.id, "", None).unwrap();
    super::choose("theme", "stablyai.orca-tokyo-night-theme/app:tokyo-night").unwrap();
    super::choose("icons", "stablyai.orca-material-icons/material").unwrap();
    let content = super::content::load();
    let (theme, icons) = (content.theme.unwrap(), content.icons.unwrap());
    println!("theme {} ({}), {} icons, {} syntaxes", theme.name, theme.base, icons.files.len(), content.syntaxes.len());
    assert!(theme.terminal.is_object() && icons.files.len() > 50 && !content.syntaxes.is_empty());
    if let Ok(out) = std::env::var("PLUGIN_FIXTURE") {
        let overview = serde_json::to_value(super::mine::overview(false)).unwrap();
        std::fs::write(out, serde_json::to_vec(&serde_json::json!({ "content": super::content::load(), "catalog": list, "overview": overview })).unwrap()).unwrap();
    }
    assert!(catalog::cover(Origin::Orca, "stablyai.orca-prisma").unwrap().starts_with("data:image/"));
    super::remove("stablyai.orca-tokyo-night-theme").unwrap();
    assert!(super::content::load().theme.is_none());
}
