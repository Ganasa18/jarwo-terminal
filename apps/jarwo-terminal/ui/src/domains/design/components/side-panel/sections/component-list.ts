// The Components tab: the components by family (look-alikes marked, merged on
// request), each with a small picture; then the motions and the variables.
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n/index";
import { sideSection } from "@shared/ui/molecules/side-list/side-list";
import { usage } from "../../../model/components";
import type { Component, DrawNode } from "../../../model/document";
import { families, mergeComponents } from "../../../model/side-groups";
import { pictureOf } from "../../../render/picture";
import { addInstance } from "../../design-page/actions";
import type { SideCtx } from "../context";
import { chips, foldHeading, searchBox } from "./controls";
import { motionRows } from "./motions";

export const DRAG_TYPE = "application/x-jarwo-component";

/** The design's motions, between components and variables. */
function motions(ctx: SideCtx): HTMLElement[] {
  return motionRows({ canvas: ctx.canvas, timeline: ctx.timeline(), fold: (...a) => foldHeading(ctx, ...a), isFolded: (k, d) => ctx.folds.isFolded(k, d) });
}

export function componentList(ctx: SideCtx): HTMLElement[] {
  const c = ctx.canvas;
  const ui = ctx.ui;
  const all = c.doc.components ?? [];
  const uses = usage(c.doc);
  const word = ui.filter.toLowerCase();
  const out: HTMLElement[] = [];
  if (all.length > 6) out.push(searchBox(ctx, "Find a component…"));
  if (!all.length) {
    out.push(sideSection("In this document · 0"), el("p", "none", "None yet. Select a frame and press Ctrl+Alt+K, or ask an agent."));
    return [...out, ...motions(ctx), ...tokenRows(ctx)];
  }
  // By family, redundant ones marked (mockup kanvas-sidebar-rapi.png).
  const { groups, others } = families(all, uses);
  const alike = groups.reduce((n, g) => n + g.members.filter((m) => m.alike).length, 0);
  const unused = all.filter((k) => !(uses.get(k.id) ?? 0)).length;
  out.push(chips<"all" | "alike" | "unused">([["all", `All ${all.length}`], ...(alike ? [["alike", `Similar ${alike}`, true] as ["alike", string, boolean]] : []), ...(unused ? [["unused", `Unused ${unused}`] as ["unused", string]] : [])], ui.compView, (v) => {
    ui.compView = v;
    ctx.changed();
  }));
  for (const f of others ? [...groups, others] : groups) {
    const members = f.members.filter((m) => m.c.name.toLowerCase().includes(word) && (ui.compView === "all" || (ui.compView === "alike" ? m.alike : !m.uses)));
    if (!members.length) continue;
    const key = `family:${f.name}`;
    const shut = ctx.folds.isFolded(key);
    const tag = f.alike ? el("span", "dws-tag am", "look alike") : undefined;
    out.push(foldHeading(ctx, key, f.name, f === others ? members.map((m) => m.c.name).slice(0, 4).join(" · ") : String(members.length), shut, false, tag));
    if (shut) continue;
    for (const m of members) out.push(compRow(ctx, m.c, m.uses));
    // Look-alikes: one kept (the most used), every use of the others pointed at it.
    const twins = f.members.filter((m) => m.alike);
    if (twins.length > 1 && ui.compView !== "unused") {
      const keep = twins[0].c;
      const merge = el("button", "dws-merge", `Merge into "${keep.name}"…`);
      merge.type = "button";
      merge.addEventListener("click", () => {
        const drop = twins.slice(1).map((x) => x.c);
        if (!window.confirm(t(`Merge ${drop.map((d) => `"${d.name}"`).join(", ")} into "${keep.name}"? Their uses become "${keep.name}" and they are removed (Ctrl+Z undoes it).`))) return;
        c.remember();
        mergeComponents(c.doc, keep.id, drop.map((d) => d.id));
        c.commit();
      });
      out.push(merge);
    }
  }
  out.push(...motions(ctx), ...tokenRows(ctx));
  return out;
}

/** One component, compact: a small picture, its name, how often it is used. */
function compRow(ctx: SideCtx, k: Component, used: number): HTMLElement {
  const c = ctx.canvas;
  const row = el("button", `dws-comp dws-row${c.scope === k.id ? " on" : ""}${used ? "" : " unused"}`);
  row.type = "button";
  row.draggable = true;
  row.title = "Click or drag to use · double-click to edit";
  const thumb = el("span", "dws-thumb");
  picture(ctx, k.id, k.root, thumb);
  const variants = (k.props ?? []).filter((p) => p.type === "variant").reduce((n, p) => n + Object.keys(p.variants ?? {}).length, 0);
  row.append(thumb, el("span", "dws-name", k.name), used ? el("span", "r", `${variants ? `${variants} var · ` : ""}${used}×`) : el("span", "dws-tag", "unused"));
  // A second click of a double click must not place one more.
  let waiting = 0;
  row.addEventListener("click", () => {
    window.clearTimeout(waiting);
    waiting = window.setTimeout(() => addInstance(c, k.id), 220);
  });
  row.addEventListener("dblclick", () => {
    window.clearTimeout(waiting);
    c.openComponent(k.id);
  });
  row.addEventListener("dragstart", (e) => {
    e.dataTransfer?.setData(DRAG_TYPE, k.id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
  });
  return row;
}

function picture(ctx: SideCtx, id: string, root: DrawNode, into: HTMLElement): void {
  const doc = ctx.canvas.doc;
  const key = JSON.stringify([root, doc.components?.length, doc.tokens, doc.numbers, doc.styles]);
  const show = (url: string) => {
    const img = el("img");
    img.src = url;
    img.alt = "";
    img.draggable = false;
    into.replaceChildren(img);
  };
  const have = ctx.pictures.get(id);
  if (have) show(have.url);
  if (have?.key === key) return;
  void pictureOf(doc, { ...root, x: 0, y: 0 }, 160).then((url) => {
    ctx.pictures.set(id, { key, url });
    show(url);
  }).catch(() => undefined);
}

function tokenRows(ctx: SideCtx): HTMLElement[] {
  const doc = ctx.canvas.doc;
  const out: HTMLElement[] = [sideSection("Variables")];
  const sw = el("div", "dws-swatches");
  for (const x of Object.values(doc.tokens ?? {}).slice(0, 14)) {
    const i = el("i");
    i.style.background = x.light ?? "#888";
    sw.append(i);
  }
  const counts = `${Object.keys(doc.tokens ?? {}).length} colours · ${Object.keys(doc.numbers ?? {}).length} numbers · ${Object.keys(doc.styles ?? {}).length} text styles`;
  const open = el("button", "btn dwp-btn", "Manage variables");
  open.type = "button";
  open.addEventListener("click", () => ctx.variables());
  out.push(sw, el("p", "none", counts), open);
  return out;
}
