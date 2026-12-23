// What the Jarwo Terminal window shows. The shapes match src/terminal/
// (domains/agent/scan.rs Profile, domains/session/sessions.rs SessionInfo, domains/workspace/projects.rs); dev/fixtures/sample.ts fills
// them when the page runs outside Buddy (a preview in a browser).

/** A CLI found on this PC. "known" ones have an adapter (status, login,
 *  resume, transcript); "generic" ones just run in a tab. */
export interface AgentProfile {
  id: string;
  name: string;
  /** Two-letter badge. */
  short: string;
  color: string;
  kind: "known" | "generic";
  /** Where it was found, as shown (env vars kept short). */
  command: string;
  version: string;
  runtime: string;
  /** The runtime comes from an nvm folder put on this session's PATH only. */
  nvm: boolean;
  login: { state: "ok" | "missing" | "unchecked"; label: string };
  /** Its transcript can be read for a handoff (else: the screen). */
  transcript: boolean;
  enabled: boolean;
  found: boolean;
  shell?: boolean;
}

export type SessionState = "busy" | "ask" | "idle" | "done";

export interface Session {
  id: string;
  title: string;
  /** Profile id ("claude", "opencode@20.18.1", "pwsh"…). */
  agent: string;
  workspace: string;
  cwd: string;
  branch: string;
  state: SessionState;
  /** What it is doing, one line ("Edit backup.rs", "cargo test"). */
  detail: string;
  started_ms: number;
  last_ms: number;
  /** Agents this work went through, oldest first (π › CC). */
  chain: string[];
  turns: number;
  /** The CLI process is running. */
  alive: boolean;
  /** The model an orchestrator session runs on ("claude-opus-5-5") and its config level ("High"); empty when the CLI picks. */
  model?: string;
  level?: string;
  /** Sample mode only: the terminal's content, ANSI. */
  screen?: string;
}

export interface Workspace {
  name: string;
  path: string;
  branch: string;
  /** A parent folder: the repos in it (empty or absent: one project). */
  repos?: Repo[];
}

/** A repo inside a parent folder. */
export interface Repo {
  name: string;
  path: string;
  branch: string;
}

/** A folder holding several repos, found by the folder dialog (domains/workspace/repos.rs). */
export interface FolderScan {
  path: string;
  name: string;
  repos: { name: string; path: string; branch: string; changes: number; kind: string; idle_days: number | null }[];
}

/** One column of panes: tabs on top, optionally a second session below. */
export interface PaneGroup {
  tabs: string[];
  active: string;
  below?: string;
  /** The column's width, as a share of the others (fr; 1 when unset). */
  size?: number;
  /** How much of the column the upper pane takes when there is one below (0–1). */
  split?: number;
  /** A side picked in Snap Layouts that waits for a session (Snap Assist). */
  slot?: boolean;
  /** The lower side waits for a session. */
  belowSlot?: boolean;
}

export interface Usage {
  agent: string;
  /** Percent used of the 5-hour and the weekly limit (null: unknown). */
  fiveHour: number | null;
  week: number | null;
}

export interface TreeNode {
  name: string;
  path: string;
  dir: boolean;
  /** Loaded on first open. */
  children?: TreeNode[];
  open?: boolean;
}

export interface GitState {
  branch: string;
  root: string;
  /** [path relative to root, code] */
  changes: [string, string][];
}

export interface HandoffChoice {
  summary: boolean;
  turns: boolean;
  files: boolean;
  todo: boolean;
  transcript: boolean;
}

export interface HandoffPreview {
  base: string;
  markdown: string;
  transcript_bytes: number;
  source: string;
}

export interface TerminalState {
  /** Sample data: nothing below is a real process. */
  sample: boolean;
  scannedAt: string;
  agents: AgentProfile[];
  workspaces: Workspace[];
  sessions: Session[];
  groups: PaneGroup[];
  usage: Usage[];
  /** The session the explorer, handoff and new-session dialog refer to. */
  focused: string;
  /** Microsoft's ConPTY is beside Buddy (false: Windows' built-in one). */
  conpty?: boolean;
}

/** A picture card on a Chat step (routes/ws/cards.rs): a diagram an agent
 *  wrote, or the spec documents it wrote in a turn, each drawn as a PNG. */
export interface ChatCard {
  kind: "diagram" | "spec";
  title: string;
  /** The diagram's or blueprint's name, to open it on its page. */
  name: string;
  /** The workspace it is in. */
  root: string;
  images: { path: string; name: string }[];
  /** Pictures the window is still drawing. */
  pending: number;
  shapes?: number;
  lines?: number;
  sequence?: boolean;
  stage?: string;
  docs?: string[];
}

