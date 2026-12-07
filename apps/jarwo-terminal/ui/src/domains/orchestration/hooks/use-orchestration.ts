// The Orkestrasi agen page's state and what can be done to it: the
// workspace's settings (saved as they change), the section on screen, the
// agents that can be picked and how each blueprint is doing. No DOM:
// components/orchestration-page draws what this holds.
import type { Store } from "@app/state/store";
import type { FlowOpened, Orchestration, OrchestrationMode, OrchestrationQa, QaStatus, ReviewStage } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState, latest } from "@shared/state";
import { DEFAULT_ORCHESTRATION, DEFAULT_QA, preset, type AdvancedKey } from "../model/modes";

export type OrchSection = "eksekusi" | "qa" | "reviewer" | "generator";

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
  /** The advanced rows unfolded. */
  open: AdvancedKey[];
}

const SAVE_AFTER = 400;

/** How a blueprint's Kanban is doing, in a few words. */
export function blueprintUse(name: string, flow: FlowOpened | null): BlueprintUse {
  const cards = flow?.pipeline.cards ?? [];
  if (!cards.length) return { name, text: "belum ada issue", tone: "off" };
  const count = (status: string) => cards.filter((c) => c.status === status).length;
  const waiting = cards.filter((c) => c.status === "review" && !c.reviewer).length;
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
    saving: false, saved: false, error: "", open: [],
  });
  const s = state.value;
  const requests = latest();
  let timer = 0;

  async function load(path: string): Promise<void> {
    const ticket = requests.next();
    state.set({ workspace: path, settings: null, error: "", saved: false, blueprints: [] });
    if (!path) return;
    try {
      const settings = await backend.orchestrationOpen(path);
      if (!requests.is(ticket)) return;
      state.set({ settings: withDefaults(settings), open: settings.mode === "dark" ? ["safety"] : [] });
    } catch (e) {
      if (requests.is(ticket)) state.set({ error: errorMessage(e), settings: { ...DEFAULT_ORCHESTRATION } });
    }
    void loadBlueprints(path, ticket);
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

  /** A different agent from `but`, for a reviewer that should not mark its own work. */
  const other = (but: string) => s.agents.find(([id]) => id !== but)?.[0] ?? s.agents[0]?.[0] ?? "";

  return {
    state,
    enter(path: string) {
      if (!s.agentsKnown) loadAgents();
      if (path !== s.workspace || !s.settings) void load(path);
      else void loadBlueprints(path, requests.next());
    },
    setWorkspace: (path: string) => void load(path),
    setSection: (section: OrchSection) => state.set({ section }),
    setMode(mode: OrchestrationMode) {
      if (!s.settings) return;
      const next = preset(mode, s.settings);
      // Dark factory needs a reviewer: one that did not do the work, when there is one.
      if (mode === "dark" && !next.reviewer) next.reviewer = other(next.executor);
      state.set({ settings: next, open: mode === "dark" ? ["safety"] : [] });
      scheduleSave();
    },
    change,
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
  };
}

export type OrchestrationHook = ReturnType<typeof useOrchestration>;

/** Saved settings over the defaults, the QA part too (older files have none). */
function withDefaults(s: Partial<Orchestration>): Orchestration {
  return { ...DEFAULT_ORCHESTRATION, ...s, qa: { ...DEFAULT_QA, ...s.qa } };
}
