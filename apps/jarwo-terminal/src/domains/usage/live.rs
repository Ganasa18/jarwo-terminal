//! Extras for the "Pemakaian" page on top of `domains/usage`:
//!
//! - **Codex, fresh:** `codex app-server` (JSON-RPC over stdio) →
//!   `account/rateLimits/read`, the app server's published way to read the
//!   plan's windows without sending a message. Answer: `rateLimits.primary /
//!   secondary` with `usedPercent`, `windowDurationMins`, `resetsAt` (epoch
//!   seconds). Windows are classified by length, not by slot. Asked every
//!   5 minutes (and on the panel's ↻); the session logs stay the fallback.
//! - **Claude Code version:** `claude --version`, so the page can say why
//!   limits are missing (2.1.138+ builds dropped `rate_limits` from the status
//!   line input for a while).
//! - **Tokens per day, 7 days:** summed from the logs both CLIs already keep
//!   (Claude: `~/.claude/projects/**/*.jsonl` `message.usage`, de-duplicated
//!   by message id; Codex: rollouts' `token_count.last_token_usage`). Offline,
//!   like ccusage; cached per file by size + mtime.

use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::{BufRead, BufReader, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::domains::agent::host;
use crate::domains::agent::host::Agent;

pub const DAYS: usize = 7;
const CODEX_EVERY: Duration = Duration::from_secs(5 * 60);
const RPC_TIMEOUT: Duration = Duration::from_secs(20);

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

// ---------- Codex app-server ----------

/// The last answer, with when it was fetched (epoch ms).
static CODEX_LIVE: Mutex<Option<(Value, u64)>> = Mutex::new(None);
static CODEX_ASKED: Mutex<Option<Instant>> = Mutex::new(None);

/// Asks the app server now (blocking, ≤ 20 s). `Err` = no Codex, not
/// logged in, or an app server without this method — the logs then speak.
/// One JSON-RPC call to a short-lived `codex app-server` (initialize →
/// initialized → `method`). Blocking, ≤ 20 s.
pub fn codex_rpc(method: &str, params: Value) -> Result<Value, String> {
    let codex = host::detect()
        .into_iter()
        .find(|a| a.agent == Agent::Codex)
        .ok_or("Codex tidak ditemukan di PATH")?;
    let mut child = host::command(Path::new(&codex.path), &["app-server".to_owned()])
        .spawn()
        .map_err(|e| format!("codex app-server tidak jalan: {e}"))?;
    let result = (|| {
        let mut stdin = child.stdin.take().ok_or("stdin")?;
        let stdout = child.stdout.take().ok_or("stdout")?;
        let (tx, rx) = std::sync::mpsc::channel::<Value>();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if let Ok(v) = serde_json::from_str::<Value>(&line) {
                    if tx.send(v).is_err() {
                        break;
                    }
                }
            }
        });
        let mut send = |v: Value| -> Result<(), String> {
            writeln!(stdin, "{v}").and_then(|_| stdin.flush()).map_err(|e| e.to_string())
        };
        let deadline = Instant::now() + RPC_TIMEOUT;
        let wait_for = |id: i64| -> Result<Value, String> {
            loop {
                let left = deadline.checked_duration_since(Instant::now()).ok_or("app-server tidak menjawab")?;
                let v = rx.recv_timeout(left).map_err(|_| "app-server tidak menjawab".to_owned())?;
                if v["id"].as_i64() == Some(id) {
                    if let Some(err) = v.get("error") {
                        return Err(err["message"].as_str().unwrap_or("ditolak").to_owned());
                    }
                    return Ok(v["result"].clone());
                }
            }
        };
        send(serde_json::json!({
            "method": "initialize", "id": 0,
            "params": { "clientInfo": { "name": "jarwo-terminal", "title": "Jarwo Terminal", "version": env!("CARGO_PKG_VERSION") } }
        }))?;
        wait_for(0)?;
        send(serde_json::json!({ "method": "initialized" }))?;
        // Asked too early, the server can answer with empty data.
        std::thread::sleep(Duration::from_millis(500));
        send(serde_json::json!({ "method": method, "id": 1, "params": params }))?;
        wait_for(1)
    })();
    let _ = child.kill();
    let _ = child.wait();
    result
}

