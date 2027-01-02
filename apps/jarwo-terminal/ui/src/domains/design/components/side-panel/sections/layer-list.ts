// The Layers tab, as in Figma: who is working where, then the screens of the
// page shown (copies under what they copy), the open screen's layers nested
// under its row; in a component, its layers.
import { el } from "@shared/helpers/dom";
import { sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { pageOf, type DrawNode } from "../../../model/document";
import { screenGroups } from "../../../model/side-groups";
import { referenceNodes } from "../../../references/refs";
import { selectReferences } from "../../references/refs-panel";
import type { SideCtx } from "../context";
import { boxesOf, hasBoxes, isFree, isRound } from "../../../model/boxes";
import { chips, refFlag, searchBox } from "./controls";

const LIST_MAX = 300;

/** Who is working, and where: a click goes there. */
export function agentRows(ctx: SideCtx): HTMLElement[] {
  const c = ctx.canvas;
  const list = c.working();
  if (!list.length) return [];
  const out: HTMLElement[] = [sideSection("Agents working")];
  for (const a of list) {
    const s = c.doc.screens.find((x) => x.id === a.screen);
    const r = el("button", "vrow dws-agent");
    r.type = "button";
    const dot = el("i");
    dot.style.background = a.color;
    r.append(dot, el("span", "l", `${a.name} · ${s?.name ?? ""}`), el("span", "r", String(a.left)));
    r.addEventListener("click", () => c.focus(a.screen));
    out.push(r);
  }
  return out;
}

export function layerList(ctx: SideCtx): HTMLElement[] {
  const c = ctx.canvas;
  const ui = ctx.ui;
  // The pages are listed above: only the page shown.
  const screens = c.doc.screens.filter((s) => pageOf(c.doc, s) === c.page);
  const word = ui.filter.toLowerCase();
  const found = screens.filter((s) => s.name.toLowerCase().includes(word));
  // Only the boxes are shown: the boxes of every screen, to compare them.
  const laid = c.scope ? [] : screens.filter((s) => hasBoxes(s) && (s.waiting || c.step === "boxes"));
  const boxesOnly = laid.length > 0 && laid.length === screens.length;
  const out: HTMLElement[] = [sideSection(c.scope ? "Component layers" : boxesOnly ? "Boxes on each screen" : "Layers")];
  if (c.scope) {
    const comp = c.doc.components?.find((x) => x.id === c.scope)?.root;
    return comp ? [...out, layerTree(ctx, comp, 0)] : out;
  }
  if (screens.length > 8) out.push(searchBox(ctx, "Find a screen"));
  const refs = referenceNodes(c.doc).length;
  if (refs) {
    const r = sideRow("References", String(refs), false, () => selectReferences(c));
    r.classList.add("dws-refs");
    r.title = "Select every reference and go to them";
    out.push(r);
  }
  // Copies under what they copy (mockup kanvas-sidebar-rapi.png).
  const current = c.currentScreen();
  const copies = screenGroups(screens).reduce((n, g) => n + g.copies.length, 0);
  if (copies) out.push(chips<"all" | "copies">([["all", `All ${screens.length}`], ["copies", `Copies ${copies}`, true]], ui.screenView, (v) => {
    ui.screenView = v;
    ctx.changed();
  }));
  let shown = 0;
  const row = (s: DrawNode, copy: boolean) => {
    const r = sideRow(s.name, copy ? el("span", "dws-tag am", "copy") : `${s.w}×${s.h}`, current?.id === s.id, () => {
      c.select(s.id);
      c.focus(s.id);
    });
    r.querySelector(".l")?.setAttribute("data-no-i18n", "");
    r.classList.add(copy ? "dws-in2" : "dws-scr");
    if (s.ref) r.prepend(refFlag(ctx, s));
    shown++;
    return r;
  };
  for (const g of screenGroups(found)) {
    if (shown >= LIST_MAX) break;
    // Copies only: just the copies, to delete or keep.
    if (ui.screenView === "all") out.push(row(g.screen, false));
    if (ui.screenView === "all" && (g.screen.id === current?.id || laid.includes(g.screen))) out.push(layerTree(ctx, g.screen, 1, laid.includes(g.screen)));
    for (const k of g.copies) {
      out.push(row(k, true));
      if (k.id === current?.id || laid.includes(k)) out.push(layerTree(ctx, k, 2, laid.includes(k)));
    }
  }
  if (found.length > LIST_MAX) out.push(el("p", "none", `${found.length - LIST_MAX} more: search for the name.`));
  if (!found.length) out.push(el("p", "none", word ? "No screen has that name." : "No screens on this page yet. Press F for the Frame tool."));
  return out;
}

/** A frame with layers in it folds (its arrow); what holds the selected layer stays open. `depth`: where its rows start;
 *  `boxes`: the layout only, not what is in it. */
function layerTree(ctx: SideCtx, root: DrawNode, depth: number, boxes = false): HTMLElement {
  const c = ctx.canvas;
  const folding = (n: DrawNode) => !boxes && (n.children?.length ?? 0) > 0;
  const open = new Set<string>();
  const mark = (list: DrawNode[], path: string[]): boolean => list.some((n) => (n.id === c.selected ? (path.forEach((id) => open.add(id)), true) : mark(n.children ?? [], [...path, n.id])));
  mark(root.children ?? [], []);
  const shut = (n: DrawNode) => folding(n) && !open.has(n.id) && ctx.folds.isFolded(`layer:${n.id}`);
  const tree = el("div", "dlayers");
  const add = (list: DrawNode[], depth: number) => {
    for (const n of list) {
      const r = el("div", `vrow lay${n.id === c.selected ? " on" : ""}${n.type === "instance" ? " inst" : ""}`);
      r.style.paddingLeft = `${depth * 12 + 4}px`;
      const closed = shut(n);
      const arrow = el("button", `dws-lay-fold${folding(n) ? "" : " none"}`, folding(n) ? (closed ? "▸" : "▾") : "");
      arrow.type = "button";
      if (folding(n)) {
        arrow.setAttribute("aria-label", `${closed ? "Expand" : "Collapse"} ${n.name}`);
        arrow.setAttribute("aria-expanded", String(!closed));
        arrow.addEventListener("click", (e) => {
          e.stopPropagation();
          ctx.folds.toggle(`layer:${n.id}`);
        });
      } else arrow.tabIndex = -1;
      const pickBtn = el("button", "dws-lay-name");
      pickBtn.type = "button";
      if (n.ref) pickBtn.append(refFlag(ctx, n));
      if (n.box) pickBtn.append(el("i", `dws-box${isFree(n) ? " free" : ""}${isRound(n) ? " round" : ""}`));
      pickBtn.append(el("span", "l", n.box ? n.name : `${glyph(n)} ${n.name}`));
      if (closed) pickBtn.append(el("span", "r", String(n.children!.length)));
      pickBtn.addEventListener("click", () => c.select(n.id));
      r.append(...(boxes ? [] : [arrow]), pickBtn);
      tree.append(r);
      if (!boxes && !closed && n.children?.length) add(n.children, depth + 1);
    }
  };
  add(boxes ? boxesOf(root) : root.children ?? [], depth);
  return tree;
}

function glyph(n: DrawNode): string {
  return n.type === "instance" ? "◆" : n.type === "star" ? "★" : n.type === "vector" ? "✎" : n.type === "polygon" ? "⬡" : n.type === "arrow" ? "→" : n.type === "frame" ? (n.layout ? (n.layout.dir === "row" ? "⇆" : n.layout.dir === "grid" ? "▦" : "⇅") : "▭") : n.type === "text" ? "T" : n.type === "ellipse" ? "◯" : n.type === "line" ? "╱" : "■";
}