/** One step of a conversation as the Chat view draws it
 *  (routes/ws/transcript.rs items): a tool's result is folded into its step. */
export type ChatItem = (
  | { k: "user" | "agent"; text: string; /** Pictures the owner pasted, saved on the PC (user only). */ pics?: string[] }
  | { k: "tool"; name: string; text: string; result: string; artifact?: OutputHandle; partial?: boolean; design?: { title: string; note: string; kind: string; screens: { name: string; images: { path: string }[] }[] }; card?: ChatCard }
) & {
  /** Epoch ms of the line it came from (a tool step: when its result came). */
  at?: number;
  /** Tokens of the model call it came from, on its first item only. */
  tok?: number;
};

export interface OutputHandle {
  row: string;
  part: number;
  digest: string;
  bytes: number;
}

export interface OutputSelection {
  offset?: number;
  find?: string;
  line?: number;
  end_line?: number;
  pointer?: string;
}

export interface OutputPage {
  text: string;
  offset: number;
  bytes: number;
  source_bytes: number;
  partial: boolean;
  next_offset: number | null;
  next_match: number | null;
}

export interface Transcript {
  /** "jsonl": read from the CLI; "screen": none, read the terminal. */
  source: string;
  version: string;
  items?: ChatItem[];
  unchanged?: boolean;
}

/** A permission request from a CLI in one of our sessions (jarwo-terminal-hook). */
export interface HookRequest {
  request_id: string;
  jarwo_terminal: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
}

/** A machine on the tailnet (domains/remote/tailnet.rs). */
export interface Machine {
  name: string;
  dns: string;
  os: string;
  ip: string;
  online: boolean;
  ssh: boolean;
  this: boolean;
  last_seen: string;
}

export interface Tailnet {
  installed: boolean;
  machines: Machine[];
  error: string;
}

export interface LocalModel {
  name: string;
  url: string;
  up: boolean;
}

/** A shape of a diagram (diagram.rs stores it as JSON; domains/diagram/model/diagram.ts). */
export interface DiagNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  shape:
    | "rect" | "rounded" | "ellipse" | "diamond" | "stadium" | "parallelogram" | "hexagon" | "cylinder"
    | "document" | "cloud" | "triangle" | "process" | "trapezoid" | "text" | "table" | "group";
  text: string;
  fill?: string;
  stroke?: string;
  /** A note kept with the shape, sent to the agent with it. */
  note?: string;
  /** A table's columns. */
  rows?: DiagRow[];
}

export interface DiagRow {
  id: string;
  name: string;
  type?: string;
  key?: "pk" | "fk" | "pk,fk";
}

export interface DiagEdge {
  from: string;
  to: string;
  label?: string;
  /** Lines between tables meet these columns. */
  fromRow?: string;
  toRow?: string;
  route?: "straight" | "orthogonal" | "curved";
  start?: "none" | "arrow" | "open" | "diamond" | "dot" | "one" | "many";
  end?: "none" | "arrow" | "open" | "diamond" | "dot" | "one" | "many";
  dashed?: boolean;
  color?: string;
}

export interface Diagram {
  nodes: DiagNode[];
  edges: DiagEdge[];
  /** An Urutan (sequence) diagram: its text, websequencediagrams syntax; no nodes then. */
  sequence?: string;
  /** Made by an agent from this flow (a sequence from a flow); the flow is left as it was. */
  from?: string;
}

/** Which file uses which (domains/workspace/import_graph.rs). */
export interface ImportGraph {
  nodes: { id: string; lang: "rust" | "js" | "python"; lines: number }[];
  /** [from, to]: `from` uses `to`. */
  edges: [string, string][];
  truncated: boolean;
}

/** Where the design tools are installed (domains/agent/mcp_install.rs). */
export interface McpStatus {
  relay: boolean;
  relay_path: string;
  targets: { agent: string; name: string; found: boolean; installed: boolean; config: string; add: string; remove: string }[];
}

/** The hook relay in Claude Code / Codex (agent_hooks): tab status and Izinkan / Tolak. */
export interface HooksStatus {
  relay: string;
  relay_ready: boolean;
  agents: { id: string; name: string; file: string; installed: boolean; error: string | null }[];
}

/** What Pasang / Lepas will write, shown before it is (agent_hooks/domains/agent/hooks/install.rs). */
export interface HooksPlan {
  agent: string;
  preview: { path: string; added: number; removed: number; diff: string };
  backup: string;
  fingerprint: string;
  install: boolean;
}

