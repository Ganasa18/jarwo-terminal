// Sample data for a preview of the window outside Buddy (a browser, the
// Chromium UI checks): what the approved mockup shows
// (docs/buddy/mockups/jarwo-terminal/). Nothing here is a real process; the
// window says so in its status bar. Inside Buddy the real sessions are used.
import type { AgentProfile, ChatItem, Session, Tailnet, TerminalState } from "@shared/api/types";
import { SAMPLE_WORKTREE } from "./worktrees";

const ESC = "\x1b[";
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}`;
};
const fg = (hex: string) => (text: string) => `${ESC}38;2;${rgb(hex)}m${text}${ESC}39m`;
const dim = (text: string) => `${ESC}2m${text}${ESC}22m`;
const bold = (text: string) => `${ESC}1m${text}${ESC}22m`;
const orange = fg("#d9775a");
const green = fg("#6cc28f");
const red = fg("#e27878");
const yellow = fg("#d9b45a");
const blue = fg("#7fb7e0");
const lines = (...rows: string[]) => rows.join("\r\n");

const claudeScreen = lines(
  dim("╭─"),
  `${dim("│")} ${orange(bold("✻ Claude Code"))} ${dim("v2.4.12")}`,
  `${dim("│")}   ${dim("Opus 5.5 · Claude Max")}`,
  `${dim("│")}   ${dim("D:\\Dev\\my-app  (feat/dlmodule)")}`,
  dim("╰─"),
  "",
  dim("Dilanjutkan dari Pi · @.jarwo/handoff/2026-10-24-2110.md"),
  "",
  `${dim(">")} lanjutkan backup dlmodule, simpan ke folder`,
  "  backup dengan checksum",
  "",
  `${orange("●")} Saya cek modul backup yang sudah ada dulu.`,
  "",
  `${green("●")} ${bold("Read")}(apps/band-tool/src/backup.rs)`,
  `  ${dim("⎿  Read 212 lines")}`,
  "",
  `${green("●")} ${bold("Update")}(apps/band-tool/src/backup.rs)`,
  `  ${dim("⎿  Updated with")} ${green("24 additions")} ${dim("and")} ${red("3 removals")}`,
  `     ${dim("88")}  ${green("+    let sum = md5::compute(&bytes);")}`,
  `     ${dim("89")}  ${green("+    manifest.push(Entry { name, sum });")}`,
  `     ${dim("90")}  ${red("-    fs::write(out, bytes)?;")}`,
  "",
  `${orange("✶ Menulis manifest…")} ${dim("(38s · ↓ 1.2k token · esc)")}`,
  "",
  dim("────────────────────────────────────────────────"),
  `${dim(">")}`,
  dim("────────────────────────────────────────────────"),
  `${blue("Opus 5.5")} ${dim("|")} feat/dlmodule ${dim("|")} ${orange("⏵⏵ accept edits on")}`,
);

const codexScreen = lines(
  dim("╭─"),
  `${dim("│")} ${bold(">_ OpenAI Codex")} ${dim("(v0.162.0)")}`,
  dim("│"),
  `${dim("│")} ${dim("model:")}       gpt-5.6 medium   ${blue("/model")}`,
  `${dim("│")} ${dim("directory:")}   D:\\Dev\\my-app\\apps\\…`,
  `${dim("│")} ${dim("permissions:")} ${yellow("ask")}`,
  dim("╰─"),
  "",
  `${dim("›")} pecah coding_batch_io jadi modul snapshot dan`,
  "  apply, jaga tes tetap hijau",
  "",
  `${blue("•")} Explored`,
  `  ${dim("└ Read coding_batch_io.rs, coding_batch.rs")}`,
  `${blue("•")} Edited src/coding_batch/snapshot.rs ${green("(+182")} ${red("-0)")}`,
  `${blue("•")} Edited src/coding_batch/apply.rs ${green("(+96")} ${red("-141)")}`,
  "",
  yellow("┌ Allow command?"),
  `${yellow("│")} ${bold("$ cargo test -p jarwo-buddy coding_batch")}`,
  `${yellow("│")} ${bold("1.")} Yes  ${bold("2.")} Yes, jangan tanya lagi  ${bold("3.")} No`,
  yellow("└─"),
);

const prompt = dim("PS D:\\Dev\\my-app\\apps\\opencode-play>");
const shellScreen = lines(
  `${prompt} opencode --version`,
  dim("jarwo: node 20.18.1 (nvm, hanya sesi ini) · PATH dipasang"),
  "1.8.4",
  `${prompt} pnpm i`,
  ` ${ESC}30;43mWARN${ESC}0m Unsupported engine: wanted: {"node":">=22"}`,
  '       (current: {"node":"v20.18.1"})',
  "Lockfile is up to date, resolution step is skipped",
  "Already up to date",
  "",
  "Done in 1.4s using pnpm v10.24.0",
  `${prompt}`,
);

const opencodeScreen = lines(
  `${green(bold("opencode"))} ${dim("1.8.4 · node 20.18.1 (nvm)")}`,
  "",
  dim("Dilanjutkan dari Claude Code · @.jarwo/handoff/2026-10-25-0950.md"),
  "",
  `${dim("┃")} review relay jarwo-terminal-hook: cek ACK izin ≤800 ms`,
  "",
  `${green("✓")} Membaca apps/jarwo-terminal-hook/src/relay.rs`,
  `${green("✓")} Membaca apps/jarwo-terminal-hook/src/pipe.rs`,
  "",
  "Relay sudah memotong izin ke terminal bila notch tidak ACK.",
  "Satu catatan: timeout 108 dtk belum ada tesnya.",
  "",
  `${dim("┃")}`,
);

const piScreen = lines(
  `${blue(bold("π"))} ${dim("pi 0.31.2 · routing tool Jev")}`,
  "",
  `${green("✓")} 4 file diubah, tes lulus (12/12).`,
  dim("Sesi selesai 1 jam lalu."),
);

const flutterScreen = lines(
  dim("PS D:\\Dev\\jarwo-mobile>") + " flutter run -d windows",
  "Launching lib\\main.dart on Windows in debug mode...",
  `${green("√")} Built build\\windows\\x64\\runner\\Debug\\jarwo_mobile.exe`,
  "Flutter run key commands.",
  dim("r Hot reload. R Hot restart. q Quit."),
);

const agents: AgentProfile[] = [
  { id: "claude", name: "Claude Code", short: "CC", color: "#d9775a", kind: "known", command: "~\\.local\\bin\\claude.exe", version: "2.4.12", runtime: "native", nvm: false, login: { state: "ok", label: "Claude Max" }, transcript: true, enabled: true, found: true },
  { id: "codex", name: "Codex", short: "CX", color: "#e6e6ea", kind: "known", command: "%APPDATA%\\npm\\codex.cmd", version: "0.162.0", runtime: "node 22.11 · sistem", nvm: false, login: { state: "ok", label: "ChatGPT Pro" }, transcript: true, enabled: true, found: true },
  { id: "opencode", name: "OpenCode", short: "OC", color: "#49b386", kind: "known", command: "%NVM_HOME%\\v20.18.1\\opencode.cmd", version: "1.8.4", runtime: "node 20.18.1", nvm: true, login: { state: "ok", label: "3 provider" }, transcript: true, enabled: true, found: true },
  { id: "opencode-22", name: "OpenCode", short: "OC", color: "#49b386", kind: "known", command: "%NVM_HOME%\\v22.11.0\\opencode.cmd", version: "1.9.0-beta", runtime: "node 22.11.0", nvm: true, login: { state: "ok", label: "3 provider" }, transcript: true, enabled: true, found: true },
  { id: "pi", name: "Pi", short: "π", color: "#7b93f5", kind: "known", command: "%APPDATA%\\npm\\pi.cmd", version: "0.31.2", runtime: "node 22.11 · sistem", nvm: false, login: { state: "missing", label: "belum login · /login" }, transcript: true, enabled: true, found: true },
  { id: "gemini", name: "Gemini CLI", short: "GM", color: "#4b8cf5", kind: "known", command: "%APPDATA%\\npm\\gemini.cmd", version: "0.19.1", runtime: "node 22.11 · sistem", nvm: false, login: { state: "ok", label: "akun Google" }, transcript: true, enabled: false, found: true },
  { id: "aider", name: "aider", short: "AI", color: "#7a7a86", kind: "generic", command: "~\\.local\\bin\\aider.exe", version: "0.86.1", runtime: "python 3.12", nvm: false, login: { state: "unchecked", label: "tidak diperiksa" }, transcript: false, enabled: false, found: true },
  { id: "pwsh", name: "PowerShell", short: "PS", color: "#5b7fb8", kind: "generic", command: "pwsh.exe", version: "7.5", runtime: "—", nvm: false, login: { state: "unchecked", label: "—" }, transcript: false, enabled: true, found: true },
  { id: "cursor", name: "Cursor Agent", short: "?", color: "#555560", kind: "known", command: "—", version: "—", runtime: "—", nvm: false, login: { state: "unchecked", label: "—" }, transcript: false, enabled: false, found: false },
];

const ROOT = "D:\\Dev\\my-app";
/** A parent folder of three repos: one agent works across them. */
const ACME = "D:\\Dev\\acme";
const minutesAgo = (m: number) => Date.now() - m * 60_000;
const base = { cwd: ROOT, turns: 0, alive: true };

const sessions: Session[] = [
  { ...base, id: "s1", title: "Native dlmodule dan backup", agent: "claude", workspace: "my-app", branch: "feat/dlmodule", state: "busy", detail: "Edit backup.rs", started_ms: minutesAgo(90), last_ms: minutesAgo(2), chain: ["pi", "claude"], turns: 34, screen: claudeScreen },
  { ...base, id: "s2", title: "Rapikan coding_batch", agent: "codex", workspace: "my-app", branch: "refactor/batch-io", state: "ask", detail: "cargo test", started_ms: minutesAgo(40), last_ms: minutesAgo(5), chain: ["codex"], turns: 9, screen: codexScreen },
  { ...base, id: "s3", title: "Review hook relay", agent: "opencode", workspace: "my-app", cwd: SAMPLE_WORKTREE, branch: "jarwo/review-relay", state: "idle", detail: "menunggu input", started_ms: minutesAgo(50), last_ms: minutesAgo(18), chain: ["claude", "opencode"], turns: 6, screen: opencodeScreen },
  { ...base, id: "s4", title: "Routing tool Jev", agent: "pi", workspace: "my-app", branch: "feat/jev-routing", state: "done", detail: "selesai", started_ms: minutesAgo(200), last_ms: minutesAgo(60), chain: ["pi"], turns: 21, alive: false, screen: piScreen },
  { ...base, id: "s5", title: "Terminal 3", agent: "pwsh", workspace: "my-app", branch: "main", state: "idle", detail: "menunggu input", started_ms: minutesAgo(25), last_ms: minutesAgo(20), chain: ["pwsh"], screen: shellScreen },
  { ...base, id: "s7", title: "Tolak PO Box di ekspres", agent: "claude", workspace: "acme", cwd: ACME, branch: "", state: "busy", detail: "Edit validators.ts", started_ms: minutesAgo(30), last_ms: minutesAgo(1), chain: ["claude"], turns: 12, screen: claudeScreen },
  { ...base, id: "s8", title: "Validasi alamat", agent: "codex", workspace: "acme", cwd: `${ACME}\\web`, branch: "feat/checkout", state: "ask", detail: "pnpm test", started_ms: minutesAgo(15), last_ms: minutesAgo(4), chain: ["codex"], turns: 4, screen: codexScreen },
  { ...base, id: "s6", title: "flutter run -d windows", agent: "pwsh", workspace: "jarwo-mobile", cwd: "D:\\Dev\\jarwo-mobile", branch: "main", state: "idle", detail: "menunggu input", started_ms: minutesAgo(200), last_ms: minutesAgo(180), chain: ["pwsh"], screen: flutterScreen },
];

/** The sample project, for the explorer. */
export const SAMPLE_TREE: Record<string, [string, boolean][]> = {
  [ROOT]: [[".claude", true], [".jarwo", true], ["apps", true], ["docs", true], ["runtime", true], ["scripts", true], ["AGENTS.md", false], ["PROGRESS.md", false], ["README.md", false]],
  [`${ROOT}\\apps`]: [["band-tool", true], ["host-bridge", true], ["jarwo-buddy", true], ["jarwo-terminal-hook", true]],
  [`${ROOT}\\apps\\band-tool`]: [["src", true], ["Cargo.toml", false]],
  [`${ROOT}\\apps\\band-tool\\src`]: [["backup.rs", false], ["manifest.rs", false]],
};
export const SAMPLE_CHANGES: [string, string][] = [["apps/band-tool/src/backup.rs", "M"], ["apps/band-tool/src/manifest.rs", "A"], ["apps/band-tool/Cargo.toml", "M"], ["PROGRESS.md", "M"]];

export function sampleState(): TerminalState {
  return {
    sample: true,
    scannedAt: "12:14",
    agents: agents.map((a) => ({ ...a, login: { ...a.login } })),
    workspaces: [
      { name: "my-app", path: ROOT, branch: "main" },
      { name: "jarwo-mobile", path: "D:\\Dev\\jarwo-mobile", branch: "main" },
      { name: "acme", path: ACME, branch: "", repos: ["web|feat/checkout", "api|feat/checkout", "mobile|main"].map((r) => ({ name: r.split("|")[0], path: `${ACME}\\${r.split("|")[0]}`, branch: r.split("|")[1] })) },
    ],
    sessions: sessions.map((s) => ({ ...s, chain: [...s.chain] })),
    // One pane to start with; the owner splits when needed.
    groups: [{ tabs: ["s1", "s2", "s3"], active: "s1" }],
    usage: [
      { agent: "claude", fiveHour: 78, week: 94 },
      { agent: "codex", fiveHour: 31, week: 22 },
    ],
    focused: "s1",
  };
}

/** What a session started here shows until it is a real process. */
export function pendingScreen(agent: AgentProfile, handoffFile: string | null): string {
  return lines(
    `${bold(agent.name)} ${dim(`${agent.version} · ${agent.runtime}`)}`,
    "",
    ...(handoffFile ? [dim(`Dilanjutkan dengan @${handoffFile}`), ""] : []),
    yellow("Contoh: sesi belum dijalankan."),
    dim("Proses CLI sungguhan (ConPTY) masuk di tahap berikutnya."),
  );
}

const AGO = Date.now() - 20 * 60_000;

/** The Chat view of the sample Claude session (the mockup's thread). */
export const SAMPLE_CHAT: ChatItem[] = [
  { k: "user", text: "lanjutkan backup dlmodule, simpan ke folder backup dengan checksum", at: AGO },
  { k: "tool", name: "TodoWrite", text: JSON.stringify({ todos: [{ content: "Baca modul backup lama", status: "completed" }, { content: "Tulis manifest + checksum", status: "completed" }, { content: "Simpan ke folder backup", status: "completed" }, { content: "Jalankan cargo test", status: "in_progress" }] }), result: "" },
  { k: "tool", name: "Read", text: JSON.stringify({ file_path: "apps/band-tool/src/backup.rs" }), result: "212 baris" },
  { k: "tool", name: "Grep", text: JSON.stringify({ pattern: "checksum", path: "apps/band-tool/" }), result: "src/backup.rs:41" },
  { k: "tool", name: "Write", text: JSON.stringify({ file_path: "apps/band-tool/src/manifest.rs", content: "pub struct Manifest {…}" }), result: "File created" },
  { k: "tool", name: "Edit", text: JSON.stringify({ file_path: "apps/band-tool/src/backup.rs", old_string: "fs::write(out, bytes)?;", new_string: "manifest.push(Entry { name, sum });" }), result: "Updated" },
  { k: "tool", name: "Task", text: JSON.stringify({ description: "Tulis tes manifest", prompt: "Tulis tes untuk manifest md5" }), result: "Tes manifest ditulis: 4 kasus." },
  { k: "tool", name: "Bash", text: JSON.stringify({ command: "cargo check -p band-tool" }), result: "Finished dev [unoptimized] target(s) in 4.1s", tok: 1_240_000 },
  { k: "agent", text: "Manifest kini menyimpan `md5` tiap entri; `backup.rs` menulis ke `backup/` dengan nama bertanggal.", at: AGO + 322_000, tok: 86_000 },
  { k: "user", text: "kartu harga di HP berantakan, rapikan jaraknya jadi 24px", at: AGO + 600_000 },
  { k: "tool", name: "mcp__jarwo-terminal__lihat_halaman", text: JSON.stringify({ file: "web/pricing.html", lebar: 390 }), result: "web/pricing.html · lebar 390px · tema terang · y 0–922 dari tinggi halaman 922px\ntangkapan: sample:bad\n[gambar]" },
  { k: "tool", name: "mcp__jarwo-terminal__info_elemen", text: JSON.stringify({ file: "web/pricing.html", selector: ".plan.pro .cta", lebar: 390 }), result: "web/pricing.html @ 390px: 1 elemen cocok dengan `.plan.pro .cta` (lebar halaman 407px).\n1. <a.cta> x 75 y 592 · 332×38 · KELUAR DARI LAYAR KANAN" },
  { k: "tool", name: "Edit", text: JSON.stringify({ file_path: "web/pricing.css", old_string: "gap: 0", new_string: "gap: 24px" }), result: "Updated" },
  { k: "tool", name: "mcp__jarwo-terminal__lihat_halaman", text: JSON.stringify({ file: "web/pricing.html", lebar: 390 }), result: "web/pricing.html · lebar 390px · tema terang · y 0–980 dari tinggi halaman 980px\ntangkapan: sample:good\n[gambar]" },
  { k: "agent", text: "Jarak antar kartu kini `24px` dan tombol `.cta` tidak lagi keluar kartu. Dicek di 390px dan 1280px.", at: AGO + 647_000, tok: 412_500 },
  // Picture cards (routes/ws/cards.rs): the sample backend draws their pictures (chatImage).
  { k: "user", text: "buatkan diagram alur backup dlmodule, termasuk jalur kalau file rusak", at: AGO + 700_000 },
  { k: "tool", name: "Read", text: JSON.stringify({ file_path: "apps/band-tool/src/backup.rs" }), result: "212 baris" },
  {
    k: "tool", name: "mcp__jarwo-terminal__diagram_tulis", text: JSON.stringify({ nama: "alur backup", mermaid: "flowchart TD" }),
    result: "Saved \"alur backup\" as a flow (8 shapes, 7 lines). The owner's chat shows it as a picture: [diagram:alur backup @ .jarwo/previews/diagram-alur-backup-sample.png]",
    card: { kind: "diagram", title: "alur backup", name: "alur backup", root: "D:/Dev/my-app", images: [{ path: "D:/Dev/my-app/.jarwo/previews/diagram-alur-backup-sample.png", name: "alur backup.diag" }], pending: 0, shapes: 8, lines: 7, sequence: false },
  },
  { k: "agent", text: "Diagram `alur backup` sudah dibuat: file yang md5-nya tidak cocok dicatat lalu pemilik dapat peringatan.", at: AGO + 760_000, tok: 96_000 },
  { k: "user", text: "tulis PRD untuk fitur backup dengan checksum", at: AGO + 800_000 },
  { k: "tool", name: "Write", text: JSON.stringify({ file_path: "docs/spec/backup-checksum/PRD.md", content: "# PRD" }), result: "File created" },
  {
    k: "tool", name: "Write", text: JSON.stringify({ file_path: "docs/spec/backup-checksum/USER_FLOW.md", content: "# Alur" }), result: "File created",
    card: {
      kind: "spec", title: "Backup dengan checksum", name: "Backup dengan checksum", root: "D:/Dev/my-app", pending: 0, stage: "menulis", docs: ["PRD.md", "USER_FLOW.md"],
      images: [{ path: "D:/Dev/my-app/.jarwo/previews/spec-backup-checksum-prd-sample.png", name: "PRD.md" }, { path: "D:/Dev/my-app/.jarwo/previews/spec-backup-checksum-user_flow-sample.png", name: "USER_FLOW.md" }],
    },
  },
  { k: "agent", text: "PRD dan alur pengguna sudah ditulis. Satu hal yang perlu kamu putuskan: peringatan dikirim lewat email atau notifikasi aplikasi?", at: AGO + 880_000, tok: 120_000 },
];

/** The sample spec documents the cards above show. */
export const SAMPLE_SPEC_DOCS: Record<string, string> = {
  "PRD.md": `# Backup dengan checksum

