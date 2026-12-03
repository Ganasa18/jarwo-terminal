// Commands of the Jarwo Terminal window (src/terminal/): one Tauri command,
// `terminal_call`, with a method name — see commands.rs.
import type { DrawAnswer, DrawRequest } from "./draw-agent";
import type { ExportFile } from "./draw-export";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { DrawDoc } from "./draw-model";
import type { LibraryItem, Tags } from "./draw-refs";
import { InputQueue } from "./input-queue";
import type { CardStatus, FlowOpened, FlowSettings, NewFlowCard, ReviewStage, ReviewVerdict, SpecOpened, SpecQuestion } from "./model";
import type { AgentProfile, Diagram, GitState, ImportGraph, HandoffChoice, HandoffPreview, HookRequest, HooksPlan, HooksStatus, LocalModel, McpStatus, Session, Tailnet, Transcript, TreeNode, Usage, Workspace } from "./model";

/** An Openverse photo found for words (design_assets.rs). */
export interface AssetPhoto { id: string; title?: string; creator?: string; license?: string; license_version?: string; license_url?: string; landing?: string; width?: number; height?: number; tags?: string[] }

export interface OpenedFile {
  text: string;
  fingerprint: string;
  eol: "crlf" | "lf";
  bom: boolean;
  readonly: boolean;
}

/** What the page may know of Jev: never the key. */
export interface JevStatus {
  has_key: boolean;
  cap_tokens: number;
  used_today: number;
  /** "connected", "invalid_key", "rate_limited", "network_error", "provider_error", "untested". */
  status: string;
  base_url?: string;
}

/** A design in the list (Desain ▾): its screens, a colour of its own and who reviews it. */
export interface DesignInfo {
  name: string;
  modified_ms: number;
  screens: number;
  /** Screens narrower than 600 px. */
  phone: number;
  pages: number;
  accent: string | null;
  /** Blueprints whose Review UI uses this design. */
  used_by: string[];
}

/** A design put away (.jarwo/arsip/designs/), back with designRestore. */
export interface ArchivedDesign {
  id: string;
  name: string;
  archived_ms: number;
}

export type WindowAction = "drag" | "minimize" | "maximize" | "close";

/** From the panel and the tray: open or bring back the window. */
export const openTerminalWindow = () => invoke<void>("terminal_open_window");

export interface Output { id: string; seq: number; data: string }
export interface Snapshot { seq: number; data: string }

export interface RemoteDevice { id: string; name: string; paired_ms: number; last_ms: number; login: string }
export interface RemoteStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  devices: RemoteDevice[];
  pairing_until_ms: number | null;
  tailscale: { installed: boolean; dns_name: string; serving: boolean; error: string };
}

export interface HandoffStart {
  id: string;
  target: string;
  markdown: string;
  choice: HandoffChoice;
  base: string;
  source_action: "keep" | "pause" | "close";
  cols: number;
  rows: number;
}

/** What the window asks of Buddy. TauriBackend is the real one; the sample
 *  backend (sample-backend.ts) stands in for a browser preview. */
