//! Automatic web tests: an agent writes a plan (goal, data, scenarios, what
//! proves them), this walks it in a headless browser on this PC and reports.
//! The agent is asked nothing on the way: plain rules decide most steps, a
//! model that answers with odds the rest, among listed actions only.
//!
//!   plan.rs     the plan, checked before a browser opens; its data and what stays secret
//!   tab.rs      one browser context over DevTools: state, clicks, requests, allowed origins, faults
//!   act.rs      the typed actions, which are possible on a page, their ranking, doing one
//!   decide.rs   who picks: rules, then Jev; odds and thresholds; the budget
//!   walk.rs     one scenario: look, decide, do, until its goal shows or a limit ends it
//!   check.rs    the outcome, read from the page, the app's API and its requests
//!   run.rs      all scenarios, several at once; failures walked again; the map of the app
//!   report.rs   laporan.json and laporan.md
//!   sheet.rs    laporan.html, the report as a page
//!
//! It is started like any feature test (feature.rs): `uji_fitur` with a plan
//! answers with a command the agent runs, so Jarwo runs nothing by itself.
//! docs/QA-AUTO.md has the plan's format and what was measured.

mod act;
mod check;
mod decide;
mod plan;
mod report;
mod run;
mod sheet;
mod tab;
mod walk;

use std::path::PathBuf;

pub use plan::Plan;

/// The first argument that makes this program a test runner instead of the app.
pub const COMMAND: &str = "uji-otomatis";

/// The plan's format, told to an agent that asks.
pub const FORMAT: &str = include_str!("format.md");

/// The line an agent's shell runs for a plan kept in this file.
pub fn command(plan: &str) -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?.to_string_lossy().trim_start_matches(r"\\?\").replace('\\', "/");
    let quoted = |t: &str| if t.contains(' ') { format!("\"{t}\"") } else { t.to_string() };
    Ok(format!("{} {COMMAND} {}", quoted(&exe), quoted(plan)))
}

/// `uji-otomatis <plan.json> [--penyedia a,b] [--tanpa-ingatan] [--tanpa-ulang]`:
/// 0 when all passed, 1 when not, 2 when it could not run.
pub fn main(args: &[String]) -> i32 {
    let Some(file) = args.first().filter(|a| !a.starts_with("--")) else {
        eprintln!("usage: {COMMAND} <plan.json> [--penyedia aturan,jev] [--tanpa-ingatan] [--tanpa-ulang]");
        return 2;
    };
    let on = |name: &str| args.iter().any(|a| a == name);
    let file = PathBuf::from(file);
    let read = std::fs::read_to_string(&file).map_err(|e| format!("{}: {e}", file.display())).and_then(|t| Plan::parse(t.trim_start_matches('\u{feff}')));
    let mut plan = match read { Ok(p) => p, Err(e) => { eprintln!("{COMMAND}: {e}"); return 2; } };
    if let Some(list) = args.iter().position(|a| a == "--penyedia").and_then(|i| args.get(i + 1)) {
        plan.penyedia = list.split(',').map(|p| p.trim().to_string()).collect();
        if let Some(p) = plan.penyedia.iter().find(|p| !plan::PROVIDERS.contains(&p.as_str())) { eprintln!("{COMMAND}: penyedia {p} tidak dikenal"); return 2; }
    }
    // The run's own folder, or beside the plan when started by hand.
    let dir = std::env::var_os("JARWO_UJI_DIR").map(PathBuf::from).or_else(|| file.canonicalize().ok()?.parent().map(PathBuf::from)).unwrap_or_default();
    // Told to the relay: stopping gives this a moment to close its browser and report.
    let _ = std::fs::write(dir.join("rapi"), "");
    let runtime = match tokio::runtime::Builder::new_current_thread().enable_all().build() { Ok(r) => r, Err(e) => { eprintln!("{COMMAND}: {e}"); return 2; } };
    match runtime.block_on(run::run(plan, &dir, run::Options { memory: !on("--tanpa-ingatan"), repeat: !on("--tanpa-ulang") })) {
        Ok(r) => {
            println!("Laporan: {}", dir.join("laporan.md").display());
            i32::from(!r.passed())
        }
        Err(e) => { eprintln!("{COMMAND}: {e}"); 2 }
    }
}
