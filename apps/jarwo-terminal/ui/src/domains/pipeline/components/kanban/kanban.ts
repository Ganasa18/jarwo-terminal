// The pipeline's work pages: the Issue Generator and the Kanban. The board
// follows the workspace's Orkestrasi agen settings; its orchestrator panel is
// hidden until the owner opens it from the toolbar. This container keeps the
// board's state and puts parts/ together (what they share: context.ts).
import { el } from "@shared/helpers/dom";
import type { Store } from "@app/state/store";
import type { FlowOpened, McpStatus, Orchestration } from "@shared/api/types";
import type { WorkPage } from "../../model/stages";
import type { BoardUi, Button, KanbanCtx } from "./context";
import { board } from "./parts/board";
import { cardDrawer } from "./parts/card-drawer";
import { issuesPage } from "./parts/issues-page";
import { emptyDraft, newCard } from "./parts/new-card";
import { orchestratorPanel } from "./parts/orch-panel";
import { PANEL_KEY, toolbar } from "./parts/toolbar";

export interface WorkLinks {
  openSession(id: string): void;
  openMcp(): void;
  openPage(page: WorkPage): void;
  openOrchestration(): void;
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

function panelShown(): boolean {
  try {
    return localStorage.getItem(PANEL_KEY) === "1";
  } catch {
    return false;
  }
}

export function pipelineWork(store: Store, button: Button, field: (label: string, input: HTMLElement) => HTMLElement, links: WorkLinks) {
  const fresh = (): BoardUi => ({ selected: "", adding: false, query: "", priority: "", assignee: "", generator: "", panel: panelShown(), asking: "", askAgent: "", askSave: true, revising: false, revision: "" });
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
      openSession: links.openSession, openMcp: links.openMcp, openOrchestration: links.openOrchestration,
    };
    if (d.page === "issues") return issuesPage(ctx, links.openPage);

    const main = el("div", "flow-stack flow-work flow-work-tasks");
    const lanes = board(ctx, () => tools.add.disabled || Boolean(d.flow.gates.issues));
    const tools = toolbar(ctx, lanes.draw);
    lanes.draw();
    if (d.flow.gates.issues) main.append(el("p", "sp-dim", d.flow.gates.issues));
    main.append(tools.root);
    if (ui.adding) main.append(newCard(ctx, draft, () => { ui.adding = false; draft = emptyDraft(); d.redraw(); }));
    const workspace = el("div", "flow-board-workspace");
    workspace.append(lanes.root);
    // A picked card's drawer takes the side; otherwise the panel, when it is open.
    const picked = d.flow.pipeline.cards.find((card) => card.id === ui.selected);
    if (picked) workspace.append(cardDrawer(ctx, picked));
    else if (ui.panel) workspace.append(orchestratorPanel(ctx));
    workspace.classList.toggle("wide", !picked && !ui.panel);
    main.append(workspace);
    return main;
  }

  return { reset, draw };
}