export interface Backend {
  readonly sample: boolean;
  window(action: WindowAction): Promise<void>;
  state(): Promise<{ sessions: Session[]; workspaces: Workspace[]; conpty?: boolean }>;
  agents(rescan: boolean): Promise<AgentProfile[]>;
  setAgentEnabled(id: string, enabled: boolean): Promise<AgentProfile[]>;
  addAgent(path: string): Promise<AgentProfile[]>;
  spawn(agent: string, cwd: string, cols: number, rows: number): Promise<Session>;
  resume(id: string, cols: number, rows: number): Promise<Session>;
  write(id: string, data: string): Promise<void>;
  submit(id: string, text: string): Promise<void>;
  resize(id: string, cols: number, rows: number): Promise<void>;
  snapshot(id: string): Promise<Snapshot>;
  stop(id: string): Promise<void>;
  forget(id: string): Promise<boolean>;
  rename(id: string, title: string): Promise<void>;
  handoffPreview(id: string, choice: HandoffChoice): Promise<HandoffPreview>;
  handoffStart(h: HandoffStart): Promise<Session>;
  pickFolder(): Promise<Workspace[] | null>;
  removeWorkspace(path: string): Promise<Workspace[]>;
  tree(path: string): Promise<TreeNode[]>;
  git(path: string): Promise<GitState>;
  usage(): Promise<Usage[]>;
  remoteStatus(): Promise<RemoteStatus>;
  remoteEnable(enabled: boolean): Promise<RemoteStatus>;
  remotePair(): Promise<{ code: string; until_ms: number }>;
  remoteRemove(id: string): Promise<RemoteStatus>;
  remoteServe(on: boolean): Promise<RemoteStatus>;
  /** The conversation for the Chat view; `after` = the version already shown. */
  transcript(id: string, after: string): Promise<Transcript>;
  tailnet(): Promise<Tailnet>;
  /** A session on a tailnet machine: `tailscale ssh [user@]host`. */
  sshOpen(target: string, cols: number, rows: number): Promise<Session>;
  localModels(): Promise<LocalModel[]>;
  /** Izinkan / Tolak on a request a CLI in one of our sessions is waiting on. */
  hookAnswer(requestId: string, decision: "allow" | "deny"): Promise<boolean>;
  onHook(f: (r: HookRequest) => void, settled: (requestId: string) => void): void;
  /** The workspace's changed files, to the window (`design-files`), shared by its pages. */
  /** A picture for an agent, into .jarwo/attachments; its workspace-relative path. */
  designAttach(root: string, data: string): Promise<string>;
  diagrams(root: string): Promise<{ name: string; modified_ms: number }[]>;
  diagramLoad(root: string, name: string): Promise<Diagram>;
  diagramSave(root: string, name: string, diagram: Diagram): Promise<void>;
  diagramRemove(root: string, name: string): Promise<void>;
  /** Mermaid text and a PNG beside the diagram, for an agent to read. */
  diagramExport(root: string, name: string, mermaid: string, png: string): Promise<{ mermaid: string; png: string }>;
  importGraph(root: string, folder: string): Promise<ImportGraph>;
  /** Designs (Gambar mode), `.jarwo/designs/<name>.jdsgn`. */
  designs(root: string): Promise<{ name: string; modified_ms: number }[]>;
  designDocLoad(root: string, name: string): Promise<DrawDoc>;
  designDocSave(root: string, name: string, doc: DrawDoc): Promise<void>;
  /** Put away in .jarwo/arsip/designs/ (not deleted): the archive id. */
  designDocRemove(root: string, name: string): Promise<string>;
  designOverview(root: string): Promise<DesignInfo[]>;
  designArchived(root: string): Promise<ArchivedDesign[]>;
  /** Back under its old name: the name. */
  designRestore(root: string, id: string): Promise<string>;
  /** Blueprints reviewing it follow the new name. */
  designRename(root: string, from: string, to: string): Promise<void>;
  /** A copy beside it: the copy's name. */
  designDuplicate(root: string, name: string): Promise<string>;
  /** Writes an export to <dest or jarwo-export>/<name>/. */
  designWriteExport(root: string, dest: string, name: string, files: ExportFile[]): Promise<{ dir: string; files: number }>;
  /** Screens in phone frames as a PNG in jarwo-export/: the file written. */
  designPresent(root: string, design: string, html: string, width: number, dark: boolean): Promise<string>;
  /** The reference library on this PC (design_refs.rs): no pictures in the list. */
  designRefs(): Promise<LibraryItem[]>;
  /** One library picture as a data URL. */
  designRefImage(id: string): Promise<string>;
  designRefSave(item: { name: string; tags: Tags; suggested?: Tags; note?: string; image: string }): Promise<LibraryItem>;
  designRefUpdate(id: string, patch: { name?: string; tags?: Tags; suggested?: Tags; note?: string }): Promise<LibraryItem[]>;
  designRefRemove(id: string): Promise<LibraryItem[]>;
  /** A link of the internet bank in the default browser (dribbble.com only). */
  designRefOpen(url: string): Promise<void>;
  /** A Fluent Emoji 3D object by its repo path, as a data URL (design_assets.rs). */
  assetObject(path: string): Promise<string>;
  /** Openverse photos for words, licensed for commercial use and changes. */
  assetPhotos(query: string): Promise<AssetPhoto[]>;
  /** One Openverse photo by id, as a data URL. */
  assetPhoto(id: string): Promise<string>;
  /** Jev from Connector (jev.rs): whether it can be called; never the key. */
  jevStatus(): Promise<JevStatus>;
  /** Setelan: the interface language and the agents' (ui_lang.rs), for prompts and the phone. */
  uiLanguageSet(ui: string, agent: string): Promise<void>;
  /** Stored encrypted for this Windows user; never read back to the page. */
  jevSaveKey(key: string): Promise<JevStatus>;
  jevRemove(): Promise<JevStatus>;
  /** One small request: is the key accepted. */
  jevTest(): Promise<JevStatus>;
  jevSetCap(cap: number): Promise<JevStatus>;
  /** One Jev choice; null when Jev is off, out of budget or did not answer. */
  jevDecide(question: string, choices: Record<string, string>, context: string): Promise<{ choice: string; confidence: number } | null>;
  /** An agent's canvas tool (draw_tool.rs); the answer goes back with drawReply. */
  onDrawRequest(f: (r: DrawRequest) => void): void;
  drawReply(id: number, answer: DrawAnswer): Promise<void>;
  /** The Windows folder dialog for where exports go (null: cancelled). */
  designExportPick(): Promise<string | null>;
  /** Explorer at an export folder. */
  designExportReveal(dir: string): Promise<void>;
  /** An exported .html page of that folder in the PC's browser. */
  designExportOpen(dir: string, file: string): Promise<void>;
  /** Kode (IDE): a workspace file as text, guarded saves, the committed version. */
  fileRead(root: string, path: string): Promise<OpenedFile>;
  fileStat(root: string, path: string): Promise<string>;
  /** Fails with "konflik" when the file changed since `base`, unless `force`. */
  fileWrite(root: string, path: string, text: string, base: string, eol: string, bom: boolean, force?: boolean): Promise<string>;
  /** Kode → Folder baru (one level, inside an existing folder). */
  dirCreate(root: string, path: string): Promise<void>;
  fileHead(root: string, path: string): Promise<string>;
  fileList(root: string): Promise<string[]>;
  fileSearch(root: string, query: string): Promise<{ path: string; line: number; text: string }[]>;
  /** A capture the agent's design tool saved, base64 PNG. */
  shot(path: string): Promise<string>;
  chatImage(id: string, path: string): Promise<string>;
  mcpStatus(): Promise<McpStatus>;
  mcpInstall(agent: string, on: boolean): Promise<McpStatus>;
  hooksStatus(): Promise<HooksStatus>;
  hooksPreview(agent: string, install: boolean): Promise<HooksPlan>;
  /** Writes exactly the previewed change; the backup's path ("" = there was no file). */
  hooksApply(agent: string, install: boolean, fingerprint: string): Promise<string>;
  /** Spec (spec.rs): blueprints in docs/spec, the agent's questions. */
  specList(root: string): Promise<{ name: string; stage: string; docs: number }[]>;
  specOpen(root: string, name: string): Promise<SpecOpened>;
  specCreate(root: string, name: string, description: string, session: string, platform?: string): Promise<SpecOpened>;
  specDelete(root: string, name: string): Promise<{ archive: string }>;
  specDoc(root: string, name: string, file: string): Promise<string>;
  specAnswer(id: number, answer: string): Promise<void>;
  onSpec(changed: (e: { root: string; name: string }) => void, asked: (q: SpecQuestion) => void, done: (id: number) => void): void;
  flowOpen(root: string, name: string): Promise<FlowOpened>;
  flowReviewStart(root: string, name: string, stage: ReviewStage, agents: string[]): Promise<FlowOpened>;
  flowReviewDecide(root: string, name: string, stage: ReviewStage, verdict: ReviewVerdict, notes: string): Promise<FlowOpened>;
  flowReviewSkip(root: string, name: string): Promise<FlowOpened>;
  flowLinkDesign(root: string, name: string, target: string): Promise<FlowOpened>;
  flowDesignUi(root: string, name: string, session: string, target: string, platform?: string): Promise<FlowOpened>;
  flowRevise(root: string, name: string, stage: ReviewStage, session: string, notes: string): Promise<FlowOpened>;
  flowIssuesStart(root: string, name: string, agent: string): Promise<FlowOpened>;
  flowCardAdd(root: string, name: string, issue: NewFlowCard): Promise<FlowOpened>;
  flowCardMove(root: string, name: string, id: string, status: CardStatus): Promise<FlowOpened>;
  flowOrchestrate(root: string, name: string, run: boolean, agent: string, parallel: number): Promise<FlowOpened>;
  flowSettingsSave(root: string, name: string, settings: FlowSettings): Promise<FlowOpened>;
  onFlow(changed: (e: { root: string; name: string }) => void): void;
  onOutput(f: (o: Output) => void): void;
  onSession(f: (s: Session) => void): void;
  onForgot(f: (id: string) => void): void;
}