pub fn fetch_codex(now_ms: u64) -> Result<(), String> {
    let result = codex_rpc("account/rateLimits/read", serde_json::json!({}));
    let answer = result?;
    if !answer["rateLimits"].is_object() && !answer["rateLimitsByLimitId"].is_object() {
        return Err("app-server tanpa rateLimits".to_owned());
    }
    // For diagnosis when the numbers disagree with the ChatGPT usage page:
    // the answer holds percentages, windows and ids only (no token).
    if let Some(home) = crate::infra::platform::buddy_dir() {
        let _ = std::fs::write(home.join("codex-ratelimits.json"), serde_json::to_vec_pretty(&answer).unwrap_or_default());
    }
    for (id, bucket) in buckets(&answer) {
        tracing::info!(
            limit = %id,
            name = bucket["limitName"].as_str().unwrap_or(""),
            primary = %window_summary(&bucket["primary"]),
            secondary = %window_summary(&bucket["secondary"]),
            "codex rate limit bucket"
        );
    }
    *CODEX_LIVE.lock().unwrap() = Some((answer, now_ms));
    Ok(())
}

/// Fetches when the last ask is older than 5 minutes (or never happened).
pub fn refresh_codex_if_due(now_ms: u64) {
    let due = CODEX_ASKED.lock().unwrap().is_none_or(|at| at.elapsed() >= CODEX_EVERY);
    if due {
        *CODEX_ASKED.lock().unwrap() = Some(Instant::now());
        if let Err(error) = fetch_codex(now_ms) {
            tracing::debug!(%error, "codex rate limits via app-server unavailable");
        }
    }
}

fn window_summary(w: &Value) -> String {
    if !w.is_object() {
        return "-".to_owned();
    }
    format!("{}% of {}min", w["usedPercent"], w["windowDurationMins"])
}

/// Every bucket of the answer: `rateLimitsByLimitId` (keyed by limit id)
/// plus the top-level `rateLimits` under its own `limitId`.
fn buckets(answer: &Value) -> Vec<(String, Value)> {
    let mut out: Vec<(String, Value)> = answer["rateLimitsByLimitId"]
        .as_object()
        .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
        .unwrap_or_default();
    let top = &answer["rateLimits"];
    if top.is_object() {
        let id = top["limitId"].as_str().unwrap_or("(rateLimits)").to_owned();
        if !out.iter().any(|(k, _)| *k == id) {
            out.push((id, top.clone()));
        }
    }
    out
}

/// The plan's account-wide bucket — what the ChatGPT usage page calls
/// "Plan limits" (5-hour + weekly). Per-model buckets (named after a model
/// slug) and other meters are not it. Order: limit id "codex"; else a
/// bucket that is not per-model; else the top-level `rateLimits`.
pub fn account_bucket(answer: &Value) -> Option<Value> {
    let all = buckets(answer);
    let per_model = |b: &Value| b["normalModelSlug"].is_string();
    all.iter()
        .find(|(id, b)| id == "codex" || b["limitId"] == "codex")
        .or_else(|| all.iter().find(|(_, b)| !per_model(b) && (b["primary"].is_object() || b["secondary"].is_object())))
        .map(|(_, b)| b.clone())
        .or_else(|| answer["rateLimits"].is_object().then(|| answer["rateLimits"].clone()))
}

/// The app server's answer as `domains/usage` rollout-style `rate_limits`
/// (snake_case, `window_minutes`, `resets_at`), plus when it was fetched.
pub fn codex_live() -> Option<(Value, u64)> {
    let (answer, at) = CODEX_LIVE.lock().unwrap().clone()?;
    Some((app_server_to_rollout(&account_bucket(&answer)?), at))
}

