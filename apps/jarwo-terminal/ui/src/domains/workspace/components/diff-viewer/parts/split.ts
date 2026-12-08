// Split: before on the left, after on the right, a removed line beside the
// line that replaced it (an empty, hatched cell where a side has none). The
// unchanged runs between the changes fold; a click shows them.
import { el } from "@shared/helpers/dom";
import { pieces, splitRows, type DiffLine } from "../../../model/diff-rows";
import type { Drawn } from "../context";
import { code, fold, num, row, sign } from "./line";

function cell(l: DiffLine | null, side: "old" | "new", d: Drawn): HTMLElement {
  const c = row("dv-s", l, d);
  if (l) c.append(num(side === "old" ? l.old : l.new), sign(l.kind === "same" ? null : l), code(l));
  return c;
}

export function splitView(d: Drawn, labels: [string, string], open: Set<number>, expand: (from: number) => void): HTMLElement {
  const root = el("div", "dv-split");
  const cols = el("div", "dv-cols");
  cols.append(el("span", "", labels[0]), el("span", "", labels[1]));
  const grid = el("div", "dv-grid");
  for (const p of pieces(d.lines)) {
    const part = d.lines.slice(p.from, p.to);
    if (!p.hunk && !open.has(p.from)) {
      grid.append(fold(part.length, () => expand(p.from), "wide"));
      continue;
    }
    if (p.hunk) grid.append(el("div", "dv-hunk wide", p.hunk.head));
    for (const r of splitRows(part)) grid.append(cell(r.left, "old", d), cell(r.right, "new", d));
  }
  root.append(cols, grid);
  return root;
}
