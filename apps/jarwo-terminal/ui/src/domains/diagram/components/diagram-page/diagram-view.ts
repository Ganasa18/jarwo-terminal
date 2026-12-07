// Diagram (Koma's diagram view, draw.io level): flows with fifteen shapes,
// groups, lines that go straight, at right angles or curved, database
// tables with their columns (CREATE TABLE pasted in becomes tables and
// relations), notes. Saved in the project (.jarwo/diagrams/<name>.diag) as
// it changes. "Tambahkan ke chat" writes the diagram as Markdown (Mermaid
// blocks and the notes) and as a picture next to it and tells the agent
// where — line breaks would reach a terminal as Enter, so it goes by file.
//
// Files and saving: hooks/use-diagram-files.ts; the canvas, the properties
// and the Urutan editor are their own components; the rest is parts/.
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { currentWorkspace } from "@domains/workspace/components/workspace-picker";
import { el } from "@shared/helpers/dom";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { toast } from "@shared/ui/organisms/toast/toast";
import { errorMessage } from "@shared/helpers/error";
import { useDiagramFiles } from "../../hooks/use-diagram-files";
import { DiagramCanvas } from "../diagram-canvas/diagram-canvas";
import { DiagramProps } from "../props-panel/props-panel";
import { SequenceView } from "../sequence/sequence-view";
import type { PageCtx } from "./context";
import { drawFoot, exported } from "./parts/send-foot";
import { drawSide } from "./parts/side-list";
import { sqlDialog } from "./parts/sql-dialog";
import { drawTools } from "./parts/toolbar";

export { openDiagramNext } from "../../hooks/use-diagram-files";

export function diagramView(store: Store): View {
  const side = el("div");
  const { root, body } = viewMain("Diagram", "Alur, skema database, catatan — disimpan di .jarwo/diagrams");
  const tools = el("div", "dtools");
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
    editEdge: () => props.focusLabel(),
  });
  const props = new DiagramProps(canvas);
  const sql = sqlDialog(canvas);
  // Urutan: text left, picture right, in the canvas's place.
  const seq = new SequenceView(() => {
    if (ctx.s.name && ctx.s.sequence) files.save();
    paintFoot();
  });
  stage.append(canvas.root, props.root, seq.root, sql.root);
  body.classList.add("full");
  body.append(tools, stage, foot);

  const files = useDiagramFiles(store, {
    current: (sequence) => (sequence ? { nodes: [], edges: [], sequence: seq.text } : canvas.doc),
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
  function refresh(): void {
    drawSide(ctx, side);
    paintTools();
    paintFoot();
    props.paint();
    canvas.render();
  }
  files.state.subscribe(refresh);
  files.side.subscribe(() => drawSide(ctx, side));
  files.status.subscribe(paintTools);

  return {
    side,
    main: root,
    enter() {
      canvas.active = !ctx.s.sequence;
      files.enter();
    },
    leave() {
      canvas.active = false;
    },
  };
}
