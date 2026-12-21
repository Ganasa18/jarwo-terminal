// Diagram (Koma's diagram view, draw.io level): flows with fifteen shapes,
// groups, lines that go straight, at right angles or curved, database
// tables with their columns (CREATE TABLE pasted in becomes tables and
// relations), notes. Saved in the project (.jarwo/diagrams/<name>.diag) as
// it changes. The Agen tab on the right asks an agent session for a change
// or for a sequence diagram made from a flow; the agent reads and writes
// the diagram with diagram_baca / diagram_tulis (agent/agent.ts), and its
// change shows on the canvas with Batalkan.
//
// Files and saving: hooks/use-diagram-files.ts; the talk with the agent:
// hooks/use-diagram-chat.ts; the canvas, the properties, the Urutan editor
// and the Agen tab are their own components; the rest is parts/.
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import type { Diagram } from "@shared/api/types";
import { sendToSession } from "@domains/session/components/session-picker";
import { currentWorkspace } from "@domains/workspace/components/workspace-picker";
import { el } from "@shared/helpers/dom";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { toast } from "@shared/ui/organisms/toast/toast";
import { errorMessage } from "@shared/helpers/error";
import { bindDiagramAgent } from "../../agent/agent";
import { diagramPng } from "../diagram-canvas/picture";
import { useDiagramChat } from "../../hooks/use-diagram-chat";
import { sameRoot, useDiagramFiles } from "../../hooks/use-diagram-files";
import type { AgentChange } from "../../model/agent-change";
import { askText } from "../../model/ask";
import { DiagramAgentPanel } from "../agent-panel/agent-panel";
import { DiagramCanvas } from "../diagram-canvas/diagram-canvas";
import { DiagramProps } from "../props-panel/props-panel";
import { SequenceView } from "../sequence/sequence-view";
import type { PageCtx } from "./context";
import { drawStrips } from "./parts/agent-strips";
import { drawFoot, exported } from "./parts/foot";
import { drawSide } from "./parts/side-list";
import { sqlDialog } from "./parts/sql-dialog";
import { drawTools } from "./parts/toolbar";

export { openDiagramNext } from "../../hooks/use-diagram-files";

const TAB_KEY = "jarwo.terminal.diagram-tab";