const call = <T>(method: string, params: Record<string, unknown> = {}) => invoke<T>("terminal_call", { method, params });

export class TauriBackend implements Backend {
  readonly sample = false;
  private input = new InputQueue((id, data) => call<void>("write", { id, data }), (id, text) => call<void>("submit", { id, text }));
  window = (action: WindowAction) => call<void>("window", { action });
  state = () => call<{ sessions: Session[]; workspaces: Workspace[]; conpty?: boolean }>("state");
  agents = (rescan: boolean) => call<AgentProfile[]>("agents", { rescan });
  setAgentEnabled = (id: string, enabled: boolean) => call<AgentProfile[]>("agent_enabled", { id, enabled });
  addAgent = (path: string) => call<AgentProfile[]>("agent_add", { path });
  spawn = (agent: string, cwd: string, cols: number, rows: number) => call<Session>("spawn", { agent, cwd, cols, rows });
  resume = (id: string, cols: number, rows: number) => call<Session>("resume", { id, cols, rows });
  write = (id: string, data: string) => this.input.write(id, data);
  submit = (id: string, text: string) => this.input.submit(id, text);
  resize = (id: string, cols: number, rows: number) => call<void>("resize", { id, cols, rows });
  snapshot = (id: string) => call<Snapshot>("snapshot", { id });
  stop = (id: string) => {
    this.input.cancel(id);
    return call<void>("stop", { id });
  };
  forget = (id: string) => call<boolean>("forget", { id });
  rename = (id: string, title: string) => call<void>("rename", { id, title });
  handoffPreview = (id: string, choice: HandoffChoice) => call<HandoffPreview>("handoff_preview", { id, choice });
  handoffStart = (h: HandoffStart) => call<Session>("handoff_start", { ...h });
  pickFolder = () => call<Workspace[] | null>("pick_folder");
  removeWorkspace = (path: string) => call<Workspace[]>("workspace_remove", { path });
  tree = (path: string) => call<TreeNode[]>("tree", { path });
  git = (path: string) => call<GitState>("git", { path });
  usage = () => call<Usage[]>("usage");
  remoteStatus = () => call<RemoteStatus>("remote_status");
  remoteEnable = (enabled: boolean) => call<RemoteStatus>("remote_enable", { enabled });
  remotePair = () => call<{ code: string; until_ms: number }>("remote_pair");
  remoteRemove = (id: string) => call<RemoteStatus>("remote_device_remove", { id });
  remoteServe = (on: boolean) => call<RemoteStatus>("remote_serve", { on });
  transcript = (id: string, after: string) => call<Transcript>("transcript", { id, after });
  tailnet = () => call<Tailnet>("tailnet");
  sshOpen = (target: string, cols: number, rows: number) => call<Session>("ssh_open", { target, cols, rows });
  localModels = () => call<LocalModel[]>("local_models");
  hookAnswer = (requestId: string, decision: "allow" | "deny") => invoke<boolean>("agent_hook_answer", { requestId, decision });
  designAttach = (root: string, data: string) => call<string>("design_attach", { root, data });
  diagrams = (root: string) => call<{ name: string; modified_ms: number }[]>("diagrams", { root });
  diagramLoad = (root: string, name: string) => call<Diagram>("diagram_load", { root, name });
  diagramSave = (root: string, name: string, diagram: Diagram) => call<void>("diagram_save", { root, name, diagram });
  diagramRemove = (root: string, name: string) => call<void>("diagram_remove", { root, name });
  diagramExport = (root: string, name: string, mermaid: string, png: string) => call<{ mermaid: string; png: string }>("diagram_export", { root, name, mermaid, png });
  importGraph = (root: string, folder: string) => call<ImportGraph>("import_graph", { root, folder });
  designs = (root: string) => call<{ name: string; modified_ms: number }[]>("designs", { root });
  designDocLoad = (root: string, name: string) => call<DrawDoc>("design_doc_load", { root, name });
  designDocSave = (root: string, name: string, doc: DrawDoc) => call<void>("design_doc_save", { root, name, doc });
  designDocRemove = (root: string, name: string) => call<string>("design_doc_remove", { root, name });
  designOverview = (root: string) => call<DesignInfo[]>("design_overview", { root });
  designArchived = (root: string) => call<ArchivedDesign[]>("design_archived", { root });
  designRestore = (root: string, id: string) => call<string>("design_restore", { root, id });
  designRename = (root: string, from: string, to: string) => call<void>("design_rename", { root, from, to });
  designDuplicate = (root: string, name: string) => call<string>("design_duplicate", { root, name });
  designWriteExport = (root: string, dest: string, name: string, files: ExportFile[]) => call<{ dir: string; files: number }>("design_write_export", { root, dest, name, files });
  designPresent = (root: string, design: string, html: string, width: number, dark: boolean) => call<string>("design_present", { root, design, html, width, dark });
  designRefs = () => call<LibraryItem[]>("design_refs", {});
  designRefImage = (id: string) => call<string>("design_ref_image", { id });
  designRefSave = (item: { name: string; tags: Tags; suggested?: Tags; note?: string; image: string }) => call<LibraryItem>("design_ref_save", { item });
  designRefUpdate = (id: string, patch: { name?: string; tags?: Tags; suggested?: Tags; note?: string }) => call<LibraryItem[]>("design_ref_update", { id, patch });
  designRefRemove = (id: string) => call<LibraryItem[]>("design_ref_remove", { id });
  designRefOpen = (url: string) => call<void>("design_ref_open", { url });
  assetObject = (path: string) => call<string>("design_asset_object", { path });
  assetPhotos = (query: string) => call<AssetPhoto[]>("design_asset_photos", { query });
  assetPhoto = (id: string) => call<string>("design_asset_photo", { id });
  jevStatus = () => call<JevStatus>("jev_status", {});
  uiLanguageSet = (ui: string, agent: string) => call<void>("ui_language_set", { ui, agent });
  jevSaveKey = (key: string) => call<JevStatus>("jev_save_key", { key });
  jevRemove = () => call<JevStatus>("jev_remove", {});
  jevTest = () => call<JevStatus>("jev_test", {});
  jevSetCap = (cap: number) => call<JevStatus>("jev_set_cap", { cap });
  jevDecide = (question: string, choices: Record<string, string>, context: string) => call<{ choice: string; confidence: number } | null>("jev_decide", { question, choices, context });
  onDrawRequest(f: (r: DrawRequest) => void): void {
    void listen<DrawRequest>("draw-request", (e) => f(e.payload));
  }
  drawReply = (id: number, answer: DrawAnswer) => call<void>("draw_reply", { id, answer });
  designExportPick = () => call<string | null>("design_export_pick", {});
  designExportReveal = (dir: string) => call<void>("design_export_reveal", { dir });
  designExportOpen = (dir: string, file: string) => call<void>("design_export_open", { dir, file });
  fileRead = (root: string, path: string) => call<OpenedFile>("file_read", { root, path });
  fileStat = (root: string, path: string) => call<string>("file_stat", { root, path });
  dirCreate = (root: string, path: string) => call<void>("dir_create", { root, path });
  fileWrite = (root: string, path: string, text: string, base: string, eol: string, bom: boolean, force = false) => call<string>("file_write", { root, path, text, base, eol, bom, force });
  fileHead = (root: string, path: string) => call<string>("file_head", { root, path });
  fileList = (root: string) => call<string[]>("file_list", { root });
  fileSearch = (root: string, query: string) => call<{ path: string; line: number; text: string }[]>("file_search", { root, query });
  shot = (path: string) => call<{ data: string }>("shot", { path }).then((r) => r.data);
  chatImage = (id: string, path: string) => call<{ mime: string; data: string }>("chat_image", { id, path }).then((r) => `data:${r.mime};base64,${r.data}`);
  mcpStatus = () => call<McpStatus>("mcp_status");
  mcpInstall = (agent: string, on: boolean) => call<McpStatus>("mcp_install", { agent, on });
  hooksStatus = () => call<HooksStatus>("hooks_status");
  hooksPreview = (agent: string, install: boolean) => call<HooksPlan>("hooks_preview", { agent, install });
  hooksApply = (agent: string, install: boolean, fingerprint: string) => call<string>("hooks_apply", { agent, install, fingerprint });
  specList = (root: string) => call<{ name: string; stage: string; docs: number }[]>("spec_list", { root });
  specOpen = (root: string, name: string) => call<SpecOpened>("spec_open", { root, name });
  specCreate = (root: string, name: string, description: string, session: string, platform = "") => call<SpecOpened>("spec_create", { root, name, description, session, platform });
  specDelete = (root: string, name: string) => call<{ archive: string }>("spec_delete", { root, name });
  specDoc = (root: string, name: string, file: string) => call<string>("spec_doc", { root, name, file });
  specAnswer = (id: number, answer: string) => call<void>("spec_answer", { id, answer });
  flowOpen = (root: string, name: string) => call<FlowOpened>("flow_open", { root, name });
  flowReviewStart = (root: string, name: string, stage: ReviewStage, agents: string[]) => call<FlowOpened>("flow_review_start", { root, name, stage, mode: "ai", agents });
  flowReviewDecide = (root: string, name: string, stage: ReviewStage, verdict: ReviewVerdict, notes: string) => call<FlowOpened>("flow_review_decide", { root, name, stage, verdict, notes });
  flowReviewSkip = (root: string, name: string) => call<FlowOpened>("flow_review_skip", { root, name, stage: "ui" });
  flowLinkDesign = (root: string, name: string, target: string) => call<FlowOpened>("flow_ui_link", { root, name, target });
  flowDesignUi = (root: string, name: string, session: string, target: string, platform = "") => call<FlowOpened>("flow_design_ui", { root, name, session, target, platform });
  flowRevise = (root: string, name: string, stage: ReviewStage, session: string, notes: string) => call<FlowOpened>("flow_revise", { root, name, stage, session, notes });
  flowIssuesStart = (root: string, name: string, agent: string) => call<FlowOpened>("flow_issues_start", { root, name, agent });
  flowCardAdd = (root: string, name: string, issue: NewFlowCard) => call<FlowOpened>("flow_card_add", { root, name, issue });
  flowCardMove = (root: string, name: string, id: string, status: CardStatus) => call<FlowOpened>("flow_card_move", { root, name, id, status });
  flowOrchestrate = (root: string, name: string, run: boolean, agent: string, parallel: number) => call<FlowOpened>("flow_orchestrate", { root, name, run, agent, parallel });
  flowSettingsSave = (root: string, name: string, settings: FlowSettings) => call<FlowOpened>("flow_settings_save", { root, name, settings });
  onFlow(changed: (e: { root: string; name: string }) => void): void {
    void listen<{ root: string; name: string }>("flow-changed", (e) => changed(e.payload));
  }
  onSpec(changed: (e: { root: string; name: string }) => void, asked: (q: SpecQuestion) => void, done: (id: number) => void): void {
    void listen<{ root: string; name: string }>("spec-changed", (e) => changed(e.payload));
    void listen<SpecQuestion>("spec-question", (e) => asked(e.payload));
    void listen<{ id: number }>("spec-question-done", (e) => done(e.payload.id));
  }
  onHook(f: (r: HookRequest) => void, settled: (requestId: string) => void): void {
    // No notch here: the window holding the request is what starts the long wait (agent_hooks/pipe.rs).
    void listen<HookRequest>("agent-hook", (e) => {
      if (!e.payload.request_id) return;
      void invoke<boolean>("agent_hook_ack", { requestId: e.payload.request_id });
      f(e.payload);
    });
    void listen<{ request_id: string }>("agent-hook-settled", (e) => settled(e.payload.request_id));
  }
  onOutput(f: (o: Output) => void): void {
    void listen<Output>("terminal-output", (e) => f(e.payload));
  }
  onSession(f: (s: Session) => void): void {
    void listen<Session>("terminal-session", (e) => {
      if (!e.payload.alive) this.input.cancel(e.payload.id);
      f(e.payload);
    });
  }
  onForgot(f: (id: string) => void): void {
    void listen<{ id: string }>("terminal-forgot", (e) => f(e.payload.id));
  }
}