/** Spec (domains/spec): a blueprint in docs/spec/<name>/. */
export interface SpecState {
  name: string;
    platform?: string;
  description: string;
  /** analisis · interview · stack · menulis · selesai */
  stage: string;
  roles: string[];
  features: string[];
  complexity: string;
  stack: string[];
  docs: { file: string; note: string }[];
  answers: { question: string; answer: string; at: number }[];
  /** The design looks decided in the interview, the main one first. */
  style?: string[];
  session: string;
  /** The blueprint's steps, oldest first (missing in blueprints from before them). */
  events?: SpecEvent[];
  /** A project that already exists: no interview, the agent writes PROJECT.md. */
  existing?: boolean;
}

/** A step of a blueprint: start, plan, ask, answer or timeout (domains/spec `Event`). */
export interface SpecEvent {
  kind: string;
  at: number;
  data?: Record<string, unknown> | null;
}

/** A question the agent asked with tanya_pengguna, waiting for the owner. */
export interface SpecQuestion {
  id: number;
  root: string;
  blueprint: string;
  name: string;
  session: string;
  question: string;
  topic?: string;
  options?: { teks: string; keterangan?: string; disarankan?: boolean }[];
  number?: number;
  total?: number;
  /** A design look to confirm (tanya_pengguna with gaya): its names, the main first, and why. */
  styles?: string[];
  reasons?: string[];
  at: number;
}

/** A design look (Setelan › Gaya desain; domains/settings/design_styles.rs). */
export interface DesignStyle {
  /** The built-in name's key, or custom-n for the owner's own. */
  id: string;
  name: string;
  also: string[];
  /** The style direction its tokens and fonts start from (design/agent/styles.ts). */
  base: string;
  look: string;
  /** Products it suits. */
  fits: string[];
}

export interface DesignStyleEntry extends DesignStyle {
  kind: "builtin" | "edited" | "custom";
  /** Not offered by agents. */
  hidden: boolean;
}

export interface DesignStyles {
  /** Spec's agent decides a blueprint's look in the interview. */
  decide: boolean;
  /** Looks that may be mixed (1-3); the first is the main one. */
  mix: number;
  styles: DesignStyleEntry[];
}

export interface SpecOpened {
  state: SpecState;
  files: { file: string; bytes: number; modified_ms: number }[];
  /** docs/spec/<slug> */
  dir: string;
  question: SpecQuestion | null;
  /** spec_create only: the writer's first task (domains/spec `kickoff`). */
  kickoff?: string;
}

export type ReviewVerdict = "setuju" | "revisi" | "tolak";
export type ReviewStage = "prd" | "alur" | "ui";

export interface ReviewVote {
  reviewer: string;
  agent: string;
  verdict: ReviewVerdict;
  notes: string;
  findings: string[];
  at?: number;
}

export interface FlowReview {
    platform?: string;
    revision_sent_to?: string;
    revision_sent_at?: number;
  status: string;
  mode: string;
  round: number;
  reviewers: string[];
  votes: ReviewVote[];
  history: { round: number; mode: string; status: string; votes: ReviewVote[] }[];
}

export type CardStatus = "backlog" | "dikerjakan" | "review" | "qa" | "terblokir" | "selesai";
export type CardPriority = "P0" | "P1" | "P2" | "P3";

export interface FlowCard {
  work_attempts?: number;
  review_attempts?: number;
  qa_attempts?: number;
  qa_revision?: string;
  id: string;
  title: string;
  body: string;
  criteria: string[];
  priority: CardPriority;
  deps: string[];
  labels: string[];
  estimate: string;
  status: CardStatus;
  session: string;
  notes: string[];
  /** The AI reviewer session checking it (orchestration "ai"). */
  reviewer?: string;
  /** Times the AI reviewer sent it back. */
  revisions?: number;
  /** New sessions after it was blocked. */
  retries?: number;
  /** Waits in Review for a free AI reviewer. */
  ai_waiting?: boolean;
  /** The QA session testing it in a VM; empty while it waits in the QA queue. */
  tester?: string;
  /** The Docker VM of that QA run. */
  vm?: string;
  /** Times QA sent it back. */
  qa_fails?: number;
  /** Its QA runs' recordings, relative to the workspace. */
  recordings?: string[];
  /** Its level in a model config (Orkestrasi › Model per tugas), and why. */
  level?: string;
  level_why?: string;
}

export interface NewFlowCard {
  judul: string;
  deskripsi: string;
  kriteria: string[];
  prioritas: CardPriority;
  tergantung: string[];
  perkiraan?: string;
}