export function diagramView(store: Store): View {
  const side = el("div");
  const { root, body } = viewMain("Diagram", "Alur, skema database, catatan — disimpan di .jarwo/diagrams");
  const tools = el("div", "dtools");
  const strips = el("div", "gstrips");
  const foot = el("div", "gfoot");
  const stage = el("div", "gstage");

  const canvas: DiagramCanvas = new DiagramCanvas({
    changed: (commit) => {
      if (commit && ctx.s.name) files.save();
      paintTools();
      // The foot's counts follow the drawing.
      if (commit) paintFoot();
    },
    selection: () => props.paint(),
    editEdge: () => {
      showTab("props");
      props.focusLabel();
    },
  });
  const props = new DiagramProps(canvas);
  const sql = sqlDialog(canvas);
  // Urutan: text left, picture right, in the canvas's place.
  const seq = new SequenceView(() => {
    if (ctx.s.name && ctx.s.sequence) files.save();
    paintFoot();
  });

  /** The open diagram as it is on screen, the flow it came from kept. */
  const current = (sequence: boolean): Diagram => {
    const from = ctx.s.from ? { from: ctx.s.from } : {};
    return sequence ? { nodes: [], edges: [], sequence: seq.text, ...from } : { ...canvas.doc, ...from };
  };
  const files = useDiagramFiles(store, {
    current,
    show(sequence, doc, fit) {
      stage.classList.toggle("gseq", sequence);
      canvas.active = !sequence;
      if (sequence) seq.set(doc.sequence ?? "");
      else {
        canvas.set(doc);
        if (fit) window.requestAnimationFrame(() => canvas.fit());
      }
    },
  }, { notify: toast, workspace: () => currentWorkspace(store) });
  const ctx: PageCtx = { store, files, s: files.state.value, canvas, seq, openSql: () => sql.open(), drawTools: () => paintTools() };

  // ---- The agent: its tools answered here, its changes shown and undone ----
  const chat = useDiagramChat();
  const undo = (c: AgentChange) => {
    chat.undone(c.id);
    void files.restore(c.name, c.before, c.from);
  };
  const openName = (name: string) => void files.open(name);
  bindDiagramAgent(store, {
    doc: (r, name) => (ctx.s.name === name && sameRoot(r, ctx.s.workspace) ? structuredClone(current(ctx.s.sequence)) : null),
    activity: (r) => chat.activity(r),
    written(change) {
      chat.written(change);
      // A sequence made from the open flow is opened; the flow stays in the list.
      if (sameRoot(change.root, ctx.s.workspace)) void files.written(change.name, !!change.from && change.from === ctx.s.name);
    },
    picture: diagramPng,
  });
  const agent = new DiagramAgentPanel(store, chat, {
    async send(session, request, toSequence) {
      const { s } = ctx;
      try {
        const { markdown, png } = await exported(ctx);
        const paths = await store.backend.diagramExport(s.workspace, s.name, markdown, png);
        chat.asked(s.workspace, s.name, toSequence ? request || "Jadikan sequence diagram" : request, toSequence);
        await sendToSession(store, session, askText({ name: s.name, sequence: s.sequence, mermaid: paths.mermaid, png: paths.png, request, toSequence }));
      } catch (e) {
        chat.idle();
        toast(errorMessage(e));
      }
    },
    undo,
    open: openName,
  });

  // ---- The right column: Agen | Properti ----
  const right = el("div", "gright");
  const tabs = el("div", "gright-tabs");
  const pane = el("div", "gright-body");
  right.append(tabs, pane);
  let tab: "agent" | "props" = "agent";
  try {
    if (localStorage.getItem(TAB_KEY) === "props") tab = "props";
  } catch {
    // Agen by default.
  }
  function showTab(next: "agent" | "props"): void {
    tab = next;
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Only the choice is lost.
    }
    paintRight();
  }
  function paintRight(): void {
    // An Urutan has no shapes to inspect.
    const current = ctx.s.sequence ? "agent" : tab;
    tabs.replaceChildren();
    tabs.setAttribute("role", "tablist");
    for (const [id, label] of [["agent", "Agen"], ["props", "Properti"]] as const) {
      if (id === "props" && ctx.s.sequence) continue;
      const b = el("button", current === id ? "on" : "", label);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(current === id));
      b.addEventListener("click", () => showTab(id));
      tabs.append(b);
    }
    const w = chat.state.value.working;
    if (w && current !== "agent" && sameRoot(w.root, ctx.s.workspace)) tabs.append(el("i", "gright-busy"));
    pane.replaceChildren(current === "agent" ? agent.root : props.root);
  }

  stage.append(canvas.root, seq.root, right, sql.root);
  body.classList.add("full");
  body.append(tools, strips, stage, foot);

  /** The picture beside the diagram (diagram_export); its path. */
  async function exportPicture(): Promise<string> {
    try {
      const { markdown, png } = await exported(ctx);
      return (await store.backend.diagramExport(ctx.s.workspace, ctx.s.name, markdown, png)).png;
    } catch (e) {
      toast(errorMessage(e));
      return "";
    }
  }

  const paintTools = () => drawTools(ctx, tools, exportPicture);
  const paintFoot = () => drawFoot(ctx, foot);
  const paintStrips = () => drawStrips(ctx, strips, chat, { undo, open: openName });
  const view = () => (ctx.s.name ? { root: ctx.s.workspace, name: ctx.s.name, sequence: ctx.s.sequence, from: ctx.s.from || undefined } : null);
  function refresh(): void {
    drawSide(ctx, side);
    paintTools();
    paintFoot();
    paintStrips();
    paintRight();
    agent.paint(view());
    props.paint();
    canvas.render();
  }
  files.state.subscribe(refresh);
  files.side.subscribe(() => drawSide(ctx, side));
  files.status.subscribe(paintTools);
  chat.state.subscribe(() => {
    paintStrips();
    paintRight();
  });

  return {
    side,
    main: root,
    enter() {
      canvas.active = !ctx.s.sequence;
      files.enter();
      // Sessions may have started since.
      agent.paintHead();
    },
    leave() {
      canvas.active = false;
    },
  };
}
