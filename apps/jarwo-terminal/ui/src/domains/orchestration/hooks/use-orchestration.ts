// The Orkestrasi agen page's state and what can be done to it: the
// workspace's settings (saved as they change), the section on screen, the
// agents that can be picked and how each blueprint is doing. No DOM:
// components/orchestration-page draws what this holds.
import type { Store } from "@app/state/store";
import type { JevStatus } from "@domains/agent/api";
import type { FlowOpened, LevelAgent, MemoryCard, MemoryList, ModelLevel, ModelList, Orchestration, OrchestrationMode, OrchestrationModels, OrchestrationQa, QaStatus, ReviewStage } from "@shared/api/types";
import type { TestGate } from "@shared/api/metric-types";
import { goesWith } from "@domains/pipeline/model/packages";
import { errorMessage } from "@shared/helpers/error";
import { createState, latest } from "@shared/state";
import { CONFIG, configName, edit, isConfig, MAX_LEVEL_AGENTS, moved } from "../model/levels";
import { DEFAULT_MODELS, DEFAULT_ORCHESTRATION, DEFAULT_QA, preset, type AdvancedKey } from "../model/modes";

export type OrchSection = "eksekusi" | "model" | "qa" | "memori" | "pengetahuan" | "reviewer" | "generator";

/** A queue now: sessions running and cards waiting for a free one. */
export interface QueueCount {
  run: number;
  wait: number;
}
export interface Queues {
  work: QueueCount;
  review: QueueCount;
  qa: QueueCount;
}

/** The queues over every blueprint of the workspace. */
export function queueCounts(flows: (FlowOpened | null)[]): Queues {
  const q: Queues = { work: { run: 0, wait: 0 }, review: { run: 0, wait: 0 }, qa: { run: 0, wait: 0 } };
  for (const flow of flows) {
    if (!flow) continue;
    // Waiting to be worked: the cards whose dependencies are done, while the orchestrator runs.
    if (flow.pipeline.orch.running) q.work.wait += flow.ready.length;
    for (const c of flow.pipeline.cards) {
      // Reviewed or tested with a later card of its package: that one is in the queue.
      if (goesWith(c, flow.pipeline.cards)) continue;
      if (c.status === "dikerjakan") q.work.run++;
      else if (c.status === "review" && c.reviewer) q.review.run++;
      else if (c.status === "review" && c.ai_waiting) q.review.wait++;
      else if (c.status === "qa") q.qa[c.tester ? "run" : "wait"]++;
    }
  }
  return q;
}

/** A blueprint that follows these settings, and how its Kanban is doing. */
export interface BlueprintUse {
  name: string;
  text: string;
  /** ok · warn · off · info, as the pill atom colours them. */
  tone: "ok" | "warn" | "off" | "info";
}

export interface OrchestrationState {
  workspace: string;
  settings: Orchestration | null;
  section: OrchSection;
  /** The agents with the jarwo-terminal MCP: [id, name]. */
  agents: [string, string][];
  /** Whether the MCP check came back. */
  agentsKnown: boolean;
  blueprints: BlueprintUse[];
  queues: Queues;
  /** Docker, the VMs and the recordings, for the QA section. */
  qa: QaStatus | null;
  saving: boolean;
  saved: boolean;
  error: string;
  /** The project's tests, run by Jarwo before a card goes on. */
  gate: TestGate | null;
  /** The advanced rows unfolded. */
  open: AdvancedKey[];
  /** The model config open in Model per tugas. */
  config: string;
  /** The models each CLI offers, as it last said (or still asking). */
  modelLists: Record<string, ModelList | "loading">;
  /** Jev's key and tokens, for the Model per tugas switch. */
  jev: JevStatus | null;
  /** Memori agen: what agents can find (null while asking), the search, and cards with every note shown. */
  memory: MemoryList | null;
  memoryQuery: string;
  memoryError: string;
  memoryOpen: string[];
}

const SAVE_AFTER = 400;

/** How a blueprint's Kanban is doing, in a few words. */
export function blueprintUse(name: string, flow: FlowOpened | null): BlueprintUse {
  const cards = flow?.pipeline.cards ?? [];
  if (!cards.length) return { name, text: "belum ada issue", tone: "off" };
  const count = (status: string) => cards.filter((c) => c.status === status).length;
  const waiting = cards.filter((c) => c.status === "review" && !c.reviewer && !c.ai_waiting).length;
  if (count("terblokir")) return { name, text: `${count("terblokir")} terblokir`, tone: "warn" };
  if (count("qa")) return { name, text: `${count("qa")} di QA`, tone: "info" };
  if (waiting) return { name, text: `${waiting} menunggu kamu`, tone: "warn" };
  if (count("dikerjakan")) return { name, text: `${count("dikerjakan")} jalan`, tone: "info" };
  if (count("selesai") === cards.length) return { name, text: "selesai", tone: "ok" };
  return { name, text: flow?.pipeline.orch.running ? "berjalan" : "siap", tone: "ok" };
}