pub fn app_server_to_rollout(limits: &Value) -> Value {
    let window = |w: &Value| -> Value {
        if !w.is_object() {
            return Value::Null;
        }
        serde_json::json!({
            "used_percent": w["usedPercent"].as_f64(),
            "window_minutes": w["windowDurationMins"].as_i64(),
            "resets_at": w["resetsAt"].as_i64(),
        })
    };
    serde_json::json!({
        "primary": window(&limits["primary"]),
        "secondary": window(&limits["secondary"]),
        "plan_type": limits["planType"].clone(),
    })
}

// ---------- Claude account usage (opt-in) ----------
//
// The numbers of claude.ai's "Your usage" / Claude Code's `/usage`: the
// endpoint those screens call, `GET api.anthropic.com/api/oauth/usage`
// with Claude Code's own OAuth token (`claudeAiOauth.accessToken` in
// `~/.claude/.credentials.json`) and `anthropic-beta: oauth-2025-04-20`.
// Not a published API — the owner chose it knowingly (2026-10-03), so it is
// off unless switched on, and any failure falls back to the status line.
// The token is read for this one request: never logged, stored, refreshed
// or sent anywhere but api.anthropic.com. `utilization` is a percent here
// (Claude Code prints `Math.floor(utilization)% used`).

const CLAUDE_EVERY: Duration = Duration::from_secs(5 * 60);
static CLAUDE_ASKED: Mutex<Option<Instant>> = Mutex::new(None);
/// Last problem, shown on the card ("token kedaluwarsa …"); `None` = fine.
static CLAUDE_ERROR: Mutex<Option<String>> = Mutex::new(None);

fn claude_dir() -> Option<PathBuf> {
    std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).or_else(|| home().map(|h| h.join(".claude")))
}

fn account_flag() -> Option<PathBuf> {
    home().map(|h| h.join(".jarwo-buddy").join("claude-account-usage.on"))
}

pub fn claude_account_enabled() -> bool {
    account_flag().is_some_and(|f| f.exists())
}

pub fn claude_account_error() -> Option<String> {
    CLAUDE_ERROR.lock().unwrap().clone()
}

/// RFC 3339 → epoch ms ("2026-10-03T23:50:00.123+00:00", "…Z").
pub fn iso_to_ms(ts: &str) -> Option<u64> {
    let day = day_of(ts, 0)?;
    let (_, time) = ts.split_once('T')?;
    let secs: f64 = time.get(6..8)?.parse().ok()?;
    let mut ms = day * 86_400_000 + time.get(0..2)?.parse::<i64>().ok()? * 3_600_000 + time.get(3..5)?.parse::<i64>().ok()? * 60_000;
    ms += (secs * 1000.0) as i64;
    // Offset suffix (+07:00 / -05:00); "Z" or none = UTC.
    let tail = &time[8..];
    let tail = tail.trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    if let Some(sign) = tail.chars().next().filter(|c| *c == '+' || *c == '-') {
        let h: i64 = tail.get(1..3)?.parse().ok()?;
        let m: i64 = tail.get(4..6).and_then(|m| m.parse().ok()).unwrap_or(0);
        let off = (h * 60 + m) * 60_000;
        ms -= if sign == '+' { off } else { -off };
    }
    u64::try_from(ms).ok()
}

/// One window of the usage answer → (percent used, reset ms).
pub fn claude_account_window(w: &Value) -> Option<(f64, Option<u64>)> {
    let used = w["utilization"].as_f64()?;
    let reset = match &w["resets_at"] {
        Value::String(s) => iso_to_ms(s),
        Value::Number(n) => n.as_f64().map(|s| (s * 1000.0) as u64),
        _ => None,
    };
    Some((used.clamp(0.0, 100.0), reset))
}

fn get_claude_usage(token: &str) -> Result<Value, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .get("https://api.anthropic.com/api/oauth/usage")
        .bearer_auth(token)
        .header("anthropic-beta", "oauth-2025-04-20")
        .header("User-Agent", concat!("jarwo-terminal/", env!("CARGO_PKG_VERSION")))
        .send()
        .map_err(|_| "api.anthropic.com tidak bisa dihubungi".to_owned())?;
    match response.status().as_u16() {
        200 => response
            .text()
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .ok_or_else(|| "jawaban usage tidak terbaca".to_owned()),
        401 | 403 => Err("token Claude Code kedaluwarsa — buka Claude Code sekali agar login diperbarui".to_owned()),
        429 => Err("dibatasi sementara oleh Anthropic; dicoba lagi nanti".to_owned()),
        code => Err(format!("endpoint usage menjawab {code} (mungkin berubah)")),
    }
}

