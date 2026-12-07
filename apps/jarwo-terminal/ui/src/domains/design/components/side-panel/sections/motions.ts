// The side list's Motions (mockup kanvas-motion-keyframe.png, B): the design's own motions with
// how many layers use them, then the built-ins. A click opens one on the timeline; a built-in is
// copied first, as keyframes of its own.
import type { DrawCanvas } from "../../canvas/canvas";
import type { MotionTimeline } from "../../timeline/timeline";
import { BUILTIN_KINDS, builtinMotion, builtinName, freeMotionName, motionLayers, motionUses, upsertMotion, type Motion } from "../../../model/motion/motion";
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n/index";

interface MotionSideHost {
  canvas: DrawCanvas;
  timeline?: MotionTimeline;
  fold(key: string, title: string, note: string, folded: boolean, byDefault?: boolean, extra?: HTMLElement): HTMLElement;
  isFolded(key: string, byDefault?: boolean): boolean;
}

/** A small picture of what moves: dots placed by the motion's first properties. */
function thumb(m: Motion): HTMLElement {
  const t = el("span", "dws-mthumb");
  const props = new Set(m.tracks.map((x) => x.prop));
  const a = el("i");
  const b = el("i", "faint");
  if (props.has("x")) t.append(a, b);
  else {
    if (props.has("y")) a.classList.add("up");
    if (props.has("scale")) a.classList.add("big");
    t.append(a);
  }
  return t;
}

function adopt(h: MotionSideHost, m: Motion): void {
  const c = h.canvas;
  c.remember();
  upsertMotion(c.doc, m);
  // A layer picked gets it straight away.
  const n = c.node();
  if (n && !n.motion) {
    n.animate = undefined;
    n.motion = { name: m.name };
  }
  c.commit();
  h.timeline?.open(m.name);
}

export function motionRows(h: MotionSideHost): HTMLElement[] {
  const c = h.canvas;
  const doc = c.doc;
  const list = doc.motions ?? [];
  const uses = motionUses(doc);
  const out: HTMLElement[] = [];
  const add = el("button", "dwp-a", "+");
  add.type = "button";
  add.setAttribute("aria-label", "New motion");
  add.title = "New motion (on the selected layer)";
  add.addEventListener("click", (e) => {
    e.stopPropagation();
    adopt(h, { name: freeMotionName(doc, "Motion"), ms: 600, tracks: [{ prop: "y", keys: [{ at: 0, v: 24 }, { at: 100, v: 0, ease: "snappy" }] }, { prop: "opacity", keys: [{ at: 0, v: 0 }, { at: 100, v: 1 }] }] });
  });
  const shut = h.isFolded("motions");
  const unused = list.filter((m) => !uses.get(m.name)).length;
  const head = el("div", "dws-head");
  head.append(h.fold("motions", "Motions", `${list.length}${unused ? ` · ${unused} unused` : ""}`, shut), add);
  out.push(head);
  if (!shut) {
    if (!list.length) out.push(el("p", "none", "None yet. + makes one for the selected layer; an agent can write them too."));
    for (const m of list) {
      const used = uses.get(m.name) ?? 0;
      const row = el("div", `dws-row dws-motion${h.timeline?.name === m.name ? " on" : ""}${used ? "" : " unused"}`);
      const open = el("button", "dws-mopen");
      open.type = "button";
      open.title = `${(m.ms / 1000).toFixed(1)} s${m.loop ? " loop" : ""} · ${m.tracks.length} properties · click to edit`;
      open.append(thumb(m), el("span", "dws-name", m.name), used ? el("span", "r", `${used}×`) : el("span", "dws-tag", "unused"));
      open.addEventListener("click", () => h.timeline?.open(m.name));
      const del = el("button", "dws-mdel", "×");
      del.type = "button";
      del.setAttribute("aria-label", `Delete ${m.name}`);
      del.addEventListener("click", () => {
        if (used && !window.confirm(t(`Delete "${m.name}"? ${used} layer${used > 1 ? "s stop" : " stops"} moving (Ctrl+Z undoes it).`))) return;
        c.remember();
        for (const n of motionLayers(doc, m.name)) n.motion = undefined;
        doc.motions = list.filter((x) => x !== m);
        if (h.timeline?.name === m.name) h.timeline.close();
        c.commit();
      });
      row.append(open, del);
      out.push(row);
    }
  }
  // The built-ins: today's presets; a click copies one to edit.
  const bshut = h.isFolded("motions-builtin", true);
  out.push(h.fold("motions-builtin", "Built-in motions", bshut ? `${BUILTIN_KINDS.length} · click one to copy and edit` : String(BUILTIN_KINDS.length), bshut, true));
  if (!bshut) {
    for (const k of BUILTIN_KINDS) {
      const used = uses.get(`builtin:${k}`) ?? 0;
      const row = el("button", "dws-row dws-motion builtin");
      row.type = "button";
      row.title = "Copy as keyframes and edit";
      const m = builtinMotion(k);
      row.append(thumb(m), el("span", "dws-name", builtinName(k)), el("span", "r", used ? `${used}×` : ""));
      row.addEventListener("click", () => adopt(h, builtinMotion(k, freeMotionName(doc, `${builtinName(k)} copy`))));
      out.push(row);
    }
  }
  return out;
}