## Tujuan
Setiap file backup bisa dicek utuh tanpa membuka isinya.

## Pengguna
Admin yang memulihkan data setelah server gagal.

## Fitur
- Manifest md5 per file
- Jalur file rusak dicatat
- Peringatan ke pemilik

## Di luar cakupan
Backup ke cloud dan enkripsi.`,
  "USER_FLOW.md": `# Alur pengguna

## Alur 1 · Backup
| Langkah | Siapa | Apa |
|---|---|---|
| 1 | Admin | Menjalankan backup dari menu Data |
| 2 | Sistem | Menghitung md5 tiap file |
| 3 | Sistem | Mencatat file rusak dan memberi peringatan |

\`\`\`mermaid
flowchart TD
A-->B
\`\`\``,
};

export const SAMPLE_TAILNET: Tailnet = {
  installed: true,
  error: "",
  machines: [
    { name: "pc-owner", dns: "pc-owner.tail1234.ts.net", os: "windows", ip: "100.84.10.2", online: true, ssh: false, this: true, last_seen: "" },
    { name: "homeserver", dns: "homeserver.tail1234.ts.net", os: "linux", ip: "100.84.10.7", online: true, ssh: true, this: false, last_seen: "" },
    { name: "pixel-8", dns: "pixel-8.tail1234.ts.net", os: "android", ip: "100.84.10.9", online: true, ssh: false, this: false, last_seen: "" },
    { name: "vps-staging", dns: "vps-staging.tail1234.ts.net", os: "linux", ip: "100.84.10.12", online: false, ssh: true, this: false, last_seen: "2026-10-31T08:10:00Z" },
  ],
};
