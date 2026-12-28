//! How much of the owner's Claude Code / Codex plan is left: the session
//! (5 h) and weekly windows, when they reset, and recent token use — for the
//! status bar and the phone's "Pemakaian" page.
//!
//! Read from what the CLIs already write on this PC; no login token is ever
//! touched and nothing is asked of any API:
//!
//! - **Codex** logs every turn to `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`
//!   (`$CODEX_HOME` respected). Its `token_count` events carry
//!   `rate_limits.primary/secondary` (`used_percent`, `window_minutes`,
//!   `resets_at` in epoch seconds; older builds `resets_in_seconds`) and the
//!   session's token totals.
//! - **Claude Code** only exposes its limits to a status line command (stdin
//!   JSON `rate_limits.five_hour/seven_day.{used_percentage,resets_at}`, the
//!   numbers its `/usage` screen shows). Opt-in from the panel: a console
//!   PowerShell collector on Windows (legacy `--statusline` elsewhere) stores numbers in
//!   `~/.jarwo-buddy/claude-usage.json` and runs the owner's previous status
//!   line, if any, so their bar looks the same. Turning it off restores it.
//!
//! The numbers are as fresh as the last use of each CLI on this PC; a window
//! whose reset time has passed is shown as reset.

pub mod live;
pub mod sessions;
pub mod tokens;

use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::helpers::time::now_ms;

