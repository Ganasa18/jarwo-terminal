// Stands in for Buddy when the page runs in a plain browser (previews and
// the Chromium UI checks): the sample sessions from sample.ts, kept in
// memory. Nothing runs.
import { OBJECTS_COMMIT } from "./draw-objects";
import type { DrawAnswer, DrawRequest } from "./draw-agent";
import type { ExportFile } from "./draw-export";
import type { AssetPhoto, Backend, HandoffStart, JevStatus, OpenedFile, Output, RemoteStatus, Snapshot, WindowAction } from "./api";
import type { AgentProfile, Diagram, GitState, McpStatus, HandoffChoice, HandoffPreview, HookRequest, HooksPlan, HooksStatus, Session, Tailnet, Transcript, TreeNode, Usage, Workspace } from "./model";
import type { DrawDoc } from "./draw-model";
import type { LibraryItem, Tags } from "./draw-refs";
import { SampleSpec } from "./sample-spec";
import { SAMPLE_FILES, SAMPLE_HEAD } from "./sample-files";
import { SAMPLE_DIAGRAM, SAMPLE_DRAW, SAMPLE_GRAPH } from "./sample-design";
import { pendingScreen, SAMPLE_CHANGES, SAMPLE_CHAT, SAMPLE_TAILNET, SAMPLE_TREE, sampleState } from "./sample";

async function toDataUrl(r: Response): Promise<string> {
  if (!r.ok) throw new Error(`could not fetch the picture: ${r.status}`);
  const blob = await r.blob();
  return new Promise((ok, fail) => {
    const f = new FileReader();
    f.onload = () => ok(String(f.result));
    f.onerror = () => fail(f.error);
    f.readAsDataURL(blob);
  });
}

export class SampleBackend implements Backend {
  readonly sample = true;
  private data = sampleState();
  private spec = new SampleSpec(this.data.workspaces[0]?.path ?? "");
  specList = (root: string) => this.spec.list(root);
  specOpen = (root: string, name: string) => this.spec.open(root, name);
  specCreate = (root: string, name: string, description: string, session: string) => this.spec.create(root, name, description, session);
  specDoc = (root: string, name: string, file: string) => this.spec.doc(root, name, file);
  specAnswer = (id: number, answer: string) => this.spec.answer(id, answer);
  onSpec = (...a: Parameters<SampleSpec["on"]>) => this.spec.on(...a);
  private sessionListeners: ((s: Session) => void)[] = [];
  private counter = 0;