export interface FlowSettings {
  reviewers: Partial<Record<ReviewStage, string[]>>;
  generator: string;
  worker: string;
  parallel: number;
}

/** How agents run a workspace's issues (.jarwo/orchestration.json; domains/pipeline/orchestration.rs). */
export type OrchestrationMode = "manual" | "semi" | "dark";
/** QA after review: an agent with computer use tests in a Docker VM (domains/qa). */
export interface OrchestrationQa {
  enabled: boolean;
  agent: string;
  route: "auto" | "all";
  parallel: number;
  ram_gb: number;
  cpus: number;
  disk_gb: number;
  screen: "1280x800" | "1440x900" | "390x844";
  app_url: string;
  max_fails: number;
  keep_days: number;
}
export interface Orchestration {
  mode: OrchestrationMode;
  executor: string;
  reviewer: string;
  /** Workers at once (the Dikerjakan queue). */
  parallel: number;
  /** AI reviewers at once. */
  review_parallel: number;
  /** Agent sessions at once over every queue. */
  max_sessions: number;
  qa: OrchestrationQa;
  labels: { label: string; agent: string }[];
  auto_start: boolean;
  after_done: "review" | "ai" | "selesai";
  on_blocked: "stop" | "retry";
  branch_per_issue: boolean;
  tests_required: boolean;
  quota_pause: number;
  stop_after_blocked: number;
  notify: boolean;
  reviewers: Partial<Record<ReviewStage, string[]>>;
  generator: string;
  /** Model per tugas: configs picked like an agent, as "config:<name>". */
  models: OrchestrationModels;
  /** Reviewers get a finished card's history and agents may search it (Memori agen). */
  memory: boolean;
}

export type { MemoryCard, MemoryList, MemoryNote } from "./memory-types";

/** One agent of a level: its CLI, model and effort (empty: the CLI's own). */
export interface LevelAgent {
  agent: string;
  model: string;
  effort: string;
}

/** A level of a model config; its agents are tried in order. */
export interface ModelLevel {
  name: string;
  /** What kind of card belongs here; Jev reads it. */
  about: string;
  agents: LevelAgent[];
}

/** Levels from the highest (strongest) to the lowest (cheapest). */
export interface ModelConfig {
  name: string;
  levels: ModelLevel[];
}

export interface OrchestrationModels {
  configs: ModelConfig[];
  /** Jev gives each issue a level; off, the fallback level. */
  jev: boolean;
  /** The level when Jev is off or unsure (by name). */
  fallback: string;
  /** A card sent back or blocked runs one level higher. */
  escalate: boolean;
  /** The level for AI reviewers and QA testers picked as a config. */
  review_level: string;
}

/** A model a CLI offers the login on this PC (agent_models). */
export interface ModelInfo {
  id: string;
  name: string;
  efforts: string[];
}

export interface ModelList {
  agent: string;
  models: ModelInfo[];
  source: string;
  /** Why no list could be read (a model can still be typed). */
  error: string;
}

/** What the board recorded about an issue (domains/pipeline/diagnostics.rs). */
export interface IssueMetric {
  issue_id: string;
  attempts?: number;
  reviews?: number;
  qa_attempts?: number;
  review_rejections?: number;
  qa_rejections?: number;
  /** Times the owner asked for changes. */
  owner_returns?: number;
  /** Done without a second try; null when that is not known. */
  first_pass?: boolean | null;
  /** Milliseconds per stage, up to now; null for cards from before it was recorded. */
  stage_ms?: Record<string, number> | null;
}

export interface FlowOpened {
    platform?: string;
  pipeline: {
    name: string;
    cards: FlowCard[];
    issue_session: string;
    /** The owner asked for more issues; the generator adds to the cards there. */
    issue_asked?: boolean;
    /** A project that already exists: PROJECT.md for the PRD, flow and design optional. */
    existing?: boolean;
    settings: FlowSettings;
    orch: { running: boolean; agent: string; parallel: number; log: string[]; blocked_run?: number; qa_wait?: string };
  } & Record<ReviewStage, FlowReview>;
  gates: Record<ReviewStage | "issues", string | null>;
  ready: string[];
  issue_metrics?: IssueMetric[];
  issue_running: boolean;
  diagrams: string[];
  design: string;
  designs: string[];
  design_ready: boolean;
  /** A question the agent is waiting on (tanya_pengguna), at any stage; answered in Spec. */
  question?: SpecQuestion | null;
  /** USER_FLOW.md's flows: what screens the design needs. */
  flows?: { code: string; name: string; steps: number }[];
}

