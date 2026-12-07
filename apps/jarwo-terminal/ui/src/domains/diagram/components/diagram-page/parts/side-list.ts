// The side column: the workspace, the name box for a new diagram (Alur or
// Urutan), the shapes to drag, the diagrams, SQL import and removing.
import { workspacePicker } from "@domains/workspace/components/workspace-picker";
import { el } from "@shared/helpers/dom";
import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { SHAPES, type Kind } from "../../../model/diagram";
import { DiagramCanvas } from "../../diagram-canvas/diagram-canvas";
import type { PageCtx } from "../context";
import { shapeIcon } from "./shape-icon";

export function drawSide(ctx: PageCtx, side: HTMLElement): void {
  const { store, s, files, canvas } = ctx;
  const picker = workspacePicker(store, (path) => files.workspaceChanged(path));
  side.replaceChildren(sideHead("Diagram", { label: "+", title: "Diagram baru", run: () => files.setNaming(true) }), picker);
  if (s.naming) side.append(...nameBox(ctx));
  if (s.name && !s.sequence) {
    side.append(sideSection("Bentuk (seret ke kanvas)"));
    const palette = el("div", "gpal");
    for (const shape of [...SHAPES, { kind: "group" as Kind, label: "Grup", w: 0, h: 0 }]) {
      const b = el("button", "gpal-i");
      b.type = "button";
      b.title = shape.label;
      b.draggable = true;
      b.append(shapeIcon(shape.kind));
      b.addEventListener("dragstart", (e) => DiagramCanvas.dragShape(e, shape.kind));
      b.addEventListener("click", () => canvas.add(shape.kind));
      palette.append(b);
    }
    side.append(palette);
  }
  side.append(sideSection("Diagram"));
  for (const n of s.names) side.append(sideRow(n, n === s.name ? "✎" : "", n === s.name, () => void files.open(n)));
  if (!s.names.length) side.append(el("p", "none", "Belum ada diagram. Tekan + untuk membuat."));
  if (!s.name) return;
  if (!s.sequence) {
    side.append(sideSection("Impor"));
    side.append(sideRow("Tempel SQL (CREATE TABLE)", "", false, ctx.openSql));
  }
  // Two clicks: the first asks.
  const remove = el("button", "btn ghost", "Hapus diagram ini");
  remove.type = "button";
  remove.addEventListener("click", () => {
    if (!remove.classList.contains("sure")) {
      remove.classList.add("sure");
      remove.textContent = `Yakin hapus "${s.name}"?`;
      return;
    }
    void files.remove();
  });
  side.append(el("div", "gside-gap"), remove);
}

/** The new diagram's name, and whether it is shapes (Alur) or text (Urutan). */
function nameBox(ctx: PageCtx): HTMLElement[] {
  const { files, s } = ctx;
  const input = el("input", "vin vfilter");
  input.placeholder = "Nama diagram, lalu Enter";
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") files.create(input.value);
    else if (e.key === "Escape") files.setNaming(false);
  });
  const kinds = el("div", "segb gkind");
  for (const [on, label, tip] of [[false, "Alur", "Bentuk dan garis di kanvas"], [true, "Urutan", "Sequence diagram dari teks (sintaks websequencediagrams / sequencediagram.org)"]] as const) {
    const b = el("button", on === s.makeSequence ? "on" : "", label);
    b.type = "button";
    b.title = tip;
    b.addEventListener("click", () => {
      files.setMakeSequence(on);
      kinds.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      input.focus();
    });
    kinds.append(b);
  }
  window.setTimeout(() => input.focus());
  return [input, kinds];
}
