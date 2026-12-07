// Paste CREATE TABLE statements; tables and relations are drawn below what
// the canvas already holds.
import { el } from "@shared/helpers/dom";
import { fromSql } from "../../../model/diagram";
import type { DiagramCanvas } from "../../diagram-canvas/diagram-canvas";

export function sqlDialog(canvas: DiagramCanvas): { root: HTMLElement; open(): void } {
  const box = el("div", "gsql");
  box.hidden = true;
  const text = el("textarea", "vin dp-in mono");
  text.rows = 12;
  text.placeholder = "CREATE TABLE notes (\n  id INTEGER PRIMARY KEY,\n  title TEXT\n);";
  text.spellcheck = false;
  const found = el("p", "gsql-n", "");
  const draw = el("button", "btn pri", "Gambar");
  draw.type = "button";
  const cancel = el("button", "btn ghost", "Batal");
  cancel.type = "button";
  const acts = el("div", "vacts");
  acts.append(found, cancel, draw);
  const card = el("div", "gsql-card");
  card.append(el("b", "", "Tempel SQL"), el("p", "", "CREATE TABLE apa saja; tabel, kolom, kunci, dan relasi digambar otomatis."), text, acts);
  box.append(card);
  const parse = () => fromSql(text.value, { x: 0, y: 0 });
  text.addEventListener("input", () => {
    const r = parse();
    found.textContent = r.tables.length ? `Terbaca: ${r.tables.length} tabel · ${r.columns} kolom · ${r.edges.length} relasi` : "Belum ada CREATE TABLE";
    draw.disabled = !r.tables.length;
  });
  const close = () => {
    box.hidden = true;
    canvas.root.focus();
  };
  cancel.addEventListener("click", close);
  draw.addEventListener("click", () => {
    const nodes = canvas.doc.nodes;
    const below = nodes.length ? Math.max(...nodes.map((n) => n.y + (n.shape === "table" ? 400 : n.h))) + 64 : 0;
    const r = fromSql(text.value, { x: nodes.length ? Math.min(...nodes.map((n) => n.x)) : 0, y: below });
    canvas.addMany(r.tables, r.edges);
    close();
  });
  return {
    root: box,
    open: () => {
      box.hidden = false;
      draw.disabled = !parse().tables.length;
      text.focus();
    },
  };
}