/// Reads the account usage now and stores it where the status line does.
pub fn fetch_claude_account(now_ms: u64) -> Result<(), String> {
    let result = (|| {
        let creds: Value = std::fs::read_to_string(claude_dir().ok_or("folder home tidak ditemukan")?.join(".credentials.json"))
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .ok_or("login Claude Code tidak ditemukan di PC ini")?;
        let oauth = &creds["claudeAiOauth"];
        let token = oauth["accessToken"].as_str().filter(|t| !t.is_empty()).ok_or("Claude Code belum login dengan akun Claude")?;
        if oauth["expiresAt"].as_u64().is_some_and(|exp| exp <= now_ms) {
            return Err("token Claude Code kedaluwarsa — buka Claude Code sekali agar login diperbarui".to_owned());
        }
        let answer = get_claude_usage(token)?;
        let five = claude_account_window(&answer["five_hour"]);
        let seven = claude_account_window(&answer["seven_day"]);
        if five.is_none() && seven.is_none() {
            return Err("jawaban usage tanpa five_hour/seven_day (mungkin berubah)".to_owned());
        }
        super::store_claude_account(five, seven, now_ms);
        Ok(())
    })();
    *CLAUDE_ERROR.lock().unwrap() = result.as_ref().err().cloned();
    if let Err(error) = &result {
        tracing::warn!(%error, "Claude account usage not read");
    }
    result
}

pub fn refresh_claude_if_due(now_ms: u64) {
    if !claude_account_enabled() {
        return;
    }
    let due = CLAUDE_ASKED.lock().unwrap().is_none_or(|at| at.elapsed() >= CLAUDE_EVERY);
    if due {
        *CLAUDE_ASKED.lock().unwrap() = Some(Instant::now());
        let _ = fetch_claude_account(now_ms);
    }
}

// ---------- Claude Code version ----------

static CLAUDE_VERSION: Mutex<Option<Option<String>>> = Mutex::new(None);

/// `claude --version` → "2.1.181", asked once per app run.
pub fn claude_version() -> Option<String> {
    if let Some(known) = CLAUDE_VERSION.lock().unwrap().clone() {
        return known;
    }
    let found = host::detect().into_iter().find(|a| a.agent == Agent::Claude).and_then(|claude| {
        let out = host::command(Path::new(&claude.path), &["--version".to_owned()]).output().ok()?;
        parse_version(&String::from_utf8_lossy(&out.stdout))
    });
    *CLAUDE_VERSION.lock().unwrap() = Some(found.clone());
    found
}

pub fn parse_version(text: &str) -> Option<String> {
    text.split_whitespace()
        .find(|w| w.split('.').count() == 3 && w.split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())))
        .map(str::to_owned)
}

// ---------- tokens per day ----------

/// Tokens per local day of one transcript, kept between scans. The CLIs only
/// append, so a later scan reads just the lines added since `read` instead of
/// the whole file again (an active Claude session is tens of MB, every 60 s).
#[derive(Default)]
struct FileTotals {
    /// Bytes counted so far, up to the end of the last complete line.
    read: u64,
    /// Local day number (days since epoch, local) → tokens.
    days: HashMap<i64, u64>,
    /// Claude messages already counted: hash of message id + request id.
    seen: HashSet<u64>,
}

impl FileTotals {
    /// Counts the lines appended since the last scan; a file that shrank
    /// (rewritten) is counted again from the start.
    fn catch_up(&mut self, agent: Agent, path: &Path, len: u64, offset_min: i64) -> std::io::Result<()> {
        if len < self.read {
            *self = FileTotals::default();
        }
        if len == self.read {
            return Ok(());
        }
        let mut file = std::fs::File::open(path)?;
        file.seek(SeekFrom::Start(self.read))?;
        let mut reader = BufReader::new(file);
        let mut line = Vec::new();
        loop {
            line.clear();
            let n = reader.read_until(b'\n', &mut line)?;
            // End of file, or a line the CLI is still writing: the next scan takes it whole.
            if n == 0 || line.last() != Some(&b'\n') {
                return Ok(());
            }
            self.read += n as u64;
            if let Ok(text) = std::str::from_utf8(&line) {
                self.add_line(agent, text, offset_min);
            }
        }
    }