const POLL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Window {
    pub used_percent: f64,
    /// Epoch ms; `None` when the CLI did not say.
    pub resets_at_ms: Option<u64>,
    /// The reset time has passed since the CLI last reported.
    pub reset_since: bool,
    /// Provider-reported window length, not guessed from primary/secondary.
    pub window_minutes: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Provider {
    /// 5-hour window.
    pub session: Option<Window>,
    pub week: Option<Window>,
    /// E.g. Codex Free's 30-day window; this is NOT a weekly limit.
    pub other: Option<Window>,
    /// When the CLI last reported these numbers (epoch ms).
    pub updated_ms: u64,
    /// Tokens: Claude = the last session's total, Codex = today's total.
    pub tokens: Option<u64>,
    pub tokens_label: &'static str,
    /// Claude: context window used in the last session.
    pub context_percent: Option<f64>,
    /// Tokens per local day, the last 7 days, oldest first (usage_live).
    pub daily_tokens: Option<Vec<u64>>,
    /// Where the limits came from: "app-server", "log", "status line".
    pub source: &'static str,
    /// The plan the CLI is logged in with ("free", "plus", "pro", …), when
    /// it says — a different account than the browser shows is the usual
    /// reason the numbers disagree.
    pub plan: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Usage {
    pub claude: Option<Provider>,
    pub codex: Option<Provider>,
    /// The Claude status line bridge is installed.
    pub claude_statusline: bool,
    /// `claude --version` on this PC, to explain missing limits.
    pub claude_version: Option<String>,
    /// Opt-in reader of the account's usage (usage_live) is on.
    pub claude_account: bool,
    /// Its last problem, if any.
    pub claude_account_error: Option<String>,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

fn window(used_percent: f64, resets_at_ms: Option<u64>, now: u64) -> Window {
    let reset_since = resets_at_ms.is_some_and(|at| at <= now);
    Window { used_percent: if reset_since { 0.0 } else { used_percent.clamp(0.0, 100.0) }, resets_at_ms, reset_since, window_minutes: None }
}

// ---------- Codex ----------

fn codex_sessions() -> Option<PathBuf> {
    let root = std::env::var_os("CODEX_HOME").map(PathBuf::from).or_else(|| home().map(|h| h.join(".codex")))?;
    Some(root.join("sessions"))
}

/// Newest-first rollout files of the last few days (dated folders).
fn recent_rollouts(sessions: &Path) -> Vec<PathBuf> {
    let mut days: Vec<PathBuf> = Vec::new();
    for year in read_sorted(sessions).into_iter().rev().take(2) {
        for month in read_sorted(&year).into_iter().rev().take(2) {
            days.extend(read_sorted(&month).into_iter().rev().take(3));
        }
    }
    days.sort();
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = days
        .iter()
        .rev()
        .take(3)
        .flat_map(|d| read_sorted(d))
        .filter(|p| p.extension().is_some_and(|e| e == "jsonl"))
        .filter_map(|p| Some((p.metadata().ok()?.modified().ok()?, p)))
        .collect();
    files.sort_by_key(|x| std::cmp::Reverse(x.0));
    files.into_iter().map(|(_, p)| p).collect()
}

fn read_sorted(dir: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.filter_map(|e| e.ok().map(|e| e.path())).collect()).unwrap_or_default();
    out.sort();
    out
}

/// Last token totals plus the latest reported account-limit windows in a
/// rollout's tail. An empty/partial event must not erase a known window.
fn last_token_count(path: &Path) -> Option<(Value, u64)> {
    let text = tail(path, 1024 * 1024)?;
    let modified = path
        .metadata()
        .ok()?
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_millis() as u64;
    let mut latest: Option<Value> = None;
    let mut limits: Option<Value> = None;
    for line in text.lines().rev().filter(|l| l.contains("\"token_count\"")) {
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        let payload = if v["type"] == "event_msg" { &v["payload"] } else { &v };
        if payload["type"] != "token_count" { continue; }
        if latest.is_none() { latest = Some(payload.clone()); }
        let report = &payload["rate_limits"];
        if !report.is_object() { continue; }
        // Model-specific limits (e.g. Spark) must not overwrite account limits.
        if report["limit_id"].as_str().is_some_and(|id| id != "codex") { continue; }
        if let Some(merged) = limits.as_mut() {
            // Never combine different plans/limit buckets. Only recover missing
            // windows within this rollout, not across possibly different logins.
            if merged["plan_type"] != report["plan_type"] || merged["limit_id"] != report["limit_id"] { break; }
            for key in ["primary", "secondary"] {
                if merged[key].is_null() && report[key].is_object() { merged[key] = report[key].clone(); }
            }
        } else {
            limits = Some(report.clone());
        }
        if limits.as_ref().is_some_and(|l| l["primary"].is_object() && l["secondary"].is_object()) { break; }
    }
    let mut payload = latest?;
    payload["rate_limits"] = limits.unwrap_or(Value::Null);
    Some((payload, modified))
}

fn tail(path: &Path, max: u64) -> Option<String> {
    use std::io::Seek;
    let mut file = std::fs::File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    file.seek(std::io::SeekFrom::Start(len.saturating_sub(max))).ok()?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).ok()?;
    Some(String::from_utf8_lossy(&buf).into_owned())
}

/// A Codex `RateLimitWindow`; `reported_ms` is when it was written (for the
/// old relative `resets_in_seconds`).
fn codex_window(w: &Value, reported_ms: u64, now: u64) -> Option<Window> {
    let used = w["used_percent"].as_f64()?;
    let resets = w["resets_at"]
        .as_i64()
        .map(|s| s.max(0) as u64 * 1000)
        .or_else(|| w["resets_in_seconds"].as_i64().map(|s| reported_ms + s.max(0) as u64 * 1000));
    let mut parsed = window(used, resets, now);
    parsed.window_minutes = w["window_minutes"].as_u64();
    Some(parsed)
}

pub fn parse_codex(payload: &Value, reported_ms: u64, today_tokens: Option<u64>, now: u64) -> Option<Provider> {
    let limits = &payload["rate_limits"];
    let mut session = None;
    let mut week = None;
    let mut other = None;
    for key in ["primary", "secondary"] {
        let w = &limits[key];
        let Some(parsed) = codex_window(w, reported_ms, now) else { continue };
        // Label by length when given: 300 min = session, 10080 = week.
        match w["window_minutes"].as_i64() {
            Some(10080) => week = Some(parsed),
            Some(300) => session = Some(parsed),
            Some(_) => other = Some(parsed),
            None if key == "primary" => session = Some(parsed),
            None => week = Some(parsed),
        }
    }
    if session.is_none() && week.is_none() && other.is_none() {
        return None;
    }
    Some(Provider {
        session,
        week,
        other,
        updated_ms: reported_ms,
        tokens: today_tokens,
        tokens_label: "24 jam terakhir",
        context_percent: None,
        daily_tokens: None,
        source: "log",
        plan: limits["plan_type"].as_str().map(str::to_owned),
    })
}

fn read_codex(now: u64) -> Option<Provider> {
    let files = recent_rollouts(&codex_sessions()?);
    let reports: Vec<_> = files.iter().filter_map(|f| last_token_count(f)).collect();
    // Today's tokens: the last total of every rollout touched in the last 24 h.
    let day_ago = now.saturating_sub(24 * 3_600_000);
    let tokens: u64 = reports
        .iter()
        .filter(|(_, at)| *at >= day_ago)
        .filter_map(|(p, _)| p["info"]["total_token_usage"]["total_tokens"].as_u64())
        .sum();
    let tokens = (tokens > 0).then_some(tokens);
    let from_log = reports.iter().find_map(|(payload, reported)| parse_codex(payload, *reported, tokens, now));
    // The app server's answer wins when it is newer than the last logged turn.
    let live = crate::domains::usage::live::codex_live().and_then(|(limits, at)| {
        let fresher = from_log.as_ref().is_none_or(|l| at >= l.updated_ms);
        let mut p = parse_codex(&serde_json::json!({ "rate_limits": limits }), at, tokens, now).filter(|_| fresher)?;
        p.source = "app-server";
        Some(p)
    });
    live.or(from_log)
}

// ---------- Claude Code (status line bridge) ----------

fn claude_settings() -> Option<PathBuf> {
    let root = std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).or_else(|| home().map(|h| h.join(".claude")))?;
    Some(root.join("settings.json"))
}

