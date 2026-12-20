//! "Lanjutkan di agen lain": the session's context, written into the
//! project as two files the next CLI reads —
//!   .jarwo/handoff/<time>.md             summary: ask, plan, files, last words
//!   .jarwo/handoff/<time>.transcript.md  everything said and done
//! — then the target CLI starts with a first message pointing at them.
//! Nothing is summarised by a model: the summary is taken from the
//! transcript as it is, and the owner can edit it before it is written.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::{adapters, launch, sessions, transcript};
use super::adapters::Transcripts;
use super::launch::Start;
use super::sessions::SessionInfo;
use super::transcript::{Transcript, Turn};
use crate::domains::agent::scan;
use crate::domains::workspace::projects;

#[derive(Deserialize, Clone, Copy)]
pub struct Choice {
    pub summary: bool,
    pub turns: bool,
    pub files: bool,
    pub todo: bool,
    pub transcript: bool,
}

#[derive(Serialize)]
pub struct Preview {
    /// `.jarwo/handoff/2026-10-25-1214`, relative to the session's folder.
    pub base: String,
    pub markdown: String,
    pub transcript_bytes: usize,
    /// Where the conversation was read from.
    pub source: String,
}

/// A tool result longer than this is cut in the transcript file; the
/// original transcript's path is named so nothing is out of reach.
const RESULT_CAP: usize = 8 * 1024;

/// The CLI's own JSONL for this session, when it keeps one.
pub fn jsonl_path(info: &SessionInfo) -> Option<PathBuf> {
    let adapter = adapters::find(&info.agent);
    let home = crate::infra::platform::home();
    if let Some(adapters::Adapter { id: "codex", transcripts: Transcripts::Jsonl(dir), .. }) = adapter {
        return transcript::codex_path(
            &home?.join(dir),
            &info.cwd,
            info.started_ms,
            info.cli_session.as_deref(),
            info.transcript.as_deref().map(Path::new),
        );
    }
    info.transcript.as_ref().map(PathBuf::from).filter(|p| p.is_file()).or_else(|| match (adapter.map(|a| a.transcripts), &home) {
        (Some(Transcripts::Jsonl(dir)), Some(home)) => transcript::find_jsonl(&home.join(dir), &info.cwd, info.started_ms),
        _ => None,
    })
}

pub fn load(info: &SessionInfo) -> Transcript {
    if let Some(path) = jsonl_path(info) {
        if let Ok(text) = std::fs::read_to_string(&path) {
            let t = transcript::from_jsonl(&text, &path.display().to_string());
            if !t.turns.is_empty() {
                return t;
            }
        }
    }
    let screen = sessions::snapshot(&info.id).map(|(_, s)| s.into_bytes()).or_else(|| std::fs::read(sessions::screen_log(&info.id)).ok()).unwrap_or_default();
    transcript::from_screen(&screen)
}

pub fn preview(id: &str, choice: Choice) -> Result<Preview, String> {
    let info = sessions::get(id).ok_or("Sesi tidak ditemukan")?;
    let t = load(&info);
    let base = free_base(Path::new(&info.cwd));
    let full = transcript_markdown(&info, &t);
    Ok(Preview { markdown: summary(&info, &t, choice, &base), transcript_bytes: full.len(), source: t.source.clone(), base })
}