    fn add_line(&mut self, agent: Agent, line: &str, offset_min: i64) {
        let counted = match agent {
            Agent::Claude => self.claude_line(line, offset_min),
            Agent::Codex => codex_line(line, offset_min),
            Agent::Pi => None,
        };
        if let Some((day, tokens)) = counted {
            *self.days.entry(day).or_insert(0) += tokens;
        }
    }

    /// A Claude Code transcript line: each assistant message counted once
    /// (a message is logged once per content block).
    fn claude_line(&mut self, line: &str, offset_min: i64) -> Option<(i64, u64)> {
        if !line.contains("\"usage\"") {
            return None;
        }
        let v: Value = serde_json::from_str(line).ok()?;
        let usage = &v["message"]["usage"];
        if !usage.is_object() {
            return None;
        }
        let id = (v["message"]["id"].as_str().unwrap_or(""), v["requestId"].as_str().unwrap_or(""));
        if id != ("", "") {
            let mut h = DefaultHasher::new();
            id.hash(&mut h);
            if !self.seen.insert(h.finish()) {
                return None;
            }
        }
        let day = v["timestamp"].as_str().and_then(|t| day_of(t, offset_min))?;
        Some((day, usage_tokens(usage)))
    }
}

static CACHE: Mutex<Option<HashMap<PathBuf, FileTotals>>> = Mutex::new(None);

/// Local day number of an RFC 3339 timestamp ("2026-10-03T11:52:01.123Z").
fn day_of(ts: &str, offset_min: i64) -> Option<i64> {
    let (date, time) = ts.split_once('T')?;
    let mut d = date.split('-').map(|p| p.parse::<i64>().ok());
    let (y, m, dd) = (d.next()??, d.next()??, d.next()??);
    let h: i64 = time.get(0..2)?.parse().ok()?;
    let mi: i64 = time.get(3..5)?.parse().ok()?;
    // Days from civil (Howard Hinnant).
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + dd - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let minutes = days * 1440 + h * 60 + mi + offset_min;
    Some(minutes.div_euclid(1440))
}

fn usage_tokens(u: &Value) -> u64 {
    ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"]
        .iter()
        .filter_map(|k| u[*k].as_u64())
        .sum()
}

/// A Codex rollout line: `last_token_usage.total_tokens` of a `token_count`.
fn codex_line(line: &str, offset_min: i64) -> Option<(i64, u64)> {
    if !line.contains("\"token_count\"") {
        return None;
    }
    let v: Value = serde_json::from_str(line).ok()?;
    let payload = if v["type"] == "event_msg" { &v["payload"] } else { &v };
    let tokens = payload["info"]["last_token_usage"]["total_tokens"].as_u64()?;
    let day = v["timestamp"].as_str().and_then(|t| day_of(t, offset_min))?;
    Some((day, tokens))
}

fn jsonl_files(root: &Path, newer_than: std::time::SystemTime, out: &mut Vec<PathBuf>, depth: u8) {
    let Ok(entries) = std::fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() && depth > 0 {
            jsonl_files(&path, newer_than, out, depth - 1);
        } else if path.extension().is_some_and(|e| e == "jsonl") && meta.modified().is_ok_and(|m| m >= newer_than) {
            out.push(path);
        }
    }
}

