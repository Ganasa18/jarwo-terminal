// The timeline's ruler (it scrubs) and its rows: a group per layer it moves,
// a row per property with a diamond per keyframe. A diamond drags; a double
// click on a lane adds one.
import { el } from "@shared/helpers/dom";
import type { DrawNode } from "../../../model/document";
import { PROP_LABEL, PROP_UNIT, tracksFor, valueAt, type Motion, type MotionTrack } from "../../../model/motion/motion";
import type { TimelineCtx } from "../context";

export function timelineRuler(tl: TimelineCtx, m: Motion): HTMLElement {
  const ruler = el("div", "dwt-ruler");
  const step = m.ms <= 1500 ? 100 : m.ms <= 4000 ? 500 : m.ms <= 20000 ? 1000 : 5000;
  for (let t = 0; t <= m.ms + 1; t += step) {
    const tick = el("span", "", step < 1000 ? (t / 1000).toFixed(1) : String(t / 1000));
    tick.style.left = `${(t / m.ms) * 100}%`;
    ruler.append(tick);
  }
  ruler.addEventListener("pointerdown", (e) => {
    const r = ruler.getBoundingClientRect();
    tl.startDrag({ scrub: r }, e.pointerId);
    tl.scrub(((e.clientX - r.left) / r.width) * m.ms);
  });
  const rulerRow = el("div", "dwt-rrow");
  rulerRow.append(el("span", ""), ruler);
  return rulerRow;
}

export function timelineGrid(tl: TimelineCtx, m: Motion, layers: DrawNode[]): HTMLElement {
  const grid = el("div", "dwt-grid");
  const groups = [...new Set(m.tracks.map((t) => t.on ?? ""))];
  for (const on of groups) {
    // The layers this group moves, by their names (on="dots" moves the layer "Dots").
    const names = [...new Set(layers.filter((n) => { const ts = tracksFor(m, n); return ts.some((t) => (t.on ?? "") === on); }).map((n) => n.name))];
    const label = names.slice(0, 2).join(", ") || (on ? `${on} (no layer)` : "Layers using it");
    grid.append(el("div", "dwt-group", label), el("div", "dwt-glane"));
    m.tracks.forEach((t, ti) => {
      if ((t.on ?? "") !== on) return;
      grid.append(trackLabel(tl, t, ti), lane(tl, m, t, ti));
    });
  }
  if (!m.tracks.length) grid.append(el("div", "dwt-group", "No properties yet: + Property"), el("div", "dwt-glane"));
  return grid;
}

function trackLabel(tl: TimelineCtx, t: MotionTrack, ti: number): HTMLElement {
  const row = el("div", `dwt-label${ti === tl.track ? " on" : ""}`);
  row.append(el("span", "", PROP_LABEL[t.prop]), el("em", "", PROP_UNIT[t.prop]));
  const x = el("button", "dwt-x", "×");
  x.type = "button";
  x.setAttribute("aria-label", `Remove ${PROP_LABEL[t.prop]}`);
  x.addEventListener("click", () => tl.edit((mm) => {
    mm.tracks.splice(ti, 1);
    tl.track = -1;
    tl.key = -1;
  }));
  row.append(x);
  return row;
}

function lane(tl: TimelineCtx, m: Motion, t: MotionTrack, ti: number): HTMLElement {
  const lane = el("div", "dwt-lane");
  // Stretches between keyframes: blue where the value changes.
  for (let i = 1; i < t.keys.length; i++) {
    const a = t.keys[i - 1], b = t.keys[i];
    const seg = el("i", `dwt-span${a.v !== b.v ? " mv" : ""}`);
    seg.style.left = `${a.at}%`;
    seg.style.width = `${b.at - a.at}%`;
    lane.append(seg);
  }
  t.keys.forEach((k, ki) => {
    const d = el("button", `dwt-key${ti === tl.track && ki === tl.key ? " on" : ""}${t.prop === "active" || (k.ease ?? t.ease) === "hold" ? " hold" : ""}`);
    d.type = "button";
    d.style.left = `${k.at}%`;
    d.title = `${PROP_LABEL[t.prop]} ${k.v} at ${((m.ms * k.at) / 100000).toFixed(2)} s`;
    d.setAttribute("aria-label", d.title);
    d.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      tl.root.focus();
      tl.track = ti;
      tl.key = ki;
      tl.startDrag({ track: ti, key: ki, lane: lane.getBoundingClientRect(), moved: false }, e.pointerId);
      tl.canvas.remember();
      tl.pick(ti, ki);
    });
    lane.append(d);
  });
  lane.addEventListener("pointerdown", (e) => {
    const r = lane.getBoundingClientRect();
    tl.root.focus();
    tl.scrub(((e.clientX - r.left) / r.width) * m.ms);
  });
  lane.addEventListener("dblclick", (e) => {
    const r = lane.getBoundingClientRect();
    const at = Math.round(((e.clientX - r.left) / r.width) * 1000) / 10;
    tl.edit((mm) => {
      const tt = mm.tracks[ti];
      const v = valueAt(tt, at);
      tt.keys.push({ at, v: typeof v === "number" ? Math.round(v * 100) / 100 : v });
      tt.keys.sort((a, b) => a.at - b.at);
      tl.track = ti;
      tl.key = tt.keys.findIndex((k) => k.at === at);
    });
    tl.changed();
  });
  return lane;
}