/// Written by Jarwo Buddy's status line collector, the only one there is.
fn claude_usage_file() -> Option<PathBuf> {
    home().map(|h| h.join(".jarwo-buddy").join("claude-usage.json"))
}

/// What Jarwo stores from one status line call: only numbers.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct ClaudeNumbers {
    pub at_ms: u64,
    pub five_hour: Option<(f64, Option<u64>)>,
    pub seven_day: Option<(f64, Option<u64>)>,
    pub session_tokens: Option<u64>,
    pub context_percent: Option<f64>,
    /// Who wrote the limits last: "akun" | "chat"; absent = status line
    /// (the PowerShell collector does not write it).
    #[serde(default)]
    pub source: Option<String>,
}

/// The account usage read by `usage_live` (opt-in): both windows at once.
pub fn store_claude_account(five: Option<(f64, Option<u64>)>, seven: Option<(f64, Option<u64>)>, now: u64) {
    let Some(path) = claude_usage_file() else { return };
    let mut n: ClaudeNumbers = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    n.five_hour = five.or(n.five_hour);
    n.seven_day = seven.or(n.seven_day);
    n.at_ms = now;
    n.source = Some("akun".to_owned());
    let _ = std::fs::create_dir_all(path.parent().unwrap_or(Path::new(".")));
    let tmp = path.with_extension("json.account-tmp");
    if std::fs::write(&tmp, serde_json::to_vec(&n).unwrap_or_default()).is_ok() {
        let _ = std::fs::rename(tmp, path);
    }
}

