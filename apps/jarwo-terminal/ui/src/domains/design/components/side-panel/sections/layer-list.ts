// The Layers tab: who is working where, the screens by page (copies under
// what they copy), then the layers of the screen or component open.
import { el } from "@shared/helpers/dom";
import { sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { pageOf, walk, type DrawNode } from "../../../model/document";
import { screenGroups } from "../../../model/side-groups";
import { referenceNodes } from "../../../references/refs";
import { selectReferences } from "../../references/refs-panel";
import type { SideCtx } from "../context";
import { chips, foldHeading, refFlag, searchBox } from "./controls";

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
  const screens = c.doc.screens;
  const word = ui.filter.toLowerCase();
  const found = screens.filter((s) => s.name.toLowerCase().includes(word));
  const out: HTMLElement[] = [];
  if (screens.length > 8) out.push(searchBox(ctx, "Find a screen…"));
  const refs = referenceNodes(c.doc).length;
  if (refs) {
    const r = sideRow("References", String(refs), false, () => selectReferences(c));
    r.classList.add("dws-refs");
    r.title = "Select every reference and go to them";
    out.push(r);
  }
  // By page, copies under what they copy (mockup kanvas-sidebar-rapi.png).
  const current = c.currentScreen();
  const pages = c.doc.pages?.length ? c.doc.pages : ["Page 1"];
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
    r.classList.add(copy ? "dws-in2" : "dws-in");
    if (s.ref) r.prepend(refFlag(ctx, s));
    shown++;
    return r;
  };
  for (const page of pages) {
    const mine = found.filter((s) => pageOf(c.doc, s) === page);
    if (!mine.length) continue;
    const groups = screenGroups(mine);
    const nCopies = groups.reduce((n, g) => n + g.copies.length, 0);
    // The page being looked at is open; the others start folded.
    const byDefault = page !== c.page && !word;
    const shut = ctx.folds.isFolded(`page:${page}`, byDefault);
    out.push(foldHeading(ctx, `page:${page}`, page, `${mine.length}${nCopies ? ` · ${nCopies} ${nCopies === 1 ? "copy" : "copies"}` : ""}`, shut, byDefault));
    if (shut) continue;
    for (const g of groups) {
      if (shown >= LIST_MAX) break;
      // Copies only: just the copies, to delete or keep.
      if (ui.screenView === "all") out.push(row(g.screen, false));
      for (const k of g.copies) out.push(row(k, true));
    }
  }
  if (found.length > LIST_MAX) out.push(el("p", "none", `${found.length - LIST_MAX} more: search for the name.`));
  const root = c.scope ? c.doc.components?.find((x) => x.id === c.scope)?.root : current;
  if (!root) return out;
  out.push(...layerTree(ctx, root));
  return out;
}

/** A frame with layers in it folds (its arrow); what holds the selected layer stays open. */
function layerTree(ctx: SideCtx, root: DrawNode): HTMLElement[] {
  const c = ctx.canvas;
  const folding = (n: DrawNode) => (n.children?.length ?? 0) > 0;
  const open = new Set<string>();
  const mark = (list: DrawNode[], path: string[]): boolean => list.some((n) => (n.id === c.selected ? (path.forEach((id) => open.add(id)), true) : mark(n.children ?? [], [...path, n.id])));
  mark(root.children ?? [], []);
  const shut = (n: DrawNode) => folding(n) && !open.has(n.id) && ctx.folds.isFolded(`layer:${n.id}`);
  const all: DrawNode[] = [];
  walk(root.children ?? [], (n) => void (folding(n) && all.push(n)));
  const head = el("div", "dws-head");
  const anyOpen = all.some((n) => !shut(n));
  const toggleAll = el("button", "dws-lay-all", anyOpen ? "Collapse all" : "Expand all");
  toggleAll.type = "button";
  toggleAll.hidden = !all.length;
  toggleAll.addEventListener("click", () => ctx.folds.setFolds(all.map((n) => `layer:${n.id}`), anyOpen));
  head.append(sideSection(c.scope ? "Component layers" : `Layers · ${root.name}`), toggleAll);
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
      pickBtn.append(el("span", "l", `${glyph(n)} ${n.name}`));
      if (closed) pickBtn.append(el("span", "r", String(n.children!.length)));
      pickBtn.addEventListener("click", () => c.select(n.id));
      r.append(arrow, pickBtn);
      tree.append(r);
      if (!closed && n.children?.length) add(n.children, depth + 1);
    }
  };
  add(root.children ?? [], 0);
  return [head, tree];
}

function glyph(n: DrawNode): string {
  return n.type === "instance" ? "◆" : n.type === "star" ? "★" : n.type === "vector" ? "✎" : n.type === "polygon" ? "⬡" : n.type === "arrow" ? "→" : n.type === "frame" ? (n.layout ? (n.layout.dir === "row" ? "⇆" : n.layout.dir === "grid" ? "▦" : "⇅") : "▭") : n.type === "text" ? "T" : n.type === "ellipse" ? "◯" : n.type === "line" ? "╱" : "■";
}
