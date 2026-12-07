// The timeline's header: play, the motion's name, its length, loop or once,
// the playhead's time, where it is used, add a property, done.
import { el } from "@shared/helpers/dom";
import { MOTION_PROPS, PROP_LABEL, PROP_REST, motionLayers, type Motion, type MotionProp } from "../../../model/motion/motion";
import type { DrawNode } from "../../../model/document";
import type { TimelineCtx } from "../context";

const PLAY = "M7 4l13 8-13 8z";
const PAUSE = "M7 4h4v16H7zM14 4h4v16h-4z";

function svgIcon(d: string): SVGSVGElement {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", d);
  s.append(p);
  return s;
}

export function timelineHeader(tl: TimelineCtx, m: Motion, layers: DrawNode[]): HTMLElement {
  const top = el("div", "dwt-top");
  const play = el("button", "dwt-play");
  play.type = "button";
  play.setAttribute("aria-label", tl.isPlaying ? "Pause" : "Play");
  play.append(svgIcon(tl.isPlaying ? PAUSE : PLAY));
  play.addEventListener("click", () => (tl.isPlaying ? tl.scrub(tl.time) : tl.play()));
  const name = el("input", "dwt-name");
  name.value = m.name;
  name.setAttribute("aria-label", "Motion name");
  name.addEventListener("keydown", (e) => e.stopPropagation());
  name.addEventListener("change", () => {
    const next = name.value.trim();
    if (!next || next === m.name || tl.canvas.doc.motions?.some((x) => x.name === next)) return void (name.value = m.name);
    const old = m.name;
    tl.edit((mm) => {
      mm.name = next;
      for (const n of motionLayers(tl.canvas.doc, old)) n.motion = { ...n.motion!, name: next };
      tl.name = next;
    }, false);
  });
  const secs = el("input", "dwt-secs");
  secs.value = String(Math.round(m.ms / 100) / 10);
  secs.setAttribute("aria-label", "Length in seconds");
  secs.addEventListener("keydown", (e) => e.stopPropagation());
  secs.addEventListener("change", () => {
    const v = Number(secs.value);
    if (Number.isFinite(v) && v >= 0.05 && v <= 120) tl.edit((mm) => (mm.ms = Math.round(v * 1000)));
    else secs.value = String(m.ms / 1000);
  });
  const loop = el("div", "dwt-seg");
  for (const [v, label] of [[true, "Loop"], [false, "Once"]] as const) {
    const b = el("button", !!m.loop === v ? "on" : "", label);
    b.type = "button";
    b.addEventListener("click", () => tl.edit((mm) => (mm.loop = v || undefined), false));
    loop.append(b);
  }
  const add = el("select", "dwt-add");
  add.setAttribute("aria-label", "Add a property");
  const ons = [...new Set(layers.map((n) => n.name))];
  const first = el("option", "", "+ Property");
  first.value = "";
  add.append(first);
  for (const p of MOTION_PROPS) {
    for (const on of ons.length > 1 ? [undefined, ...ons] : [undefined]) {
      if (m.tracks.some((t) => t.prop === p && t.on === on)) continue;
      const o = el("option", "", `${PROP_LABEL[p]}${on ? ` · ${on}` : ""}`);
      o.value = JSON.stringify([p, on ?? ""]);
      add.append(o);
    }
  }
  add.addEventListener("change", () => {
    if (!add.value) return;
    const [p, on] = JSON.parse(add.value) as [MotionProp, string];
    tl.edit((mm) => {
      const rest = p === "fill" ? (layers[0]?.fill ?? PROP_REST.fill) : PROP_REST[p];
      mm.tracks.push({ prop: p, ...(on ? { on } : {}), keys: [{ at: 0, v: rest }, { at: 100, v: rest }] });
      tl.track = mm.tracks.length - 1;
      tl.key = 0;
    });
    tl.changed();
  });
  const done = el("button", "dwt-done", "Done");
  done.type = "button";
  done.addEventListener("click", () => tl.close());
  const used = el("span", "dwt-used", layers.length ? `used on ${[...new Set(layers.map((n) => n.name))].slice(0, 4).join(", ")}` : "not used yet: pick it in the Inspector");
  top.append(play, name, secs, el("span", "dwt-unit", "s"), loop, el("span", "dwt-time", "0.0 s"), used, el("span", "dwt-gap"), add, done);
  return top;
}
