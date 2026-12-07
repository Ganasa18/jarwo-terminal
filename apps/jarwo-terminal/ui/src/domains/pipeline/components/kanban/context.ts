// What the Kanban's parts share: the blueprint as opened, the workspace's
// orchestration, the agents that can run cards, the board's own UI state, and
// links out (sessions, MCP, the Orkestrasi agen page).
import type { Store } from "@app/state/store";
import type { FlowCard, FlowOpened, Orchestration } from "@shared/api/types";

/** The board's own state, kept across redraws of the page. */
export interface BoardUi {
  selected: string;
  adding: boolean;
  query: string;
  priority: string;
  assignee: string;
  generator: string;
  /** The orchestrator panel: hidden unless the owner opens it. */
  panel: boolean;
  /** A card dropped on Dikerjakan with no agent to run it: the owner picks one. */
  asking: string;
  askAgent: string;
  askSave: boolean;
  /** The owner is writing what to change on the selected card. */
  revising: boolean;
  revision: string;
}

export type Button = (text: string, run: () => void, primary?: boolean) => HTMLButtonElement;

export interface KanbanCtx {
  store: Store;
  flow: FlowOpened;
  /** The workspace path. */
  root: string;
  name: string;
  orchestration: Orchestration | null;
  /** Keep what was just saved to the Orkestrasi agen settings. */
  setOrchestration(o: Orchestration): void;
  /** The agents with the MCP: [id, name]. */
  eligible: [string, string][];
  ui: BoardUi;
  run(action: () => Promise<FlowOpened>): Promise<boolean>;
  redraw(): void;
  button: Button;
  field(label: string, input: HTMLElement): HTMLElement;
  openSession(id: string): void;
  openMcp(): void;
  openOrchestration(): void;
}

/** Locked while its agent works: it moves only by the agent's report. */
export const locked = (card: FlowCard) => card.status === "dikerjakan" && Boolean(card.session);

/** The agent the backend would give this card (domains/pipeline/orchestration.rs agent_for), or "". */
export function agentFor(ctx: KanbanCtx, card: FlowCard): string {
  const o = ctx.orchestration;
  const p = ctx.flow.pipeline;
  const byLabel = o?.labels.find((r) => card.labels.some((l) => l.toLowerCase() === r.label.toLowerCase()))?.agent;
  return [byLabel, o?.executor, p.orch.agent, p.settings.worker, o?.generator, p.settings.generator].map((a) => a?.trim() ?? "").find(Boolean) ?? "";
}

/** The cards that wait for this one. */
export const dependents = (ctx: KanbanCtx, card: FlowCard) => ctx.flow.pipeline.cards.filter((c) => c.deps.includes(card.id) && c.status === "backlog");
