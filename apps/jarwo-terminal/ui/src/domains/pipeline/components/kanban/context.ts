// What the Kanban's parts share: the blueprint as opened, the workspace's
// orchestration, the agents that can run cards, the board's own UI state, and
// links out (sessions, MCP, the Orkestrasi agen page).
import type { Store } from "@app/state/store";
import type { StuckLog } from "@shared/api/package-types";
import type { CardStatus, FlowCard, FlowOpened, Orchestration } from "@shared/api/types";
import type { Unit } from "../../model/packages";

export type WorkView = "kanban" | "table" | "timeline" | "metrics";
export const LANES: [CardStatus, string][] = [["backlog", "Antre"], ["dikerjakan", "Dikerjakan"], ["review", "Tinjau"], ["qa", "QA"], ["selesai", "Selesai"], ["terblokir", "Terblokir"]];

/** The board's own state, kept across redraws of the page. */
export interface BoardUi {
  selected: string;
  /** The issue read in the drawer of a card that holds several. */
  issue: string;
  /** The owner picks a card to merge the selected one with. */
  merging: boolean;
  /** The filters are on the page. */
  filtering: boolean;
  adding: boolean;
  /** A bug or a feature the owner is writing for the Issue Generator. */
  request: string;
  query: string;
  priority: string;
  assignee: string;
  status: CardStatus | "";
  view: WorkView;
  workflowView: "flow" | "stuck";
  /** What got stuck, as last read, and the event opened in it. */
  stuck: StuckLog | null;
  stuckOpen: string;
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
  /** The change goes on from this version (null: from where the work is). */
  from: number | null;
  /** The version opened in the drawer, -1: none. */
  version: number;
  /** What a version changed, over the drawer. */
  diff: { id: string; version: number; text: string; cut: boolean; error: string; loading: boolean } | null;
  /** The board is looked at although everything is done. */
  endSeen: boolean;
  /** How far each column, and the board itself, is scrolled. */
  scrolled: Record<string, number>;
}

/** Nothing opened in the drawer. */
export const DRAWER = { issue: "", merging: false, revising: false, revision: "", from: null, version: -1, diff: null } satisfies Partial<BoardUi>;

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

const wanted = (ui: BoardUi, card: FlowCard) => (!ui.priority || card.priority === ui.priority) &&
  (!ui.assignee || (ui.assignee === "unassigned" ? !card.session : card.session === ui.assignee));

/** The board's cards with an issue that matches; a card is found by its own name too. */
export function matchingUnits(ctx: KanbanCtx, units: Unit[]): Unit[] {
  const needle = ctx.ui.query.trim().toLowerCase();
  return units.filter((u) => (!ctx.ui.status || u.status === ctx.ui.status) &&
    u.cards.some((card) => wanted(ctx.ui, card) && `${u.name} ${card.id} ${card.title}`.toLowerCase().includes(needle)));
}

export function matchingCards(ctx: KanbanCtx): FlowCard[] {
  const { query, status } = ctx.ui;
  const needle = query.trim().toLowerCase();
  return ctx.flow.pipeline.cards.filter((card) =>
    (!status || card.status === status) && wanted(ctx.ui, card) &&
    `${card.id} ${card.title}`.toLowerCase().includes(needle),
  );
}

export function selectCard(ctx: KanbanCtx, card: FlowCard): void {
  Object.assign(ctx.ui, { selected: card.id, ...DRAWER });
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