/// Writes the files (the summary as the owner left it) and starts the target.
pub fn start(id: &str, target: &str, markdown: &str, choice: Choice, base: &str, source_action: &str, cols: u16, rows: u16) -> Result<SessionInfo, String> {
    let info = sessions::get(id).ok_or("Sesi tidak ditemukan")?;
    let cwd = PathBuf::from(&info.cwd);
    if !base.starts_with(".jarwo/handoff/") || base.contains("..") {
        return Err("nama file handoff tidak sah".into());
    }
    let summary_path = cwd.join(format!("{base}.md"));
    if let Some(dir) = summary_path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("folder handoff: {e}"))?;
    }
    std::fs::write(&summary_path, markdown).map_err(|e| format!("menulis ringkasan: {e}"))?;
    if choice.transcript {
        let t = load(&info);
        std::fs::write(cwd.join(format!("{base}.transcript.md")), transcript_markdown(&info, &t)).map_err(|e| format!("menulis transkrip: {e}"))?;
    }
    let profile = scan::cached(target).ok_or("Agen tujuan tidak ditemukan — pindai ulang")?;
    let prompt = if choice.transcript {
        format!("Lanjutkan pekerjaan dari sesi sebelumnya. Baca dulu {base}.md - transkrip lengkap ada di {base}.transcript.md")
    } else {
        format!("Lanjutkan pekerjaan dari sesi sebelumnya. Baca dulu {base}.md")
    };
    let mut chain = info.chain.clone();
    if chain.is_empty() {
        chain.push(info.agent.clone());
    }
    let title = handoff_title(&info.title, &chain, &profile.name);
    chain.push(profile.id.clone());
    let started = launch::start(Start {
        agent: profile.id.clone(),
        cwd: info.cwd.clone(),
        title: Some(title),
        cols,
        rows,
        resume: None,
        prompt: Some(prompt),
        chain,
        id: None,
    })?;
    match source_action {
        "close" => {
            if let Some(live) = sessions::live(id) {
                live.pty.kill();
            }
        }
        "pause" => {
            sessions::update(id, |s| {
                s.detail = format!("dijeda · dilanjutkan di {}", profile.name);
            });
        }
        _ => {}
    }
    Ok(started)
}

/// `.jarwo/handoff/2026-10-25-1214`, with `-2`, `-3`… when that exists.
fn free_base(cwd: &Path) -> String {
    let stamp = local_stamp();
    let mut base = format!(".jarwo/handoff/{stamp}");
    let mut n = 2;
    while cwd.join(format!("{base}.md")).exists() {
        base = format!(".jarwo/handoff/{stamp}-{n}");
        n += 1;
    }
    base
}

/// Older handoffs copied the first CLI's default title through every hop.
/// Keep an explicit title so the automatic handoff prompt cannot name the tab.
fn handoff_title(title: &str, sources: &[String], target: &str) -> String {
    let placeholder = title.trim().strip_suffix(" baru")
        .is_some_and(|name| sources.iter().any(|id| agent_name(id) == name));
    if title.trim().is_empty() || placeholder {
        format!("{target} baru")
    } else {
        title.to_owned()
    }
}

fn agent_name(id: &str) -> String {
    scan::cached(id).map(|p| p.name).or_else(|| adapters::find(id).map(|a| a.name.to_string())).unwrap_or_else(|| id.to_string())
}

pub fn summary(info: &SessionInfo, t: &Transcript, choice: Choice, base: &str) -> String {
    let mut out = vec![
        format!("# Lanjutan sesi: {}", info.title),
        format!("Dari {}, {} giliran, cabang {}. Folder: {}", agent_name(&info.agent), info.turns, if info.branch.is_empty() { "-" } else { &info.branch }, info.cwd),
    ];
    if choice.summary {
        if let Some(ask) = t.first_ask() {
            out.push(String::new());
            out.push("## Tujuan (permintaan pertama)".into());
            out.push(clip(ask, 1200));
        }
    }
    if choice.todo && !t.todos.is_empty() {
        out.push(String::new());
        out.push("## Status".into());
        out.extend(t.todos.iter().map(|(done, text)| format!("- [{}] {text}", if *done { "x" } else { " " })));
    }
    if choice.files {
        let stat = projects::diff_stat(Path::new(&info.cwd));
        if !t.files.is_empty() || !stat.trim().is_empty() {
            out.push(String::new());
            out.push("## File disentuh".into());
            out.extend(t.files.iter().map(|f| format!("- {f}")));
            if !stat.trim().is_empty() {
                out.push("```".into());
                out.push(stat.trim_end().to_string());
                out.push("```".into());
            }
        }
    }
    if choice.turns {
        let words = t.last_words(6);
        if !words.is_empty() {
            out.push(String::new());
            out.push("## Giliran terakhir".into());
            for (who, text) in words {
                out.push(format!("**{who}:** {}", clip(text, 700)));
            }
        }
        if t.turns.iter().any(|x| matches!(x, Turn::Screen(_))) {
            out.push(String::new());
            out.push("_Transkrip agen ini tidak terbaca; isi layar terminal ada di file transkrip._".into());
        }
    }
    out.push(String::new());
    out.push("## Untuk agen yang melanjutkan".into());
    out.push("Jangan ulangi pekerjaan yang sudah selesai. Lanjutkan dari status di atas, dan tanyakan bila ada yang tidak jelas.".into());
    if choice.transcript {
        out.push(format!("Transkrip lengkap: {base}.transcript.md — buka bila butuh detail yang tidak ada di atas."));
    }
    out.join("\n") + "\n"
}