export function useOrchestration(store: Store) {
  const backend = store.backend;
  const state = createState<OrchestrationState>({
    workspace: "", settings: null, section: "eksekusi", agents: [], agentsKnown: false, blueprints: [], queues: queueCounts([]), qa: null,
    gate: null, saving: false, saved: false, error: "", open: [], config: "", modelLists: {}, jev: null,
    memory: null, memoryQuery: "", memoryError: "", memoryOpen: [],
  });
  const s = state.value;
  const requests = latest();
  let timer = 0;

  async function load(path: string): Promise<void> {
    const ticket = requests.next();
    state.set({ workspace: path, settings: null, gate: null, error: "", saved: false, blueprints: [], memory: null, memoryError: "", memoryOpen: [] });
    if (!path) return;
    try {
      const settings = await backend.orchestrationOpen(path);
      if (!requests.is(ticket)) return;
      state.set({ settings: withDefaults(settings), open: settings.mode === "dark" ? ["safety"] : [] });
    } catch (e) {
      if (requests.is(ticket)) state.set({ error: errorMessage(e), settings: { ...DEFAULT_ORCHESTRATION } });
    }
    void loadGate(path);
    void loadBlueprints(path, ticket);
    if (s.section === "memori") void loadMemory();
  }

  /** Asked again each second while a try runs. */
  const gateRequests = latest();
  async function gateCall(path: string, ask: () => Promise<TestGate>): Promise<void> {
    const ticket = gateRequests.next();
    try {
      const gate = await ask();
      if (!gateRequests.is(ticket) || path !== s.workspace) return;
      state.set({ gate, error: "" });
      if (gate.trial?.state === "running") window.setTimeout(() => { if (gateRequests.is(ticket)) void loadGate(path); }, 1000);
    } catch (e) {
      if (gateRequests.is(ticket)) state.set({ error: errorMessage(e) });
    }
  }
  const loadGate = (path: string) => gateCall(path, () => backend.testGateOpen(path));

  /** Memori agen, asked again after every search or change (the newest answer wins). */
  const memoryRequests = latest();
  let memoryTimer = 0;
  async function loadMemory(): Promise<void> {
    const path = s.workspace;
    if (!path) return;
    const ticket = memoryRequests.next();
    try {
      const memory = await backend.memoryList(path, s.memoryQuery);
      if (memoryRequests.is(ticket) && path === s.workspace) state.set({ memory, memoryError: "" });
    } catch (e) {
      if (memoryRequests.is(ticket)) state.set({ memoryError: errorMessage(e) });
    }
  }

  async function loadBlueprints(path: string, ticket: number): Promise<void> {
    const list = await backend.specList(path).catch(() => []);
    const flows = await Promise.all(list.slice(0, 12).map(async (b) => [b.name, await backend.flowOpen(path, b.name).catch(() => null)] as const));
    if (requests.is(ticket)) state.set({ blueprints: flows.map(([name, flow]) => blueprintUse(name, flow)), queues: queueCounts(flows.map(([, flow]) => flow)) });
    void loadQa(path);
  }

  /** Docker's state and the VMs, asked on their own (a slow Docker does not hold the page). */
  const qaRequests = latest();
  async function loadQa(path: string): Promise<void> {
    const ticket = qaRequests.next();
    const qa = await backend.qaStatus(path).catch(() => null);
    if (qaRequests.is(ticket) && path === s.workspace) state.set({ qa });
  }

  function loadAgents(): void {
    void backend.mcpStatus().then(
      (status) => state.set({ agents: status.relay ? status.targets.filter((a) => a.found && a.installed).map((a): [string, string] => [a.agent, a.name]) : [], agentsKnown: true }),
      () => state.set({ agentsKnown: true }),
    );
  }

  /** Saved a moment after the last change, so a run of clicks is one write. */
  function scheduleSave(): void {
    window.clearTimeout(timer);
    state.set({ saved: false });
    timer = window.setTimeout(() => void save(), SAVE_AFTER);
  }

  async function save(): Promise<void> {
    const settings = s.settings;
    const path = s.workspace;
    if (!settings || !path) return;
    state.set({ saving: true, error: "" });
    try {
      const back = await backend.orchestrationSave(path, settings);
      if (path === s.workspace) state.set({ settings: withDefaults(back), saved: true });
      if (path === s.workspace && s.memory && s.memory.enabled !== back.memory) state.set({ memory: { ...s.memory, enabled: back.memory } });
    } catch (e) {
      state.set({ error: errorMessage(e) });
    } finally {
      state.set({ saving: false });
    }
  }

  function change(patch: Partial<Orchestration>): void {
    if (!s.settings) return;
    state.set({ settings: { ...s.settings, ...patch } });
    scheduleSave();
  }

  /** A change to the QA settings (Orkestrasi › QA). */
  function changeQa(patch: Partial<OrchestrationQa>): void {
    if (!s.settings) return;
    change({ qa: { ...s.settings.qa, ...patch } });
  }

  /** A change to Model per tugas; `also` changes other settings in the same save. */
  function changeModels(patch: Partial<OrchestrationModels>, also: Partial<Orchestration> = {}): void {
    if (!s.settings) return;
    change({ ...also, models: { ...s.settings.models, ...patch } });
  }
  const models = () => s.settings?.models ?? DEFAULT_MODELS;
  const setModels = (m: OrchestrationModels) => changeModels(m);

  /** Every agent choice naming config `from` names `to` instead ("" clears it). */
  function repoint(from: string, to: string): Partial<Orchestration> {
    const st = s.settings!;
    const swap = (agent: string) => (isConfig(agent) && configName(agent).toLowerCase() === from.toLowerCase() ? (to ? CONFIG + to : "") : agent);
    return { executor: swap(st.executor), reviewer: swap(st.reviewer), qa: { ...st.qa, agent: swap(st.qa.agent) }, labels: st.labels.map((r) => ({ ...r, agent: swap(r.agent) })) };
  }

  /** The models a CLI offers, asked once (again with `refresh`). */
  function loadModels(agent: string, refresh = false): void {
    if (!agent || isConfig(agent) || (!refresh && s.modelLists[agent])) return;
    state.set({ modelLists: { ...s.modelLists, [agent]: "loading" } });
    void backend.agentModels(agent, refresh).then(
      (list) => state.set({ modelLists: { ...s.modelLists, [agent]: list } }),
      (e) => state.set({ modelLists: { ...s.modelLists, [agent]: { agent, models: [], source: "", error: errorMessage(e) } } }),
    );
  }

  /** A different agent from `but`, for a reviewer that should not mark its own work. */
  const other = (but: string) => s.agents.find(([id]) => id !== but)?.[0] ?? s.agents[0]?.[0] ?? "";

  return {
    state,
    enter(path: string) {
      if (!s.agentsKnown) loadAgents();
      void backend.jevStatus().then((jev) => state.set({ jev }), () => undefined);
      if (path !== s.workspace || !s.settings) void load(path);
      else void loadBlueprints(path, requests.next());
    },
    setWorkspace: (path: string) => void load(path),
    setSection(section: OrchSection) {
      state.set({ section });
      if (section === "memori") void loadMemory();
    },
    searchMemory(query: string) {
      state.set({ memoryQuery: query });
      window.clearTimeout(memoryTimer);
      memoryTimer = window.setTimeout(() => void loadMemory(), 250);
    },
    async forget(card: MemoryCard, note: string, forget: boolean) {
      try {
        await backend.memoryForget(s.workspace, card.blueprint, card.id, note, forget);
      } catch (e) {
        state.set({ memoryError: errorMessage(e) });
      }
      await loadMemory();
    },
    toggleMemoryCard(key: string) {
      state.set({ memoryOpen: s.memoryOpen.includes(key) ? s.memoryOpen.filter((k) => k !== key) : [...s.memoryOpen, key] });
    },
    setMode(mode: OrchestrationMode) {
      if (!s.settings) return;
      const next = preset(mode, s.settings);
      // Dark factory needs a reviewer: one that did not do the work, when there is one.
      if (mode === "dark" && !next.reviewer) next.reviewer = other(next.executor);
      state.set({ settings: next, open: mode === "dark" ? ["safety"] : [] });
      scheduleSave();
    },
    change,
    saveGate: (on: boolean, command: string) => gateCall(s.workspace, () => backend.testGateSave(s.workspace, on, command)),
    /** The command as written, saved, then run once. */
    tryGate(command: string) {
      const path = s.workspace;
      return gateCall(path, async () => {
        await backend.testGateSave(path, true, command);
        return backend.testGateTry(path);
      });
    },
    changeQa,
    refreshQa: () => void loadQa(s.workspace),
    setReviewer(stage: ReviewStage, index: number, agent: string) {
      if (!s.settings) return;
      const pair = [...(s.settings.reviewers[stage] ?? [s.agents[0]?.[0] ?? "", other(s.agents[0]?.[0] ?? "")])];
      pair[index] = agent;
      change({ reviewers: { ...s.settings.reviewers, [stage]: pair } });
    },
    addLabel() {
      if (!s.settings) return;
      // An empty rule is kept on screen until both sides are filled; the backend drops empty ones.
      state.set({ settings: { ...s.settings, labels: [...s.settings.labels, { label: "", agent: s.settings.executor || s.agents[0]?.[0] || "" }] } });
    },
    setLabel(index: number, patch: Partial<{ label: string; agent: string }>) {
      if (!s.settings) return;
      change({ labels: s.settings.labels.map((r, i) => (i === index ? { ...r, ...patch } : r)) });
    },
    removeLabel(index: number) {
      if (!s.settings) return;
      change({ labels: s.settings.labels.filter((_, i) => i !== index) });
    },
    toggleRow(key: AdvancedKey) {
      state.set({ open: s.open.includes(key) ? s.open.filter((k) => k !== key) : [...s.open, key] });
    },

    // Model per tugas
    changeModels,
    loadModels,
    selectConfig: (config: string) => state.set({ config }),
    addConfig() {
      if (!s.settings) return;
      const [next, name] = edit.add(models());
      state.set({ config: name });
      setModels(next);
    },
    /** Renames a config and every choice of it; false when the name is taken or empty. */
    renameConfig(from: string, to: string): boolean {
      const name = to.trim();
      if (!s.settings || !name) return false;
      if (name === from) return true;
      if (models().configs.some((c) => c.name !== from && c.name.toLowerCase() === name.toLowerCase())) return false;
      state.set({ config: name });
      changeModels(edit.config(models(), from, { name }), repoint(from, name));
      return true;
    },
    removeConfig(name: string) {
      if (!s.settings) return;
      const left = models().configs.filter((c) => c.name !== name);
      state.set({ config: left[0]?.name ?? "" });
      changeModels(edit.remove(models(), name), repoint(name, ""));
    },
    addLevel: (config: string) => setModels(edit.addLevel(models(), config)),
    setLevel(config: string, index: number, patch: Partial<ModelLevel>) {
      const m = models();
      const old = m.configs.find((c) => c.name === config)?.levels[index]?.name ?? "";
      const next = edit.level(m, config, index, patch);
      // The fallback and review level follow a renamed level.
      const renamed = (n: string) => (patch.name !== undefined && old && n === old ? patch.name : n);
      setModels({ ...next, fallback: renamed(m.fallback), review_level: renamed(m.review_level) });
    },
    removeLevel: (config: string, index: number) => setModels(edit.levels(models(), config, (ls) => ls.filter((_, i) => i !== index))),
    moveLevel: (config: string, from: number, to: number) => setModels(edit.levels(models(), config, (ls) => moved(ls, from, to))),
    addAgent(config: string, level: number) {
      const first = s.agents[0]?.[0] ?? "";
      setModels(edit.agents(models(), config, level, (as) => (as.length >= MAX_LEVEL_AGENTS ? as : [...as, { agent: first, model: "", effort: "" }])));
      loadModels(first);
    },
    setAgent(config: string, level: number, index: number, patch: Partial<LevelAgent>) {
      setModels(edit.agents(models(), config, level, (as) => as.map((a, i) => (i === index ? { ...a, ...patch } : a))));
      if (patch.agent) loadModels(patch.agent);
    },
    removeAgent: (config: string, level: number, index: number) => setModels(edit.agents(models(), config, level, (as) => as.filter((_, i) => i !== index))),
    moveAgent: (config: string, level: number, from: number, to: number) => setModels(edit.agents(models(), config, level, (as) => moved(as, from, to))),
  };
}

export type OrchestrationHook = ReturnType<typeof useOrchestration>;

/** Saved settings over the defaults, the QA part too (older files have none). */
function withDefaults(s: Partial<Orchestration>): Orchestration {
  return { ...DEFAULT_ORCHESTRATION, ...s, qa: { ...DEFAULT_QA, ...s.qa }, models: { ...DEFAULT_MODELS, ...s.models } };
}