/// Tokens per local day for the last 7 days, oldest first; `None` when the
/// CLI has no logs here.
pub fn daily_tokens(agent: Agent, now_ms: u64, offset_min: i64) -> Option<Vec<u64>> {
    let root = match agent {
        Agent::Claude => std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).or_else(|| home().map(|h| h.join(".claude")))?.join("projects"),
        Agent::Codex => std::env::var_os("CODEX_HOME").map(PathBuf::from).or_else(|| home().map(|h| h.join(".codex")))?.join("sessions"),
        Agent::Pi => return None,
    };
    if !root.is_dir() {
        return None;
    }
    let since = std::time::UNIX_EPOCH + Duration::from_millis(now_ms.saturating_sub((DAYS as u64 + 1) * 86_400_000));
    let mut files = Vec::new();
    jsonl_files(&root, since, &mut files, 4);
    let today = (now_ms as i64 / 60_000 + offset_min).div_euclid(1440);
    let mut totals = vec![0u64; DAYS];
    let mut cache = CACHE.lock().unwrap();
    let cache = cache.get_or_insert_with(HashMap::new);
    for file in &files {
        let Ok(meta) = file.metadata() else { continue };
        let file_totals = cache.entry(file.clone()).or_default();
        if file_totals.catch_up(agent, file, meta.len(), offset_min).is_err() {
            continue;
        }
        for (day, tokens) in &file_totals.days {
            let back = today - day;
            if (0..DAYS as i64).contains(&back) {
                totals[DAYS - 1 - back as usize] += tokens;
            }
        }
    }
    // Files past the window are not read again: let go of their totals.
    cache.retain(|path, _| !path.starts_with(&root) || files.contains(path));
    Some(totals)
}