pub fn transcript_markdown(info: &SessionInfo, t: &Transcript) -> String {
    let name = agent_name(&info.agent);
    let mut out = vec![
        format!("# Transkrip: {}", info.title),
        format!("Agen: {name} · folder {} · sumber: {}", info.cwd, t.source),
        String::new(),
    ];
    for turn in &t.turns {
        match turn {
            Turn::Owner(s) => out.push(format!("## owner\n{s}\n")),
            Turn::Agent(s) => out.push(format!("## {name}\n{s}\n")),
            Turn::Tool { name, input } => out.push(format!("> tool **{name}** {}\n", clip(&input.replace('\n', " "), 400))),
            Turn::FileChange { path, add, del } => out.push(format!("> edit **{path}** +{add} -{del}\n")),
            Turn::Result(s) => {
                let body = clip(s, RESULT_CAP);
                let fence = if body.contains("```") { "````" } else { "```" };
                out.push(format!("{fence}\n{body}\n{fence}\n"));
            }
            Turn::Screen(s) => out.push(format!("```\n{s}\n```\n")),
        }
    }
    if t.turns.iter().any(|x| matches!(x, Turn::Result(s) if s.len() > RESULT_CAP)) {
        out.push(format!("_Hasil tool di atas {} KB dipotong; versi utuh ada di {}._", RESULT_CAP / 1024, t.source));
    }
    out.join("\n")
}

fn clip(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_string();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}… [dipotong, {} karakter lagi]", &text[..end], text.len() - end)
}

/// `2026-10-25-1214` in this PC's time zone.
fn local_stamp() -> String {
    let secs = crate::helpers::time::now_ms() as i64 / 1000 + crate::domains::usage::live::local_offset_minutes() * 60;
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil(days);
    format!("{y:04}-{m:02}-{d:02}-{:02}{:02}", rem / 3600, rem % 3600 / 60)
}

/// Days since 1970-01-01 → (year, month, day) — Howard Hinnant's algorithm.
fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handoff_updates_only_inherited_agent_placeholders() {
        let chain = ["codex@22".into(), "claude".into()];
        assert_eq!(handoff_title("Codex baru", &chain[..1], "Claude Code"), "Claude Code baru");
        assert_eq!(handoff_title("Claude Code baru", &chain, "Codex"), "Codex baru");
        assert_eq!(handoff_title("Codex baru", &chain, "Pi"), "Pi baru");
        assert_eq!(handoff_title("   ", &chain, "Pi"), "Pi baru");
        for custom in ["Perbaiki Codex baru", "Desain baru", "OpenCode baru", "Audit robot"] {
            assert_eq!(handoff_title(custom, &chain, "Pi"), custom);
        }
    }

    #[test]
    fn dates_are_civil() {
        assert_eq!(civil(0), (1970, 1, 1));
        assert_eq!(civil(20_386), (2025, 10, 25));
        assert_eq!(civil(11_016), (2000, 2, 29));
    }

    #[test]
    fn long_text_is_cut_on_a_character() {
        assert_eq!(clip("abc", 5), "abc");
        assert!(clip("ééééé", 3).starts_with("é…"));
    }
}