fn read_claude(now: u64) -> Option<Provider> {
    let n: ClaudeNumbers = serde_json::from_str(&std::fs::read_to_string(claude_usage_file()?).ok()?).ok()?;
    if n.at_ms == 0 {
        return None;
    }
    let w = |l: Option<(f64, Option<u64>)>| l.map(|(used, at)| window(used, at, now));
    Some(Provider {
        session: w(n.five_hour),
        week: w(n.seven_day),
        other: None,
        updated_ms: n.at_ms,
        tokens: n.session_tokens,
        tokens_label: "sesi terakhir",
        context_percent: n.context_percent,
        daily_tokens: None,
        plan: None,
        source: match n.source.as_deref() {
            Some("akun") => "akun",
            Some("chat") => "chat",
            _ => "status line",
        },
    })
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

fn is_ours(statusline: &Value) -> bool {
    statusline["command"].as_str().is_some_and(|c| {
        c.to_lowercase().contains("jarwo-buddy") && (c.contains("--statusline") || c.contains("claude-statusline.ps1"))
    })
}

pub fn statusline_installed() -> bool {
    claude_settings().and_then(|p| read_json(&p)).is_some_and(|s| is_ours(&s["statusLine"]))
}

pub fn read(now: u64) -> Usage {
    use crate::domains::agent::host::Agent;
    let offset = crate::domains::usage::live::local_offset_minutes();
    // Token history alone still makes a card (no limits known yet).
    let with_days = |p: Option<Provider>, agent: Agent, source: &'static str| {
        let days = crate::domains::usage::live::daily_tokens(agent, now, offset).filter(|d| d.iter().any(|t| *t > 0));
        match (p, days) {
            (Some(mut p), days) => {
                p.daily_tokens = days;
                Some(p)
            }
            (None, Some(days)) => Some(Provider {
                session: None,
                week: None,
                other: None,
                updated_ms: 0,
                tokens: None,
                tokens_label: "",
                context_percent: None,
                daily_tokens: Some(days),
                source,
                plan: None,
            }),
            (None, None) => None,
        }
    };
    Usage {
        claude: with_days(read_claude(now), Agent::Claude, "log"),
        codex: with_days(read_codex(now), Agent::Codex, "log"),
        claude_statusline: statusline_installed(),
        claude_version: crate::domains::usage::live::claude_version(),
        claude_account: crate::domains::usage::live::claude_account_enabled(),
        claude_account_error: crate::domains::usage::live::claude_account_error(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_token_count_maps_windows_by_length() {
        let payload: Value = serde_json::from_str(
            r#"{"type":"token_count","info":{"total_token_usage":{"total_tokens":1200}},
                "rate_limits":{"primary":{"used_percent":32.0,"window_minutes":300,"resets_at":2000},
                               "secondary":{"used_percent":18.5,"window_minutes":10080,"resets_at":900000}}}"#,
        )
        .unwrap();
        let p = parse_codex(&payload, 1_000_000, Some(1200), 1_500_000).unwrap();
        // primary reset at 2 000 s = 2 000 000 ms > now → still counting.
        assert_eq!(p.session.as_ref().unwrap().used_percent, 32.0);
        assert!(!p.session.as_ref().unwrap().reset_since);
        assert_eq!(p.week.as_ref().unwrap().used_percent, 18.5);
        // Later than the reset: shown as reset, not as 32 %.
        let later = parse_codex(&payload, 1_000_000, None, 2_000_001).unwrap();
        assert_eq!(later.session.as_ref().unwrap().used_percent, 0.0);
        assert!(later.session.unwrap().reset_since);
    }

    #[test]
    fn old_codex_relative_resets_are_anchored_to_the_report() {
        let payload: Value =
            serde_json::from_str(r#"{"rate_limits":{"primary":{"used_percent":50,"resets_in_seconds":60}}}"#).unwrap();
        let p = parse_codex(&payload, 10_000, None, 20_000).unwrap();
        assert_eq!(p.session.unwrap().resets_at_ms, Some(70_000));
    }
}

/// Refreshes the live Codex / Claude numbers in the background; readers
/// call `read` when they need them.
pub fn spawn() {
    std::thread::spawn(|| loop {
        crate::domains::usage::live::refresh_codex_if_due(now_ms());
        crate::domains::usage::live::refresh_claude_if_due(now_ms());
        std::thread::sleep(POLL);
    });
}