/// This PC's UTC offset in minutes, from the C runtime's notion of local time.
pub fn local_offset_minutes() -> i64 {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Time::{GetTimeZoneInformation, TIME_ZONE_INFORMATION};
        const TIME_ZONE_ID_DAYLIGHT: u32 = 2;
        let mut tz: TIME_ZONE_INFORMATION = unsafe { std::mem::zeroed() };
        let id = unsafe { GetTimeZoneInformation(&mut tz) };
        let bias = tz.Bias + if id == TIME_ZONE_ID_DAYLIGHT { tz.DaylightBias } else { tz.StandardBias };
        -(bias as i64)
    }
    #[cfg(not(windows))]
    {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file_days(agent: Agent, text: &str, offset_min: i64) -> HashMap<i64, u64> {
        let mut totals = FileTotals::default();
        for line in text.lines() {
            totals.add_line(agent, line, offset_min);
        }
        totals.days
    }

    fn claude_file_days(text: &str, offset_min: i64) -> HashMap<i64, u64> {
        file_days(Agent::Claude, text, offset_min)
    }

    fn codex_file_days(text: &str, offset_min: i64) -> HashMap<i64, u64> {
        file_days(Agent::Codex, text, offset_min)
    }

    #[test]
    fn app_server_windows_become_rollout_shaped() {
        let limits: Value = serde_json::from_str(
            r#"{"primary":{"usedPercent":42,"windowDurationMins":300,"resetsAt":1788265323},
                "secondary":{"usedPercent":61,"windowDurationMins":10080,"resetsAt":1788765541}}"#,
        )
        .unwrap();
        let v = app_server_to_rollout(&limits);
        assert_eq!(v["primary"]["used_percent"], 42.0);
        assert_eq!(v["primary"]["window_minutes"], 300);
        assert_eq!(v["secondary"]["resets_at"], 1788765541);
        assert!(app_server_to_rollout(&serde_json::json!({"primary": null}))["primary"].is_null());
    }

    #[test]
    fn the_account_bucket_wins_over_a_model_bucket_on_top() {
        let answer: Value = serde_json::from_str(
            r#"{"rateLimits":{"limitId":"gpt-5-codex-mini","normalModelSlug":"gpt-5-codex-mini",
                  "primary":{"usedPercent":20,"windowDurationMins":43200,"resetsAt":1}},
                "rateLimitsByLimitId":{
                  "codex":{"limitId":"codex","primary":{"usedPercent":100,"windowDurationMins":300,"resetsAt":2},
                           "secondary":{"usedPercent":16,"windowDurationMins":10080,"resetsAt":3}},
                  "gpt-5-codex-mini":{"limitId":"gpt-5-codex-mini","normalModelSlug":"gpt-5-codex-mini",
                  "primary":{"usedPercent":20,"windowDurationMins":43200,"resetsAt":1}}}}"#,
        )
        .unwrap();
        let b = account_bucket(&answer).unwrap();
        assert_eq!(b["primary"]["usedPercent"], 100);
        assert_eq!(b["secondary"]["windowDurationMins"], 10080);
        // Old servers: only the top-level snapshot.
        let old: Value = serde_json::from_str(r#"{"rateLimits":{"primary":{"usedPercent":5,"windowDurationMins":300}}}"#).unwrap();
        assert_eq!(account_bucket(&old).unwrap()["primary"]["usedPercent"], 5);
    }

    #[test]
    fn claude_account_windows_are_percent_with_iso_resets() {
        let answer: Value = serde_json::from_str(
            r#"{"five_hour":{"utilization":29.0,"resets_at":"2026-10-03T16:50:00.000000+00:00"},
                "seven_day":{"utilization":55,"resets_at":"2026-10-05T03:00:00+07:00"},
                "seven_day_sonnet":null}"#,
        )
        .unwrap();
        let (used, reset) = claude_account_window(&answer["five_hour"]).unwrap();
        assert_eq!(used, 29.0);
        assert_eq!(reset, Some(1_791_046_200_000));
        // +07:00 is seven hours earlier in UTC.
        assert_eq!(claude_account_window(&answer["seven_day"]).unwrap().1, Some(1_791_144_000_000));
        assert!(claude_account_window(&answer["seven_day_sonnet"]).is_none());
        assert_eq!(iso_to_ms("1970-01-01T00:00:01Z"), Some(1000));
    }

    #[test]
    fn claude_version_is_found_in_its_banner() {
        assert_eq!(parse_version("2.1.181 (Claude Code)\n").as_deref(), Some("2.1.181"));
        assert_eq!(parse_version("nothing here"), None);
    }

    #[test]
    fn transcripts_count_each_message_once_per_local_day() {
        let text = concat!(
            r#"{"timestamp":"2026-10-02T23:30:00Z","requestId":"r1","message":{"id":"m1","usage":{"input_tokens":10,"output_tokens":5,"cache_read_input_tokens":100}}}"#, "\n",
            r#"{"timestamp":"2026-10-02T23:30:01Z","requestId":"r1","message":{"id":"m1","usage":{"input_tokens":10,"output_tokens":5,"cache_read_input_tokens":100}}}"#, "\n",
            r#"{"timestamp":"2026-10-03T08:00:00Z","requestId":"r2","message":{"id":"m2","usage":{"input_tokens":1,"output_tokens":2}}}"#, "\n",
        );
        // UTC+7: 23:30Z on the 2nd is already the 3rd locally.
        let days = claude_file_days(text, 7 * 60);
        assert_eq!(days.len(), 1);
        assert_eq!(days.values().sum::<u64>(), 115 + 3);
        let utc = claude_file_days(text, 0);
        assert_eq!(utc.len(), 2);
    }

    #[test]
    fn rollouts_sum_last_token_usage() {
        let text = concat!(
            r#"{"timestamp":"2026-10-03T01:00:00Z","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"total_tokens":400},"total_token_usage":{"total_tokens":400}}}}"#, "\n",
            r#"{"timestamp":"2026-10-03T01:05:00Z","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"total_tokens":600},"total_token_usage":{"total_tokens":1000}}}}"#, "\n",
            r#"{"timestamp":"2026-10-03T01:06:00Z","type":"event_msg","payload":{"type":"token_count","info":null}}"#, "\n",
        );
        assert_eq!(codex_file_days(text, 0).values().sum::<u64>(), 1000);
    }

    #[test]
    fn day_numbers_match_the_calendar() {
        // 1970-01-01 is day 0; 2026-10-03 is day 20729.
        assert_eq!(day_of("1970-01-01T00:00:00Z", 0), Some(0));
        assert_eq!(day_of("2026-10-03T12:00:00Z", 0), Some(20729));
        assert_eq!(day_of("2026-10-03T20:00:00Z", 7 * 60), Some(20730));
    }
}
