// Stands in for Buddy when the page runs in a plain browser (previews and
// the Chromium UI checks): the sample sessions from dev/fixtures/sample.ts, kept in
// memory. Nothing runs.
import { NAMED_STYLES, OBJECTS_COMMIT, type DrawAnswer, type DrawRequest, type ExportFile, type AssetPhoto, type DesignInfo, type DrawDoc, type LibraryItem, type Tags } from "@domains/design";
import type { Backend, WindowAction } from "@app/backend";
import type { HandoffStart, Output, Snapshot } from "@domains/session";
import type { JevStatus, TokenToolId, TokenToolsStatus } from "@domains/agent";
import type { OpenedFile } from "@domains/workspace";
import type { DiagramAnswer, DiagramRequest } from "@domains/diagram";
import type { RemoteStatus } from "@domains/remote";
import type { AgentProfile, DesignStyles, ModelList, Diagram, GitState, McpStatus, HandoffChoice, HandoffPreview, HookRequest, HooksPlan, OrchestrationQa, QaMark, QaStep, HooksStatus, ReviewStage, Session, Tailnet, Transcript, TreeNode, Usage, Workspace } from "@shared/api/types";
import { SampleKanban } from "./fixtures/kanban";
import { SampleAbilities } from "./fixtures/abilities";
import { SampleKnowledge } from "./fixtures/knowledge";
import type { NewPlugin, PluginAnswer } from "@domains/plugin";
import { SamplePlugins } from "./fixtures/plugins";
import { SampleGit } from "./fixtures/git";
import { SAMPLE_VIDEO_CHAT, SAMPLE_VIDEO_SESSION, SampleProductions } from "./fixtures/production";
import { SampleFeatureTests } from "./fixtures/feature-tests";
import { SampleEdits } from "./fixtures/edits";
import { SampleQa } from "./fixtures/qa";
import { SampleWorktrees } from "./fixtures/worktrees";
import { SampleSpec } from "./fixtures/spec";
import { SAMPLE_FILES, SAMPLE_HEAD } from "./fixtures/files";
import { sampleLayout } from "./fixtures/layout";
import { SAMPLE_DIAGRAM, SAMPLE_DRAW, SAMPLE_GRAPH } from "./fixtures/design";
import { sampleDiagramCalls } from "./fixtures/diagram-agent";
import { pendingScreen, SAMPLE_CHANGES, SAMPLE_CHAT, SAMPLE_SPEC_DOCS, SAMPLE_TAILNET, SAMPLE_TREE, sampleState } from "./fixtures/sample";
import { diagramPng } from "@domains/diagram/components/diagram-canvas";
import { docPicture } from "@domains/spec/components/doc-picture";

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

const SAMPLE_BOX = `${"─".repeat(60)}\r\n❯\r\n${"─".repeat(60)}`;
const SAMPLE_USAGE = ["▔".repeat(60), "  Settings  Status   Config   Usage   Stats", "", "  Current session", "  ██████                                             12% used", "  Resets 11:30am (Asia/Jakarta)", "", "  Current week (all models)", "  ███████████▌                                       23% used", "  Resets Dec 28, 3am (Asia/Jakarta)", "", "  What's contributing to your usage?", "  Approximate · sessions on this computer only", "", "  Last 24h · shares overlap", "  82%  Start fresh when you switch tasks · run /clear", "  21%  Turn off MCP servers you don't use · 16k tokens per request", "", "  Skills                  % of usage", "  /dataviz                        2%", "", "  Session", "  Estimated cost:         $0.0000", "  Total duration (wall):  9s", "                                                           ↓"].join("\r\n");