  window = async (_action: WindowAction) => undefined;
  state = async () => ({ sessions: this.data.sessions, workspaces: this.data.workspaces });
  agents = async (_rescan: boolean) => this.data.agents;
  setAgentEnabled = async (id: string, enabled: boolean) => {
    const a = this.data.agents.find((x) => x.id === id);
    if (a) a.enabled = enabled;
    return this.data.agents;
  };
  addAgent = async (path: string) => {
    const name = path.split(/[\\/]/).pop()!.replace(/\.(exe|cmd|bat)$/i, "");
    this.data.agents.push({ id: `custom-${name}`, name, short: name.slice(0, 2).toUpperCase(), color: "#7a7a86", kind: "generic", command: path, version: "—", runtime: "—", nvm: false, login: { state: "unchecked", label: "tidak diperiksa" }, transcript: false, enabled: true, found: true });
    return this.data.agents;
  };
  spawn = async (agentId: string, cwd: string) => this.make(agentId, cwd, null, []);
  resume = async (id: string) => {
    const s = this.data.sessions.find((x) => x.id === id)!;
    s.alive = true;
    s.state = "idle";
    s.detail = "dilanjutkan";
    this.emit(s);
    return s;
  };
  write = async () => undefined;
  resize = async () => undefined;
  snapshot = async (id: string): Promise<Snapshot> => ({ seq: 1, data: this.data.sessions.find((s) => s.id === id)?.screen ?? "" });
  stop = async (id: string) => {
    const s = this.data.sessions.find((x) => x.id === id);
    if (!s) return;
    s.alive = false;
    s.state = "done";
    s.detail = "selesai";
    this.emit(s);
  };
  forget = async (id: string) => {
    this.data.sessions = this.data.sessions.filter((s) => s.id !== id || s.alive);
    return true;
  };
  rename = async () => undefined;
  handoffPreview = async (id: string, choice: HandoffChoice): Promise<HandoffPreview> => {
    const s = this.data.sessions.find((x) => x.id === id)!;
    const lines = [`# Lanjutan sesi: ${s.title}`, `Dari ${s.agent}, ${s.turns} giliran, cabang ${s.branch}. Folder: ${s.cwd}`];
    if (choice.summary) lines.push("", "## Tujuan (permintaan pertama)", "lanjutkan backup dlmodule, simpan ke folder backup dengan checksum");
    if (choice.todo) lines.push("", "## Status", "- [x] backup.rs: hitung checksum per entry", "- [x] manifest.rs: tulis/baca manifest.json", "- [ ] uji backup di perangkat");
    if (choice.files) lines.push("", "## File disentuh", ...SAMPLE_CHANGES.map(([p]) => `- ${p}`));
    if (choice.turns) lines.push("", "## Giliran terakhir", "**owner:** lanjutkan backup dlmodule", "**agen:** manifest sudah ditulis; sisa uji di perangkat…");
    lines.push("", "## Untuk agen yang melanjutkan", "Jangan ulangi pekerjaan yang sudah selesai. Lanjutkan dari status di atas.");
    if (choice.transcript) lines.push("Transkrip lengkap: .jarwo/handoff/2026-10-25-1214.transcript.md");
    return { base: ".jarwo/handoff/2026-10-25-1214", markdown: lines.join("\n"), transcript_bytes: 421_000, source: "contoh" };
  };
  handoffStart = async (h: HandoffStart) => {
    const from = this.data.sessions.find((x) => x.id === h.id)!;
    const s = await this.make(h.target, from.cwd, `${h.base}.md`, [...from.chain]);
    s.title = from.title;
    if (h.source_action === "close") await this.stop(from.id);
    return s;
  };
  pickFolder = async () => null;
  removeWorkspace = async (path: string) => {
    this.data.workspaces = this.data.workspaces.filter((w) => w.path !== path);
    return this.data.workspaces;
  };
  tree = async (path: string): Promise<TreeNode[]> => (SAMPLE_TREE[path] ?? []).map(([name, dir]) => ({ name, dir, path: `${path}\\${name}` }));
  git = async (path: string): Promise<GitState> => ({ branch: "feat/dlmodule", root: path, changes: SAMPLE_CHANGES });
  usage = async (): Promise<Usage[]> => this.data.usage;
  private remote: RemoteStatus = {
    enabled: true, running: true, port: 47821, pairing_until_ms: null,
    devices: [{ id: "d1", name: "Pixel 8", paired_ms: Date.now() - 86_400_000, last_ms: Date.now() - 600_000, login: "owner@github" }],
    tailscale: { installed: true, dns_name: "pc-owner.tail1234.ts.net", serving: true, error: "" },
  };
  remoteStatus = async () => this.remote;
  remoteEnable = async (enabled: boolean) => ({ ...(this.remote = { ...this.remote, enabled, running: enabled }) });
  remotePair = async () => {
    this.remote.pairing_until_ms = Date.now() + 600_000;
    return { code: "48213097", until_ms: this.remote.pairing_until_ms };
  };
  remoteRemove = async (id: string) => ({ ...(this.remote = { ...this.remote, devices: this.remote.devices.filter((d) => d.id !== id) }) });
  remoteServe = async (on: boolean) => ({ ...(this.remote = { ...this.remote, tailscale: { ...this.remote.tailscale, serving: on } }) });
  transcript = async (id: string, after: string): Promise<Transcript> => {
    const s = this.data.sessions.find((x) => x.id === id);
    const known = s?.agent !== "pwsh";
    if (after === "1") return { source: "jsonl", version: "1", unchanged: true };
    return known ? { source: "jsonl", version: "1", items: SAMPLE_CHAT } : { source: "screen", version: "", items: [] };
  };
  tailnet = async (): Promise<Tailnet> => SAMPLE_TAILNET;
  sshOpen = async (target: string) => {
    const s = await this.make("pwsh", "C:\\Users\\owner", null, []);
    s.agent = `ssh:${target}`;
    s.title = `SSH · ${target.split("@").pop()!.split(".")[0]}`;
    return s;
  };
  localModels = async () => [{ name: "Ollama", url: "127.0.0.1:11434", up: true }, { name: "LM Studio", url: "127.0.0.1:1234", up: false }];
  hookAnswer = async () => true;
  private diagramStore = new Map<string, Diagram>([["alur backup", SAMPLE_DIAGRAM]]);
  designAttach = async () => `.jarwo/attachments/${Date.now()}-0.png`;
  diagrams = async () => [...this.diagramStore.keys()].map((name) => ({ name, modified_ms: Date.now() }));
  diagramLoad = async (_root: string, name: string) => structuredClone(this.diagramStore.get(name) ?? { nodes: [], edges: [] });
  diagramSave = async (_root: string, name: string, diagram: Diagram) => void this.diagramStore.set(name, structuredClone(diagram));
  diagramRemove = async (_root: string, name: string) => void this.diagramStore.delete(name);
  diagramExport = async (_root: string, name: string) => ({ mermaid: `.jarwo/diagrams/${name}.md`, png: `.jarwo/diagrams/${name}.png` });
  importGraph = async () => SAMPLE_GRAPH;
  private drawStore = new Map<string, DrawDoc>([["aplikasi", SAMPLE_DRAW]]);
  designs = async () => [...this.drawStore.keys()].map((name) => ({ name, modified_ms: Date.now() }));
  designDocLoad = async (_root: string, name: string) => structuredClone(this.drawStore.get(name) ?? { version: 1 as const, screens: [] });
  designDocSave = async (_root: string, name: string, doc: DrawDoc) => void this.drawStore.set(name, structuredClone(doc));
  designDocRemove = async (_root: string, name: string) => void this.drawStore.delete(name);
  written: { dest: string; name: string; files: ExportFile[] }[] = [];
  designWriteExport = async (root: string, dest: string, name: string, files: ExportFile[]) => {
    this.written.push({ dest, name, files });
    return { dir: `${dest || `${root}\\jarwo-export`}\\${name}`, files: files.length };
  };
  drawRequest: ((r: DrawRequest) => void) | null = null;
  drawAnswers = new Map<number, DrawAnswer>();
  onDrawRequest(f: (r: DrawRequest) => void): void {
    this.drawRequest = f;
  }
  drawReply = async (id: number, answer: DrawAnswer) => void this.drawAnswers.set(id, answer);
  /** The pages a presentation would be taken from. */
  presented: { design: string; html: string; width: number; dark: boolean }[] = [];
  designPresent = async (root: string, design: string, html: string, width: number, dark: boolean) => {
    this.presented.push({ design, html, width, dark });
    return `${root}/jarwo-export/${design}-presentasi/${dark ? "presentasi-gelap" : "presentasi-terang"}.png`;
  };
  /** The reference library, in memory. */
  library: (LibraryItem & { image: string })[] = [];
  designRefs = async () => this.library.map(({ image: _image, ...rest }) => structuredClone(rest));
  designRefImage = async (id: string) => {
    const hit = this.library.find((x) => x.id === id);
    if (!hit) throw new Error(`no reference ${id}`);
    return hit.image;
  };
  /** Outside pictures in the browser fixture: through the vite dev proxy (vite.config.ts), the
   *  same hosts design_assets.rs uses; a test may replace these to stay offline. */
  assetObject = async (path: string) => toDataUrl(await fetch(`/asset-proxy/raw/microsoft/fluentui-emoji/${OBJECTS_COMMIT}/assets/${path.split("/").map(encodeURIComponent).join("/")}`));
  assetPhotos = async (query: string): Promise<AssetPhoto[]> => {
    const r = await fetch(`/asset-proxy/openverse/v1/images/?q=${encodeURIComponent(query)}&license_type=commercial%2Cmodification&category=photograph&page_size=8&mature=false`);
    if (!r.ok) throw new Error(`photo search failed: ${r.status}`);
    const d = (await r.json()) as { results?: { id: string; title?: string; creator?: string; license?: string; license_version?: string; foreign_landing_url?: string; tags?: { name: string }[] }[] };
    return (d.results ?? []).map((x) => ({ id: x.id, title: x.title, creator: x.creator, license: x.license, license_version: x.license_version, landing: x.foreign_landing_url, tags: (x.tags ?? []).map((t) => t.name).slice(0, 20) }));
  };
  assetPhoto = async (id: string) => toDataUrl(await fetch(`/asset-proxy/openverse/v1/images/${id}/thumb/?full_size=true`));
  designRefSave = async (item: { name: string; tags: Tags; suggested?: Tags; note?: string; image: string }) => {
    const saved = { ...structuredClone(item), id: `ref${this.library.length + 1}`, source: "owner" as const };
    this.library.push(saved);
    const { image: _image, ...rest } = saved;
    return rest;
  };
  designRefUpdate = async (id: string, patch: { name?: string; tags?: Tags; suggested?: Tags; note?: string }) => {
    const hit = this.library.find((x) => x.id === id);
    if (hit) Object.assign(hit, structuredClone(patch));
    return this.designRefs();
  };
  designRefRemove = async (id: string) => {
    this.library = this.library.filter((x) => x.id !== id);
    return this.designRefs();
  };
  opened: string[] = [];
  designRefOpen = async (url: string) => void this.opened.push(url);
  /** Set by a test: what Jev answers, or null for no key. */
  jev: { choice: string; confidence: number } | null = null;
  jevAsked: { question: string; choices: Record<string, string>; context: string }[] = [];
  jevStatus = async (): Promise<JevStatus> => ({ has_key: !!this.jev, cap_tokens: 20000, used_today: 0, status: this.jev ? "connected" : "untested" });
  jevDecide = async (question: string, choices: Record<string, string>, context: string) => {
    this.jevAsked.push({ question, choices, context });
    return this.jev;
  };
  designExportPick = async () => "D:\\Ekspor";
  designExportReveal = async () => undefined;
  designExportOpen = async (dir: string, file: string) => {
    this.opened.push(`${dir}/${file}`);
  };
  private files = new Map(Object.entries(SAMPLE_FILES));
  dirCreate = async () => undefined;
  fileRead = async (_root: string, path: string): Promise<OpenedFile> => {
    const text = this.files.get(path);
    if (text === undefined) throw "file tidak ada";
    return { text, fingerprint: String(text.length), eol: "lf", bom: false, readonly: false };
  };
  fileStat = async (_root: string, path: string) => String(this.files.get(path)?.length ?? "");
  fileWrite = async (_root: string, path: string, text: string) => {
    this.files.set(path, text);
    return String(text.length);
  };
  fileHead = async (_root: string, path: string) => SAMPLE_HEAD[path] ?? "";
  fileList = async () => [...this.files.keys()];
  fileSearch = async (_root: string, query: string) => [...this.files].flatMap(([path, text]) => text.split("\n").map((t, i) => ({ path, line: i + 1, text: t.trim() })).filter((h) => h.text.toLowerCase().includes(query.toLowerCase())));
  shot = async (path: string) => {
    const blob = await (await fetch(`/terminal-sample/${path.replace("sample:", "")}.png`)).blob();
    const url = await new Promise<string>((done) => {
      const reader = new FileReader();
      reader.onload = () => done(String(reader.result));
      reader.readAsDataURL(blob);
    });
    return url.slice(url.indexOf(",") + 1);
  };
  private mcp: McpStatus = {
    relay: true,
    relay_path: "C:\\Users\\owner\\AppData\\Local\\JarwoTerminal\\jarwo-terminal-hook.exe",
    targets: [
      { agent: "claude", name: "Claude Code", found: true, installed: true, config: "~/.claude.json", add: "claude mcp add --scope user jarwo-terminal -- C:\\Users\\owner\\AppData\\Local\\JarwoTerminal\\jarwo-terminal-hook.exe mcp-design", remove: "claude mcp remove --scope user jarwo-terminal" },
      { agent: "codex", name: "Codex", found: true, installed: false, config: "~/.codex/config.toml", add: "codex mcp add jarwo-terminal -- C:\\Users\\owner\\AppData\\Local\\JarwoTerminal\\jarwo-terminal-hook.exe mcp-design", remove: "codex mcp remove jarwo-terminal" },
    ],
  };
  mcpStatus = async () => this.mcp;
  mcpInstall = async (agent: string, on: boolean) => {
    this.mcp = { ...this.mcp, targets: this.mcp.targets.map((t) => (t.agent === agent ? { ...t, installed: on } : t)) };
    return this.mcp;
  };
  hooks: HooksStatus = {
    relay: "C:\\Users\\owner\\AppData\\Local\\JarwoTerminal\\jarwo-terminal-hook.exe",
    relay_ready: true,
    agents: [
      { id: "claude", name: "Claude Code", file: "~/.claude/settings.json", installed: true, error: null },
      { id: "codex", name: "Codex", file: "~/.codex/hooks.json", installed: false, error: null },
    ],
  };
  hooksStatus = async () => this.hooks;
  hooksPreview = async (agent: string, install: boolean): Promise<HooksPlan> => ({
    agent,
    install,
    backup: "",
    fingerprint: "none",
    preview: { path: "~/.codex/hooks.json", added: 3, removed: 0, diff: '+{\n+  "hooks": { … }\n+}' },
  });
  hooksApply = async (agent: string, install: boolean) => {
    this.hooks = { ...this.hooks, agents: this.hooks.agents.map((a) => (a.id === agent ? { ...a, installed: install } : a)) };
    return "";
  };
  onHook(f: (r: HookRequest) => void): void {
    // The sample "Rapikan coding_batch" session is asking.
    const asking = this.data.sessions.find((s) => s.state === "ask");
    if (asking) window.setTimeout(() => f({ request_id: "r1", jarwo_terminal: asking.id, tool_name: "Bash", tool_input: { command: "cargo test -p band-tool" } }), 300);
  }
  onOutput(_f: (o: Output) => void): void {}
  onSession(f: (s: Session) => void): void {
    this.sessionListeners.push(f);
  }
  onForgot(): void {}

  private emit(s: Session): void {
    for (const f of this.sessionListeners) f(s);
  }

  private async make(agentId: string, cwd: string, handoffFile: string | null, chain: string[]): Promise<Session> {
    const agent = this.data.agents.find((a) => a.id === agentId) as AgentProfile;
    const now = Date.now();
    const ws = this.data.workspaces.find((w: Workspace) => cwd.startsWith(w.path));
    const s: Session = {
      id: `n${this.counter++}`, title: `${agent.name} baru`, agent: agent.id, workspace: ws?.name ?? cwd, cwd, branch: ws?.branch ?? "",
      state: "idle", detail: agent.nvm ? `${agent.runtime} (nvm)` : "baru dibuka", started_ms: now, last_ms: now,
      chain: [...chain, agent.id], turns: 0, alive: true, screen: pendingScreen(agent, handoffFile),
    };
    this.data.sessions.unshift(s);
    this.emit(s);
    return s;
  }
}
