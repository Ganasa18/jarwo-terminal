// What the Kanban's parts share: the blueprint as opened, the workspace's
// orchestration, the agents that can run cards, the board's own UI state, and
// links out (sessions, MCP, the Orkestrasi agen page).
import type { Store } from "@app/state/store";
import type { CardStatus, FlowCard, FlowOpened, Orchestration } from "@shared/api/types";

export type WorkView = "kanban" | "table" | "timeline" | "metrics";
export const LANES: [CardStatus, string][] = [["backlog", "Backlog"], ["dikerjakan", "Dikerjakan"], ["review", "Review"], ["qa", "QA"], ["selesai", "Selesai"], ["terblokir", "Terblokir"]];

/** The board's own state, kept across redraws of the page. */
export interface BoardUi {
  selected: string;
  adding: boolean;
  /** A bug or a feature the owner is writing for the Issue Generator. */
  request: string;
  query: string;
  priority: string;
  assignee: string;
  status: CardStatus | "";
  view: WorkView;
  /** The Workflow log shows this issue only. */
  workflowIssue: string;
  /** The card picked in the Workflow diagram. */
  workflowNode: string;
  /** The Workflow log shows only errors, or only waits and revisions. */
  workflowTone: "" | "err" | "wait";
  /** The Workflow log scrolls to each new line. */
  workflowFollow: boolean;
  generator: string;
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
  openQa(tester: string, vm: string): void;
}

/** Locked while its agent works: it moves only by the agent's report. */
export const locked = (card: FlowCard) => card.status === "dikerjakan" && Boolean(card.session);

export function matchingCards(ctx: KanbanCtx): FlowCard[] {
  const { query, priority, assignee, status } = ctx.ui;
  const needle = query.trim().toLowerCase();
  return ctx.flow.pipeline.cards.filter((card) =>
    (!status || card.status === status) && (!priority || card.priority === priority) &&
    (!assignee || (assignee === "unassigned" ? !card.session : card.session === assignee)) &&
    `${card.id} ${card.title}`.toLowerCase().includes(needle),
  );
}

export function selectCard(ctx: KanbanCtx, card: FlowCard): void {
  Object.assign(ctx.ui, { selected: card.id, revising: false, revision: "" });
  ctx.redraw();
}

/** The agent the backend would give this card (domains/pipeline/orchestration.rs agent_for), or "". */
export function agentFor(ctx: KanbanCtx, card: FlowCard): string {
  const o = ctx.orchestration;
  const p = ctx.flow.pipeline;
  const byLabel = o?.labels.find((r) => card.labels.some((l) => l.toLowerCase() === r.label.toLowerCase()))?.agent;
  return [byLabel, o?.executor, p.orch.agent, p.settings.worker, o?.generator, p.settings.generator].map((a) => a?.trim() ?? "").find(Boolean) ?? "";
}

/** The cards that wait for this one. */
export const dependents = (ctx: KanbanCtx, card: FlowCard) => ctx.flow.pipeline.cards.filter((c) => c.deps.includes(card.id) && c.status === "backlog");