export class SampleBackend implements Backend {
  readonly sample = true;
  private data = sampleState();
  private spec = new SampleSpec(this.data.workspaces[0]?.path ?? "");
  private kanban = new SampleKanban({
    tasks: (name) => this.spec.taskState(name),
    ready: (cards) => this.spec.ready(cards),
    open: (root, name) => this.flowOpen(root, name),
    changed: (e) => this.spec.flowChanged(e),
  });
  private trees = new SampleWorktrees(this.data.workspaces[0]?.path ?? "");
  worktreePlan = (root: string) => this.trees.plan(root);
  worktreeList = (root: string) => this.trees.worktrees(root);
  worktreeCreate = (root: string, branch: string, base: string) => this.trees.create(root, branch, base);
  worktreeSetupSave = (...a: Parameters<SampleWorktrees["setupSave"]>) => this.trees.setupSave(...a);
  worktreeChanges = (path: string) => this.trees.changes(path);
  worktreeDiff = (path: string, file: string) => this.trees.diff(path, file);
  worktreeMerge = (path: string) => this.trees.merge(path);
  worktreePr = (path: string) => this.trees.pullRequest(path);
  worktreeRemove = (path: string) => this.trees.remove(path);
  private qa = new SampleQa();
  qaStatus = (root: string) => this.qa.status(root);
  qaPlaygroundStart = (root: string) => this.qa.playgroundStart(root);
  qaPlaygroundStop = (root: string) => this.qa.playgroundStop(root);
  qaPlaygroundAsk = (root: string, text: string) => this.qa.playgroundAsk(root, text);
  qaPlaygroundExplore = (root: string, ids: string[], tries: number) => this.qa.explore(root, ids, tries);
  qaSizeSave = (root: string, size: Partial<OrchestrationQa>) => this.qa.sizeSave(root, size);
  qaPlaygroundPick = () => this.qa.pick();
  qaRecordStart = () => this.qa.recordStart();
  qaRecordSteps = () => this.qa.recordSteps();
  qaRecordStop = () => this.qa.recordStop();
  qaExampleSave = (root: string, name: string, steps: QaStep[], marks: QaMark[]) => this.qa.exampleSave(root, name, steps, marks);
  qaExampleDelete = (root: string, id: string) => this.qa.exampleDelete(root, id);
  qaVmStop = (name: string) => this.qa.vmStop(name);
  qaRecordingOpen = async () => {};
  qaRecordingDelete = (root: string, file: string) => this.qa.recordingDelete(root, file);
  private videos = new SampleProductions();
  production = this.videos.production;
  productionApprove = this.videos.productionApprove;
  productionCancel = this.videos.productionCancel;
  productionFile = this.videos.productionFile;
  productionSave = this.videos.productionSave;
  hyperframes = this.videos.hyperframes;
  hyperframesInstall = this.videos.hyperframesInstall;
  hyperframesRemove = this.videos.hyperframesRemove;
  hyperframesLatest = this.videos.hyperframesLatest;
  hyperframesAbilities = this.videos.hyperframesAbilities;
  hyperframesAbilitySet = this.videos.hyperframesAbilitySet;
  private tests = new SampleFeatureTests();
  featureTests = (root: string) => this.tests.featureTests(root);
  featureTestFile = (root: string, id: string, file: string, offset: number) => this.tests.featureTestFile(root, id, file, offset);
  featureTestStop = (root: string, id: string) => this.tests.featureTestStop(root, id);
  featureTestAgain = (root: string, id: string, command: string) => this.tests.featureTestAgain(root, id, command);
  featureTestPause = (root: string, id: string, held: boolean) => this.tests.featureTestPause(root, id, held);
  featureTestOpen = async () => {};
  private gitRepo = new SampleGit();
  gitStatus = (path: string) => this.gitRepo.status(path);
  gitDiff = (path: string, file: string, full?: boolean) => this.gitRepo.diff(path, file, full);
  gitCommit = (path: string, files: string[], message: string, branch?: string) => this.gitRepo.commit(path, files, message, branch);
  gitPush = () => this.gitRepo.push();
  gitPull = async () => "a41c9e2 Simpan backup dlmodule dengan checksum md5";
  gitBranches = () => this.gitRepo.branches();
  gitSwitch = async () => {};
  gitLog = (path: string, all: boolean, skip: number) => this.gitRepo.history(path, all, skip);
  gitShow = (path: string, hash: string) => this.gitRepo.show(path, hash);
  gitCommitDiff = (path: string, _hash: string, file: string, full?: boolean) => this.gitRepo.diff(path, file, full);
  gitCherryPick = async () => "b7e1f02 Potong ACK izin setelah 800 ms";
  gitRevert = async () => "c0ffee1 Revert \"Tes backup\"";
  gitBranchFrom = async () => {};
  gitPrInfo = (path: string, base: string) => this.gitRepo.prInfo(path, base);
  gitPrCreate = (path: string, base: string, title: string) => this.gitRepo.prCreate(path, base, title);
  gitPrOpen = async () => {};
  gitBlame = (path: string, file: string) => this.gitRepo.blame(path, file);
  gitFileLog = () => this.gitRepo.fileLog();
  constructor() {
    // Issues written by the pretend generator may start the orchestrator by themselves.
    this.spec.issuesWritten = (root, name) => this.kanban.issuesWritten(root, name);
  }
  specList = (root: string) => this.spec.list(root);
  specOpen = (root: string, name: string) => this.spec.open(root, name);
  specCreate = (root: string, name: string, description: string, session: string, platform = "") => this.spec.create(root, name, description, session, platform);
  // The sample keeps no stages of its own: an existing project is a plain blueprint here.
  specCreateExisting = (root: string, name: string, session: string) => this.spec.create(root, name, "Proyek yang sudah ada.", session, "");
  specDelete = (root: string, name: string) => this.spec.remove(root, name);
  specDoc = (root: string, name: string, file: string) => this.spec.doc(root, name, file);
  specAnswer = (id: number, answer: string) => this.spec.answer(id, answer);
  onSpec = (...a: Parameters<SampleSpec["on"]>) => this.spec.on(...a);
  // The sample draws no card pictures: it has no files.
  onSpecPreview = () => undefined;
  previewSave = async (_root: string, stem: string) => `C:/sample/.jarwo/previews/${stem}.png`;
  private flowAssets = async (_root: string, name: string, opened: Awaited<ReturnType<SampleSpec["flowOpen"]>>) => ({
    ...opened, designs: (await this.designs()).map((doc) => doc.name),
    diagrams: [...this.diagramStore.keys()].filter((key) => key.startsWith(`spec ${name} - `)),
    flows: userFlows(await this.spec.doc(_root, name, "USER_FLOW.md").catch(() => "")),
  });
  flowOpen = async (root: string, name: string) => this.flowAssets(root, name, await this.spec.flowOpen(root, name));
  flowReviewStart = async (...a: Parameters<SampleSpec["flowReviewStart"]>) => this.flowAssets(a[0], a[1], await this.spec.flowReviewStart(...a));
  flowReviewDecide = async (...a: Parameters<SampleSpec["flowReviewDecide"]>) => this.flowAssets(a[0], a[1], await this.spec.flowReviewDecide(...a));
  flowReviewSkip = async (root: string, name: string) => this.flowAssets(root, name, await this.spec.flowReviewSkip(root, name));
  flowLinkDesign = async (root: string, name: string, target: string) => this.flowAssets(root, name, await this.spec.flowLinkDesign(root, name, target));
  flowDesignUi = async (root: string, name: string, _session: string, target: string, platform = "") => {
    const opened = await this.flowLinkDesign(root, name, target);
    return { ...opened, platform };
  };
  flowRevise = async (root: string, name: string, stage: ReviewStage, session: string, notes: string) => this.flowAssets(root, name, await this.spec.flowRevise(root, name, stage, session, notes));
  flowIssuesStart = (...a: Parameters<SampleSpec["flowIssuesStart"]>) => this.spec.flowIssuesStart(...a);
  flowCardAdd = (...a: Parameters<SampleSpec["flowCardAdd"]>) => this.spec.flowCardAdd(...a);
  flowIssuesRequest = (root: string, name: string, agent: string) => this.spec.flowIssuesStart(root, name, agent);
  flowStagesSet = async (root: string, name: string) => this.flowAssets(root, name, await this.spec.flowOpen(root, name));
  flowCardMove = (...a: Parameters<SampleKanban["flowCardMove"]>) => this.kanban.flowCardMove(...a);
  flowCardGroup = (...a: Parameters<SampleKanban["flowCardGroup"]>) => this.kanban.flowCardGroup(...a);
  flowPlanAccept = (root: string, name: string) => this.kanban.flowPlanAccept(root, name);
  flowPlanAgain = (root: string, name: string) => this.kanban.flowPlanAgain(root, name);
  flowStuck = () => this.kanban.flowStuck();
  flowCardUse = (...a: Parameters<SampleKanban["flowCardUse"]>) => this.kanban.flowCardUse(...a);
  flowVersionDiff = () => this.kanban.flowVersionDiff();
  flowLeft = (...a: Parameters<SampleKanban["flowLeft"]>) => this.kanban.flowLeft(...a);
  flowCardRevise = (...a: Parameters<SampleKanban["flowCardRevise"]>) => this.kanban.flowCardRevise(...a);
  flowOrchestrate = (...a: Parameters<SampleKanban["flowOrchestrate"]>) => this.kanban.flowOrchestrate(...a);
  flowStopAll = (...a: Parameters<SampleKanban["flowStopAll"]>) => this.kanban.flowStopAll(...a);
  testGateOpen = (root: string) => this.kanban.testGateOpen(root);
  testGateSave = (root: string, on: boolean, command: string) => this.kanban.testGateSave(root, on, command);
  testGateTry = (root: string) => this.kanban.testGateTry(root);
  orchestrationOpen = (root: string) => this.kanban.orchestrationOpen(root);
  orchestrationSave = (...a: Parameters<SampleKanban["orchestrationSave"]>) => this.kanban.orchestrationSave(...a);
  memoryList = (root: string, query: string) => this.kanban.memoryList(root, query);
  memoryForget = (...a: Parameters<SampleKanban["memoryForget"]>) => this.kanban.memoryForget(...a);
  onAttention = (...a: Parameters<SampleKanban["onAttention"]>) => this.kanban.onAttention(...a);
  private knowledge = new SampleKnowledge();
  knowledgeOpen = (root: string) => this.knowledge.open(root);
  knowledgeLink = (...a: Parameters<SampleKnowledge["link"]>) => this.knowledge.link(...a);
  knowledgeRepoSave = (...a: Parameters<SampleKnowledge["repoSave"]>) => this.knowledge.repoSave(...a);
  knowledgeUnlink = (...a: Parameters<SampleKnowledge["unlink"]>) => this.knowledge.unlink(...a);
  knowledgeEnabled = (...a: Parameters<SampleKnowledge["setEnabled"]>) => this.knowledge.setEnabled(...a);
  knowledgeNote = (...a: Parameters<SampleKnowledge["noteAction"]>) => this.knowledge.noteAction(...a);
  knowledgeWrite = (...a: Parameters<SampleKnowledge["write"]>) => this.knowledge.write(...a);
  knowledgeReindex = (...a: Parameters<SampleKnowledge["reindex"]>) => this.knowledge.reindex(...a);
  knowledgeSearch = (...a: Parameters<SampleKnowledge["search"]>) => this.knowledge.search(...a);
  flowSettingsSave = (...a: Parameters<SampleSpec["flowSettingsSave"]>) => this.spec.flowSettingsSave(...a);
  onFlow = (changed: SampleSpec["flowChanged"]) => { this.spec.flowChanged = changed; };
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
  private outputs: ((o: Output) => void)[] = [];
  private show = (id: string, data: string) => this.outputs.forEach((f) => f({ id, seq: Date.now(), data: `\x1b[2J\x1b[H${data}` }));
  /** Esc closes the panel "/usage" opened. */
  write = async (id: string, data: string) => {
    if (data === "\x1b") this.show(id, SAMPLE_BOX);
  };
  /** A diagram request typed in: the stand-in agent answers it with diagram tools. */
  submit = async (_id: string, text: string) => {
    if (text === "/usage") this.show(_id, SAMPLE_USAGE);
    const calls = sampleDiagramCalls(text);
    if (!calls || !this.diagramRequest) return;
    const ask = this.diagramRequest;
    const root = this.data.sessions.find((x) => x.id === _id)?.cwd ?? "";
    void (async () => {
      for (const [i, c] of calls.entries()) {
        await new Promise((ok) => setTimeout(ok, 700));
        ask({ id: Date.now() + i, root, session: _id, tool: c.tool, args: c.args });
      }
    })();
  };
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
  /** The folder dialog in the preview: a folder of three repos, so the parent-folder dialog shows. */
  pickFolder = async () => ({
    scan: {
      path: "D:\\Dev\\shop", name: "shop",
      repos: [
        { name: "admin", path: "D:\\Dev\\shop\\admin", branch: "main", changes: 0, kind: "Next.js", idle_days: 2 },
        { name: "server", path: "D:\\Dev\\shop\\server", branch: "feat/stock", changes: 4, kind: "Go", idle_days: 0 },
        { name: "old-site", path: "D:\\Dev\\shop\\old-site", branch: "main", changes: 0, kind: "", idle_days: 420 },
      ],
    },
  });
  workspaceAdd = async (path: string, mode: "parent" | "each" | "single", repos: string[]) => {
    const name = path.split(/[\\/]/).pop() ?? path;
    const sep = (r: string) => `${path}\\${r}`;
    if (mode === "parent") this.data.workspaces.push({ name, path, branch: "", repos: repos.map((r) => ({ name: r, path: sep(r), branch: "main" })) });
    else if (mode === "each") this.data.workspaces.push(...repos.map((r) => ({ name: r, path: sep(r), branch: "main" })));
    else this.data.workspaces.push({ name, path, branch: "main" });
    return this.data.workspaces.map((w) => ({ ...w }));
  };
  removeWorkspace = async (path: string) => {
    this.data.workspaces = this.data.workspaces.filter((w) => w.path !== path);
    return this.data.workspaces;
  };
  tree = async (path: string): Promise<TreeNode[]> => (SAMPLE_TREE[path] ?? []).map(([name, dir]) => ({ name, dir, path: `${path}\\${name}` }));
  git = async (path: string): Promise<GitState> => ({ branch: "feat/dlmodule", root: path, changes: SAMPLE_CHANGES });
  usage = async (): Promise<Usage[]> => this.data.usage;
  private remote: RemoteStatus = {
    enabled: true, running: true, port: 47822, pairing_until_ms: null,
    devices: [{ id: "d1", name: "Pixel 8", paired_ms: Date.now() - 86_400_000, last_ms: Date.now() - 600_000, login: "owner@github" }],
    tailscale: { installed: true, https_url: "https://pc-owner.tail1234.ts.net:8443", serving: true, error: "" },
  };
  remoteStatus = async () => this.remote;
  remoteEnable = async (enabled: boolean) => ({ ...(this.remote = { ...this.remote, enabled, running: enabled }) });
  remotePair = async () => {
    this.remote.pairing_until_ms = Date.now() + 600_000;
    return { code: "48213097", until_ms: this.remote.pairing_until_ms };
  };
  remoteRemove = async (id: string) => ({ ...(this.remote = { ...this.remote, devices: this.remote.devices.filter((d) => d.id !== id) }) });
  remoteServe = async (on: boolean) => ({ ...(this.remote = { ...this.remote, tailscale: { ...this.remote.tailscale, serving: on } }) });
  toolOutput = async (): Promise<never> => { throw new Error("Tidak ada hasil tool lokal di mode contoh."); };
  transcript = async (id: string, after: string): Promise<Transcript> => {
    const s = this.data.sessions.find((x) => x.id === id);
    const known = s?.agent !== "pwsh";
    if (id === SAMPLE_VIDEO_SESSION) return after === "video" ? { source: "jsonl", version: "video", unchanged: true } : { source: "jsonl", version: "video", items: SAMPLE_VIDEO_CHAT };
    if (after === "1") return { source: "jsonl", version: "1", unchanged: true };
    return known ? { source: "jsonl", version: "1", items: id === "s1" ? SAMPLE_CHAT : this.edits.chat(SAMPLE_CHAT) } : { source: "screen", version: "", items: [] };
  };
  private edits = new SampleEdits();
  agentEdits = (id: string) => (id === SAMPLE_VIDEO_SESSION || id === "s1" ? Promise.resolve({ files: [], locked: false }) : this.edits.list());
  agentEditDiff = (_id: string, path: string) => this.edits.diff(path);
  agentEditDecide = (_id: string, ...a: Parameters<SampleEdits["decide"]>) => this.edits.decide(...a);
  tailnet = async (): Promise<Tailnet> => SAMPLE_TAILNET;
  sshOpen = async (target: string) => {
    const s = await this.make("pwsh", "C:\\Users\\owner", null, []);
    s.agent = `ssh:${target}`;
    s.title = `SSH · ${target.split("@").pop()!.split(".")[0]}`;
    return s;
  };
  agentModels = async (agent: string): Promise<ModelList> => {
    const e = (...efforts: string[]) => efforts;
    const lists: Record<string, ModelList["models"]> = {
      claude: [["fable", "Fable"], ["opus", "Opus"], ["sonnet", "Sonnet"], ["haiku", "Haiku"], ["claude-opus-5-5", "claude-opus-5-5"], ["claude-sonnet-5-5", "claude-sonnet-5-5"]].map(([id, name]) => ({ id, name, efforts: e("low", "medium", "high", "xhigh", "max") })),
      codex: [["gpt-6.2-sol", "GPT-6.2 Sol"], ["gpt-6.1-sol", "GPT-6.1 Sol"], ["gpt-5.6-sol", "GPT-5.6 Sol"], ["gpt-5.6-luna", "GPT-5.6 Luna"]].map(([id, name]) => ({ id, name, efforts: e("low", "medium", "high", "xhigh") })),
      // Hundreds, as OpenCode lists them: the picker draws a page at a time.
      opencode: ["deepseek/deepseek-flash-4.1", "deepseek/deepseek-pro-4.1", "github-copilot/gpt-5.6-sol", "openrouter/qwen-coder-4",
        ...Array.from({ length: 300 }, (_, i) => `openrouter/${["meta", "mistral", "qwen", "google", "x-ai"][i % 5]}/model-${i + 1}`)].map((id) => ({ id, name: id, efforts: [] })),
    };
    const models = lists[agent];
    return models ? { agent, models, source: `${agent} (contoh)`, error: "" } : { agent, models: [], source: "", error: "CLI ini tidak memberi daftar model" };
  };
  localModels = async () => [{ name: "Ollama", url: "127.0.0.1:11434", up: true }, { name: "LM Studio", url: "127.0.0.1:1234", up: false }];
  hookAnswer = async () => true;
  sessionFile = async (_id: string, path: string) => ({ text: `# ${path}\n` });
  private diagramStore = new Map<string, Diagram>([["alur backup", SAMPLE_DIAGRAM]]);
  designAttach = async () => `.jarwo/attachments/${Date.now()}-0.png`;
  diagrams = async () => [...this.diagramStore.keys()].map((name) => ({ name, modified_ms: Date.now() }));
  diagramLoad = async (_root: string, name: string) => structuredClone(this.diagramStore.get(name) ?? { nodes: [], edges: [] });
  diagramSave = async (_root: string, name: string, diagram: Diagram) => void this.diagramStore.set(name, structuredClone(diagram));
  diagramRemove = async (_root: string, name: string) => void this.diagramStore.delete(name);
  diagramExport = async (_root: string, name: string) => ({ mermaid: `.jarwo/diagrams/${name}.md`, png: `.jarwo/diagrams/${name}.png` });
  diagramRequest: ((r: DiagramRequest) => void) | null = null;
  diagramAnswers = new Map<number, DiagramAnswer>();
  onDiagramRequest(f: (r: DiagramRequest) => void): void {
    this.diagramRequest = f;
  }
  diagramReply = async (id: number, answer: DiagramAnswer) => void this.diagramAnswers.set(id, answer);
  importGraph = async () => SAMPLE_GRAPH;
  private drawStore = new Map<string, DrawDoc>([["aplikasi", SAMPLE_DRAW], ["kedai", sampleLayout()]]);
  designs = async () => [...this.drawStore.keys()].map((name) => ({ name, modified_ms: Date.now() }));
  designDocLoad = async (_root: string, name: string) => structuredClone(this.drawStore.get(name) ?? { version: 1 as const, screens: [] });
  designDocSave = async (_root: string, name: string, doc: DrawDoc) => void this.drawStore.set(name, structuredClone(doc));
  /** Put away designs, as design_archive keeps them. */
  drawArchive: { id: string; name: string; archived_ms: number; doc: DrawDoc }[] = [];
  drawTimes = new Map<string, number>();
  designDocRemove = async (_root: string, name: string) => {
    const doc = this.drawStore.get(name);
    if (!doc) throw new Error(`desain "${name}" tidak ditemukan`);
    const archived_ms = Date.now();
    const id = `${name}~${archived_ms}`;
    this.drawArchive.unshift({ id, name, archived_ms, doc });
    this.drawStore.delete(name);
    return id;
  };
  designOverview = async (root: string): Promise<DesignInfo[]> => {
    const blueprints = await this.spec.list(root);
    return [...this.drawStore.entries()].map(([name, doc]) => {
      const tokens = Object.entries(doc.tokens ?? {});
      const accent = (tokens.find(([k]) => ["accent", "primary", "brand", "aksen"].includes(k)) ?? tokens[0])?.[1]?.light ?? null;
      return {
        name,
        modified_ms: this.drawTimes.get(name) ?? Date.now(),
        screens: doc.screens.length,
        phone: doc.screens.filter((s) => s.w < 600).length,
        pages: Math.max(1, doc.pages?.length ?? 1),
        accent,
        used_by: blueprints.filter((b) => (this.spec.linkedDesigns.get(b.name) ?? b.name).toLowerCase() === name.toLowerCase()).map((b) => b.name),
      };
    });
  };
  designArchived = async () => this.drawArchive.map(({ id, name, archived_ms }) => ({ id, name, archived_ms }));
  designRestore = async (_root: string, id: string) => {
    const hit = this.drawArchive.find((a) => a.id === id);
    if (!hit) throw new Error("arsip tidak ditemukan");
    if (this.drawStore.has(hit.name)) throw new Error(`Sudah ada desain bernama "${hit.name}". Ganti nama yang itu dulu.`);
    this.drawStore.set(hit.name, hit.doc);
    this.drawArchive = this.drawArchive.filter((a) => a !== hit);
    return hit.name;
  };
  designRename = async (_root: string, from: string, to: string) => {
    const doc = this.drawStore.get(from);
    if (!doc) throw new Error(`desain "${from}" tidak ditemukan`);
    if (from === to) return;
    if (this.drawStore.has(to)) throw new Error(`Sudah ada desain bernama "${to}".`);
    this.drawStore.delete(from);
    this.drawStore.set(to, doc);
    for (const [blueprint, design] of this.spec.linkedDesigns) if (design === from) this.spec.linkedDesigns.set(blueprint, to);
  };
  designDuplicate = async (_root: string, name: string) => {
    const doc = this.drawStore.get(name);
    if (!doc) throw new Error(`desain "${name}" tidak ditemukan`);
    let n = 1;
    const copy = () => (n === 1 ? `${name} salinan` : `${name} salinan ${n}`);
    while (this.drawStore.has(copy())) n++;
    this.drawStore.set(copy(), structuredClone(doc));
    return copy();
  };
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
   *  same hosts domains/design/assets.rs uses; a test may replace these to stay offline. */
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
  /** Setelan › Model & kunci's Jev card: a key set there (never shown again). */
  uiLanguage = { ui: "id", agent: "follow" };
  uiLanguageSet = async (ui: string, agent: string) => { this.uiLanguage = { ui, agent }; };
  // Gaya desain, as domains/settings/design_styles.rs keeps it: the built-in looks, changed, hidden and the owner's own.
  private styles: DesignStyles | null = null;
  private builtinStyles = () => NAMED_STYLES.map((s) => ({ id: s.name.toLowerCase().replace(/[^a-z0-9]/g, ""), name: s.name, also: s.also ?? [], base: s.base, look: s.look, fits: s.fits ?? [] }));
  designStyles = async (): Promise<DesignStyles> => structuredClone(this.styles ??= {
    decide: true, mix: 3,
    styles: [
      ...this.builtinStyles().map((s) => ({ ...s, kind: "builtin" as const, hidden: s.name === "Pixel Art" })),
      { id: "custom-1", name: "Kantor Hangat", also: ["office warm"], base: "warm-dark", look: "warm office tones, rounded cards, a calm serif for headings", fits: ["productivity"], kind: "custom", hidden: false },
    ],
  });
  designStylesSave = async (s: Parameters<Backend["designStylesSave"]>[0]): Promise<DesignStyles> => {
    const builtin = this.builtinStyles();
    const names = new Set<string>();
    let next = 1;
    const styles = s.styles.map((e) => {
      const key = e.name.trim().toLowerCase();
      if (!key) throw new Error("Nama gaya: 1–40 karakter, ada huruf atau angka.");
      if (names.has(key)) throw new Error(`Nama gaya ${e.name} dipakai dua kali.`);
      if (e.look.trim().length < 10) throw new Error(`${e.name}: tulis ciri tampilannya (paling sedikit 10 karakter).`);
      names.add(key);
      const b = builtin.find((x) => x.id === e.id);
      if (b) return { ...e, kind: JSON.stringify({ ...b }) === JSON.stringify({ id: e.id, name: e.name, also: e.also, base: e.base, look: e.look, fits: e.fits }) ? "builtin" as const : "edited" as const };
      let id = e.id;
      if (!id.startsWith("custom-")) {
        while (s.styles.some((o) => o.id === `custom-${next}`)) next++;
        id = `custom-${next++}`;
      }
      return { ...e, id, kind: "custom" as const };
    });
    this.styles = { decide: s.decide, mix: Math.min(3, Math.max(1, s.mix)), styles };
    return structuredClone(this.styles);
  };
  jevKey = "";
  jevCap = 20000;
  jevUse = true;
  jevUrl = "https://api.typesafe.ai/v1/systemone";
  jevState = "untested";
  jevStatus = async (): Promise<JevStatus> => ({ has_key: !!this.jev || !!this.jevKey, cap_tokens: this.jevCap, used_today: this.jevKey ? 1240 : 0, status: this.jev ? "connected" : this.jevState, base_url: this.jevUrl, use_in_design: this.jevUse });
  jevSaveKey = async (key: string) => {
    if (key.trim().length < 8 || /\s/.test(key.trim())) throw new Error("API key tidak valid");
    this.jevKey = key.trim();
    this.jevState = "untested";
    return this.jevStatus();
  };
  jevRemove = async () => {
    this.jevKey = "";
    this.jevState = "untested";
    return this.jevStatus();
  };
  jevTest = async () => {
    this.jevState = this.jevKey ? "connected" : "untested";
    return this.jevStatus();
  };
  jevSetUse = async (on: boolean) => {
    this.jevUse = on;
    return this.jevStatus();
  };
  jevSetUrl = async (url: string) => {
    if (!/^https:\/\/[^/\s]+/.test(url.trim())) throw new Error("Alamat harus https://…");
    this.jevUrl = url.trim().replace(/\/+$/, "");
    this.jevState = "untested";
    return this.jevStatus();
  };
  jevSetCap = async (cap: number) => {
    this.jevCap = Math.max(0, Math.min(10_000_000, Math.round(cap)));
    return this.jevStatus();
  };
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
  fileBytes = async () => ({ data: "", fingerprint: "0" });
  fileBytesWrite = async () => "0";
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
  pickFiles = async (dir: string) => ({ paths: [`${dir}\\design\\poc-mockups\\kanban-a.png`], refused: [] });
  attachKeep = async (name: string) => ({ paths: [`C:\\Users\\owner\\AppData\\Local\\Temp\\jarwo-attachments\\1700000000000-${name}`], refused: [] });
  chatImage = async (_id: string, path: string) => {
    // The picture cards' pictures, drawn the way the window draws them.
    if (path.includes("diagram-alur-backup")) return `data:image/png;base64,${await diagramPng(SAMPLE_DIAGRAM)}`;
    const doc = Object.keys(SAMPLE_SPEC_DOCS).find((file) => path.toLowerCase().includes(`-${file.replace(".md", "").toLowerCase()}-`));
    if (doc) return `data:image/png;base64,${await docPicture(SAMPLE_SPEC_DOCS[doc], "Backup dengan checksum", doc)}`;
    return `data:image/png;base64,${await this.shot("sample:good")}`;
  };
  chatImageSave = async (_id: string, _path: string, name: string) => `C:/Users/owner/Downloads/${name}.png`;
  // No phone in the sample.
  onOpenCard = () => undefined;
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
  private tokens: TokenToolsStatus = {
    rtk: { ready: true, agents: [{ id: "claude", name: "Claude Code", on: false }, { id: "codex", name: "Codex", on: false }] },
    ponytail: { ready: true, agents: [{ id: "claude", name: "Claude Code", on: false }, { id: "codex", name: "Codex", on: false }] },
    saved: 3400,
    level: "full",
    errors: [],
  };
  private plug = new SamplePlugins();
  plugins = () => this.plug.overview();
  pluginCatalog = () => this.plug.catalog();
  pluginCover = async (): Promise<string> => { throw new Error("tanpa gambar"); };
  pluginContent = () => this.plug.content();
  pluginInstall = (_origin: string, id: string) => this.plug.install(id);
  pluginAllow = () => this.plug.overview();
  pluginContributions = () => this.plug.contributions();
  pluginDetails = (id: string) => this.plug.details(id);
  pluginSettingSet = (id: string) => this.plug.details(id);
  pluginServerSet = (id: string) => this.plug.details(id);
  pluginCall = async (): Promise<PluginAnswer> => ({ ok: true, value: null });
  pluginMethods = async (): Promise<string[]> => [];
  pluginCommand = async (): Promise<PluginAnswer> => ({ ok: true, value: null });
  pluginRestart = async (): Promise<void> => undefined;
  pluginCompiled = async (): Promise<void> => undefined;
  pluginFocus = async (): Promise<void> => undefined;
  pluginSave = async (_workspace: string, _path: string, text: string) => text;
  pluginTemplate = async () => "";
  pluginOpenUrl = async (): Promise<void> => undefined;
  pluginSaveAs = async () => "";
  pluginCreate = (p: NewPlugin) => this.plug.create(p);
  onPlugin = (): void => undefined;
  pluginRemove = (id: string) => this.plug.remove(id);
  pluginEnable = (id: string, on: boolean) => this.plug.enable(id, on);
  pluginChoose = (what: "theme" | "icons", choice: string) => this.plug.choose(what, choice);
  pluginSourceAdd = (url: string) => this.plug.addSource(url);
  pluginFolderPick = async (): Promise<string | null> => "C:\\Plugin";
  pluginFolderAdd = () => this.plug.overview();
  pluginSourceRemove = (source: string) => this.plug.removeSource(source);
  windowTheme = async () => undefined;
  private safeSetting: import("@domains/agent/api").SafeMode = "off";
  safeMode = async () => this.safeSetting;
  safeSet = async (mode: import("@domains/agent/api").SafeMode) => (this.safeSetting = mode);
  safeScan = async (): Promise<never> => { throw Error("Desktop only"); };
  tokenTools = async () => this.tokens;
  tokenToolSet = async (tool: TokenToolId, on: boolean) => {
    const set = this.tokens[tool];
    return (this.tokens = { ...this.tokens, [tool]: { ...set, agents: set.agents.map((a) => ({ ...a, on })) } });
  };
  ponytailLevelSet = async (level: string) => (this.tokens = { ...this.tokens, level });
  private abilities = new SampleAbilities();
  skills = this.abilities.status;
  skillSet = this.abilities.set;
  skillCheck = this.abilities.check;
  skillInstall = this.abilities.install;
  skillSourceRemove = this.abilities.removeSource;
  mcpServers = this.abilities.servers;
  mcpServerSet = this.abilities.serverSet;
  mcpServerAdd = this.abilities.serverAdd;
  mcpServerRemove = this.abilities.serverRemove;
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
  onOutput(f: (o: Output) => void): void {
    this.outputs.push(f);
  }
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
    // In a worktree: its repo's workspace, on its own branch (as the backend reads it from git).
    const tree = this.trees.branchOf(cwd);
    const s: Session = {
      id: `n${this.counter++}`, title: `${agent.name} baru`, agent: agent.id, workspace: tree ? "my-app" : ws?.name ?? cwd, cwd, branch: tree ?? ws?.branch ?? "",
      state: "idle", detail: agent.nvm ? `${agent.runtime} (nvm)` : "baru dibuka", started_ms: now, last_ms: now,
      chain: [...chain, agent.id], turns: 0, alive: true, screen: pendingScreen(agent, handoffFile),
    };
    this.data.sessions.unshift(s);
    this.emit(s);
    return s;
  }
}

/** USER_FLOW.md's `## Alur n · Nama` sections and their table rows, as domains/pipeline reads them. */
function userFlows(text: string): { code: string; name: string; steps: number }[] {
  const out: { code: string; name: string; steps: number }[] = [];
  let counting = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("## ")) {
      const m = /^##\s+Alur\s*([^·:\-.]*)[·:\-.]?\s*(.*)$/.exec(line);
      counting = !!m;
      if (m) out.push({ code: `A${m[1].trim() || out.length + 1}`, name: (m[2] || m[1]).trim(), steps: -1 });
    } else if (counting && line.startsWith("|") && line.replace(/[|\-: ]/g, "")) {
      out[out.length - 1].steps++;
    }
  }
  return out.map((f) => ({ ...f, steps: Math.max(0, f.steps) }));
}
