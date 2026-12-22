use serde_json::json;

use super::*;

fn stitch() -> Def {
    Def { name: "stitch".into(), url: "https://stitch.googleapis.com/mcp".into(), key_header: "X-Goog-Api-Key".into(), ..Def::default() }
}

#[test]
fn a_key_is_named_by_its_variable_never_written() {
    let d = stitch();
    let claude = claude_json(&d);
    assert_eq!(claude["headers"]["X-Goog-Api-Key"], "${JARWO_MCP_STITCH_KEY}");
    assert_eq!(opencode_json(&d)["headers"]["X-Goog-Api-Key"], "{env:JARWO_MCP_STITCH_KEY}");
    let toml = "model = \"x\"\n\n[mcp_servers.stitch]\nurl = \"https://stitch.googleapis.com/mcp\"\n";
    let next = codex_with_headers(toml, &d).unwrap();
    assert!(next.contains("[mcp_servers.stitch]\nenv_http_headers = { \"X-Goog-Api-Key\" = \"JARWO_MCP_STITCH_KEY\" }\nurl ="), "{next}");
    assert_eq!(key_var("my-server.v2"), "JARWO_MCP_MY_SERVER_V2_KEY");
}

#[test]
fn a_command_server_is_written_for_each_cli() {
    let d = Def { name: "context7".into(), command: "npx".into(), args: vec!["-y".into(), "@upstash/context7-mcp".into()], env: [("A".to_string(), "1".to_string())].into(), ..Def::default() };
    assert_eq!(codex_args(&d), ["mcp", "add", "context7", "--env", "A=1", "--", "npx", "-y", "@upstash/context7-mcp"]);
    assert_eq!(claude_json(&d), json!({ "type": "stdio", "command": "npx", "args": ["-y", "@upstash/context7-mcp"], "env": { "A": "1" } }));
    assert_eq!(opencode_json(&d)["command"], json!(["npx", "-y", "@upstash/context7-mcp"]));
    assert!(codex_with_headers("[mcp_servers.context7]\n", &d).is_none());
}

#[test]
fn entries_read_back_from_each_config() {
    let claude = from_json("ctx", &json!({ "type": "stdio", "command": "npx", "args": ["-y", "x"], "env": { "K": "v" } }));
    assert_eq!((claude.command.as_str(), claude.args.len(), claude.env["K"].as_str()), ("npx", 2, "v"));
    let oc = from_json("ctx", &json!({ "type": "local", "command": ["npx", "-y", "x"], "environment": { "K": "v" } }));
    assert_eq!((oc.command.as_str(), oc.args.clone(), oc.env["K"].as_str()), ("npx", vec!["-y".to_string(), "x".to_string()], "v"));
    let toml = "[mcp_servers.ctx]\ncommand = \"npx\"\nargs = [\"-y\", 'x']\n\n[mcp_servers.ctx.env]\nK = \"v\"\n\n[mcp_servers.\"web.site\"]\nurl = \"https://a.b/mcp\" # remote\n\n[profiles.x]\ncommand = \"no\"\n";
    let got = codex_servers(toml);
    assert_eq!(got["ctx"].args, vec!["-y", "x"]);
    assert_eq!(got["ctx"].env["K"], "v");
    assert_eq!(got["web.site"].url, "https://a.b/mcp");
    assert_eq!(got.len(), 2);
}

#[test]
fn opencode_gets_its_entry_with_the_rest_as_written() {
    let entry = json!({ "type": "remote", "url": "u" });
    let with = opencode_with("{\n  // mine\n  \"mcp\": {\n    \"a\": {}\n  }\n}\n", "b", &entry).unwrap();
    let v: Value = serde_json::from_str(&strip_comments(&with)).unwrap();
    assert!(with.contains("// mine"));
    assert_eq!(v["mcp"]["b"]["url"], "u");
    assert!(v["mcp"]["a"].is_object());
    let fresh = opencode_with("{\n  \"$schema\": \"s\"\n}\n", "b", &entry).unwrap();
    let v: Value = serde_json::from_str(&fresh).unwrap();
    assert_eq!((v["$schema"].as_str(), v["mcp"]["b"]["type"].as_str()), (Some("s"), Some("remote")));
    let empty: Value = serde_json::from_str(&opencode_with("{\"mcp\": {}}", "b", &entry).unwrap()).unwrap();
    assert_eq!(empty["mcp"]["b"]["url"], "u");
}

#[test]
fn what_the_owner_types_is_understood() {
    assert_eq!(split_secret("X-Goog-Api-Key: abc"), ("X-Goog-Api-Key".into(), "abc".into()));
    assert_eq!(split_secret("sk-123"), ("Authorization".into(), "Bearer sk-123".into()));
    assert_eq!(words("npx -y \"@scope/my server\""), ["npx", "-y", "@scope/my server"]);
    assert!(valid_name("context7") && !valid_name("a b") && !valid_name(""));
    assert_eq!(strip_comments("{\"u\": \"http://x\" // c\n}"), "{\"u\": \"http://x\" \n}\n");
}

#[test]
fn a_key_in_a_command_or_address_is_not_shown() {
    let cmd = |args: &[&str]| Def { name: "x".into(), command: "npx".into(), args: args.iter().map(|a| a.to_string()).collect(), ..Def::default() };
    assert_eq!(shown(&cmd(&["-y", "@upstash/context7-mcp", "--api-key", "abc123"])), "npx -y @upstash/context7-mcp --api-key •••");
    assert_eq!(shown(&cmd(&["--token=abc", "API_KEY=zzz", "--port", "8080"])), "npx --token=••• API_KEY=••• --port 8080");
    assert_eq!(shown(&cmd(&["sk-proj-0123456789abcdef", r"D:\tools\server.mjs", "mcp"])), r"npx ••• D:\tools\server.mjs mcp");
    assert_eq!(shown(&cmd(&["-y", "@modelcontextprotocol/server-sequential-thinking"])), "npx -y @modelcontextprotocol/server-sequential-thinking");
    let url = Def { name: "x".into(), url: "https://a.b/mcp?api_key=s3cr3t&region=eu".into(), ..Def::default() };
    assert_eq!(shown(&url), "https://a.b/mcp?api_key=•••&region=eu");
}
