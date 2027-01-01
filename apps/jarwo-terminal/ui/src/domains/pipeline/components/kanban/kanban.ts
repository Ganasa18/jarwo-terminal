// The pipeline's work pages: the Issue Generator and the Kanban. The board
// follows the workspace's Orkestrasi agen settings; its orchestrator panel is
// hidden until the owner opens it from the toolbar. This container keeps the
// board's state and puts parts/ together (what they share: context.ts).
import { el } from "@shared/helpers/dom";
import type { Store } from "@app/state/store";
import type { FlowOpened, McpStatus, Orchestration } from "@shared/api/types";
import type { Page, WorkPage } from "../../model/stages";
import { units } from "../../model/packages";
import { atTheEnd } from "../../model/versions";
import { DRAWER, type BoardUi, type Button, type KanbanCtx } from "./context";
import { agentAsk } from "./parts/agent-ask";
import { board } from "./parts/board";
import { cardDrawer } from "./parts/card-drawer";
import { endPage } from "./parts/end-page";
import { issuesPage } from "./parts/issues-page";
import { metricsView } from "./parts/metrics";
import { planPage } from "./parts/plan-page";
import { emptyDraft, newCard } from "./parts/new-card";
import { workflowPage } from "./parts/workflow-page";
import { toolbar } from "./parts/toolbar";
import { workList } from "./parts/work-list";

export interface WorkLinks {
  openSession(id: string): void;
  openMcp(): void;
  openPage(page: Page): void;
  openOrchestration(): void;
  /** The QA page on a card's test: its VM live, its tester's chat. */
  openQa(tester: string, vm: string): void;
}

/** What the page hands over on each draw. */
export interface WorkDraw {
  page: WorkPage;
  flow: FlowOpened;
  mcp: McpStatus | null;
  root: string;
  orchestration: Orchestration | null;
  setOrchestration(o: Orchestration): void;
  run(action: () => Promise<FlowOpened>): Promise<boolean>;
  redraw(): void;
}

export function pipelineWork(store: Store, button: Button, field: (label: string, input: HTMLElement) => HTMLElement, links: WorkLinks) {
  const fresh = (): BoardUi => ({ selected: "", ...DRAWER, endSeen: false, filtering: false, workflowView: "flow", stuck: null, stuckOpen: "", adding: false, request: "", query: "", priority: "", assignee: "", status: "", view: "kanban", workflowIssue: "", workflowNode: "", workflowTone: "", workflowFollow: true, generator: "", asking: "", askAgent: "", askSave: true, scrolled: {} });
  const ui = fresh();
  let draft = emptyDraft();
  const reset = () => {
    Object.assign(ui, fresh());
    draft = emptyDraft();
  };

  function draw(d: WorkDraw): HTMLElement {
    const eligible = d.mcp?.relay ? d.mcp.targets.filter((a) => a.found && a.installed).map((a): [string, string] => [a.agent, a.name]) : [];
    const ctx: KanbanCtx = {
      store, flow: d.flow, root: d.root, name: d.flow.pipeline.name, orchestration: d.orchestration, setOrchestration: d.setOrchestration,
      eligible, ui, run: d.run, redraw: d.redraw, button, field,
      openSession: links.openSession, openMcp: links.openMcp, openOrchestration: links.openOrchestration, openQa: links.openQa,
    };
    if (d.page === "issues") return issuesPage(ctx, links.openPage);
    if (d.page === "workflow") return workflowPage(ctx, links.openPage, (card) => {
      Object.assign(ui, { selected: card.id, ...DRAWER, issue: card.id });
      links.openPage("tasks");
    });

    const main = el("div", "flow-stack flow-work flow-work-tasks");
    if (d.flow.plan?.length && !ui.adding) {
      main.append(planPage(ctx));
      return main;
    }
    const open = ui.adding || ui.endSeen ? [] : atTheEnd(units(d.flow));
    if (open.length) {
      main.append(endPage(ctx, open));
      return main;
    }
    const current = ui.view === "kanban" ? board(ctx, () => tools.add.disabled) : ui.view === "metrics" ? metricsView(ctx) : workList(ctx);
    const tools = toolbar(ctx, current.draw);
    current.draw();
    if (d.flow.gates.issues) main.append(el("p", "sp-dim", d.flow.gates.issues));
    main.append(tools.root);
    if (ui.adding) main.append(newCard(ctx, draft, () => { ui.adding = false; draft = emptyDraft(); d.redraw(); }));
    const asking = ui.view !== "kanban" && d.flow.pipeline.cards.find((card) => card.id === ui.asking);
    if (asking) main.append(agentAsk(ctx, asking));
    const workspace = el("div", "flow-board-workspace");
    workspace.append(current.root);
    main.append(workspace);
    const picked = d.flow.pipeline.cards.find((card) => card.id === ui.selected);
    if (picked) main.append(cardDrawer(ctx, picked));
    return main;
  }

  return { reset, draw };
}
