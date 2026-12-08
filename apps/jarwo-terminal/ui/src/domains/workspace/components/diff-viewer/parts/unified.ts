// Hunk and Inline: one column, a removed line above the line that replaced
// it. Hunk shows only the parts around the changes, each under its @@ line;
// Inline shows the whole file, with where the changes are along the right.
import { el } from "@shared/helpers/dom";
import { changeStarts, pieces } from "../../../model/diff-rows";
import type { Drawn } from "../context";
import { fold, unifiedLine } from "./line";

/** Past this many lines Inline stops (a generated file, a lock file). */
const MAX_LINES = 4000;

export function hunkView(d: Drawn): HTMLElement {
  const root = el("div", "dv-hunks");
  const all = pieces(d.lines);
  all.forEach((p, i) => {
    if (!p.hunk) {
      // Only the runs between two hunks: the file's top and end say nothing.
      if (i > 0 && i < all.length - 1) root.append(fold(p.to - p.from, null, "between"));
      return;
    }
    const card = el("section", "dv-card");
    const head = el("div", "dv-hunk");
    head.append(el("span", "h", p.hunk.head), el("span", "n no-i18n", `+${p.hunk.add} −${p.hunk.del}`));
    const body = el("div", "dv-uni");
    for (const l of d.lines.slice(p.from, p.to)) body.append(unifiedLine(l, d));
    card.append(head, body);
    root.append(card);
  });
  return root;
}

export function inlineView(d: Drawn, jump: (change: number) => void): HTMLElement {
  const root = el("div", "dv-inline");
  const body = el("div", "dv-uni");
  for (const l of d.lines.slice(0, MAX_LINES)) body.append(unifiedLine(l, d));
  if (d.lines.length > MAX_LINES) body.append(el("div", "dv-more", `… ${d.lines.length - MAX_LINES} baris lagi`));
  // The changes along the right, where they are in the file.
  const map = el("div", "dv-map");
  const total = Math.max(d.lines.length, 1);
  changeStarts(d.lines).forEach((start, i) => {
    let end = start;
    while (end < d.lines.length && d.lines[end].kind !== "same") end++;
    const kinds = new Set(d.lines.slice(start, end).map((l) => l.kind));
    const mark = el("button", `dv-mark ${kinds.has("add") ? (kinds.has("del") ? "mod" : "add") : "del"}`);
    mark.type = "button";
    mark.title = `Perubahan ${i + 1}`;
    mark.style.top = `${(start / total) * 100}%`;
    mark.style.height = `max(3px, ${((end - start) / total) * 100}%)`;
    mark.addEventListener("click", () => jump(i));
    map.append(mark);
  });
  root.append(body, map);
  return root;
}