/** What runs after a worktree is made (domains/workspace/worktrees.rs). */
export interface WorktreeSetup {
  copy: string[];
  command: string;
}

/** What the new-session dialog needs to offer an isolated worktree. */
export interface WorktreePlan {
  /** The repo root; "" when the folder is not in a git repo. */
  root: string;
  current: string;
  branches: string[];
  setup: WorktreeSetup;
  folder: string;
}

/** A git worktree Jarwo made for a session: its own folder on its own branch. */
export interface Worktree {
  path: string;
  branch: string;
  base: string;
  files: number;
  add: number;
  del: number;
  /** "" ready, "running" (the setup command), or what went wrong. */
  setup: string;
}

export interface WorktreeFile {
  path: string;
  status: string;
  add: number;
  del: number;
}

export interface WorktreeChanges {
  branch: string;
  base: string;
  commits: number;
  files: WorktreeFile[];
}

/** The Git pane's header and its Perubahan tab (domains/workspace/git). */
export interface GitStatus {
  root: string;
  /** "" when HEAD is detached. */
  branch: string;
  /** "origin/feat/x", or "" when never pushed. */
  upstream: string;
  ahead: number;
  behind: number;
  /** The repo's default branch, where a pull request goes. */
  base: string;
  files: WorktreeFile[];
}

export interface GitCommit {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  /** Unix seconds. */
  time: number;
  subject: string;
  /** "HEAD -> main", "origin/main", "tag: v1". */
  refs: string[];
  /** Co-authored-by trailers, joined. */
  coauthors: string;
}

export interface GitCommitDetail extends GitCommit {
  body: string;
  files: WorktreeFile[];
}

export interface GitPr {
  number: number;
  url: string;
  title: string;
  /** "OPEN", "MERGED", "CLOSED". */
  state: string;
}

export interface GitPrInfo {
  branch: string;
  base: string;
  commits: GitCommit[];
  files: number;
  add: number;
  del: number;
  /** null when this git cannot tell. */
  conflicts: boolean | null;
  unpushed: number;
  /** "ok", "login" or "missing". */
  gh: string;
  open: GitPr | null;
}

export interface GitBlame {
  /** By hash; the all-zero hash is a line not committed yet. */
  commits: Record<string, { author: string; email: string; time: number; summary: string }>;
  lines: string[];
}

/** QA: Docker, the VMs that run, the playground and the recordings (routes/ipc/qa.rs). */
export interface QaVm {
  stage?: string;
  name: string;
  since: string;
  status: string;
  /** The live view (noVNC, watch only). */
  view: string | null;
}
export interface QaRecording {
  file: string;
  path: string;
  bytes: number;
  at: number;
}
export interface QaPlayground {
  name: string;
  running: boolean;
  view: string | null;
  /** The live view the owner can click in. */
  control: string | null;
}
export interface QaStatus {
  /** docker: "jalan" or why not; image: "ada", "dibuat", "belum" or the failure. */
  vm: { docker: string; image: string };
  vms: QaVm[];
  playground: QaPlayground;
  recordings: QaRecording[];
  qa: OrchestrationQa;
  /** The playground's agent sessions and the tries they reported. */
  log: { sessions: QaSessionLog[]; reports: QaReport[] };
  /** The Pipeline's testers that hold a VM now. */
  testers: { session: string; vm: string }[];
  examples: QaExample[];
}
/** An element of the VM's browser as it described itself (domains/qa/cdp.rs). */
export interface QaElement {
  tag: string;
  type?: string;
  role?: string;
  label?: string;
  text?: string;
  value?: string;
  id?: string;
  /** Its box on the VM's screen: x, y, w, h in screen pixels. */
  box?: [number, number, number, number];
  url?: string;
}
/** One step the owner took while recording. */
export interface QaStep {
  /** buka · halaman · klik · ketik · pilih · centang · tombol */
  kind: string;
  el?: QaElement;
  value?: string;
  url?: string;
  at?: number;
}
export type QaKind = "positif" | "negatif";
export interface QaMark {
  el: QaElement;
  note: string;
  kind: QaKind;
  /** How many steps came before it. */
  step: number;
}
export interface QaExample {
  id: string;
  name: string;
  kind: QaKind;
  steps: QaStep[];
  marks: QaMark[];
  at: number;
}
export interface QaSessionLog {
  session: string;
  /** coba (one thing) · jelajah (from examples) */
  kind: string;
  label: string;
  examples: string[];
  tries: number;
  at: number;
}
export interface QaReport {
  session: string;
  contoh: string;
  coba: string;
  hasil: "sesuai" | "tidak_sesuai";
  catatan: string;
  at: number;
}
