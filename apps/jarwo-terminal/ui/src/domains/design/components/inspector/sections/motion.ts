// The Inspector's motion sections (mockup kanvas-motion-keyframe.png, A right): which motion a
// layer uses and how it plays; while the timeline is open, the keyframe picked there (value, time,
// the curve it arrives with) and the carousel helper.
import { button, num, pair, section, select } from "../fields/fields";
import type { DrawCanvas } from "../../canvas/canvas";
import type { DrawNode } from "../../../model/document";
import type { MotionTimeline } from "../../timeline/timeline";
import { LOOP, type AnimKind } from "../../../model/motion/anim";
import { BUILTIN_KINDS, EASE_CURVE, MOTION_EASES, PROP_LABEL, builtinMotion, builtinName, carouselShape, freeMotionName, rebuildCarousel, upsertMotion, type Motion, type MotionEase, type MotionStart } from "../../../model/motion/motion";
import { el } from "@shared/helpers/dom";

export interface MotionHost {
  change(run: () => void): void;
  canvas: DrawCanvas;
  timeline?: MotionTimeline;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** A new motion for a layer: it comes up and in; the owner shapes it on the timeline. */
function newMotion(h: MotionHost, n: DrawNode): void {
  const doc = h.canvas.doc;
  const name = freeMotionName(doc, "Motion");
  h.change(() => {
    upsertMotion(doc, { name, ms: 600, tracks: [{ prop: "y", keys: [{ at: 0, v: 24 }, { at: 100, v: 0, ease: "snappy" }] }, { prop: "opacity", keys: [{ at: 0, v: 0 }, { at: 100, v: 1 }] }] });
    n.animate = undefined;
    n.motion = { name };
  });
  h.timeline?.open(name);
}

/** A built-in as keyframes of its own, on this layer, opened on the timeline. */
function editAsKeyframes(h: MotionHost, kind: AnimKind, n?: DrawNode): void {
  const doc = h.canvas.doc;
  const m = builtinMotion(kind, freeMotionName(doc, `${builtinName(kind)} copy`));
  h.change(() => {
    upsertMotion(doc, m);
    if (n) {
      n.animate = undefined;
      n.motion = { name: m.name };
    }
  });
  h.timeline?.open(m.name);
}

/** Motion: which one, and how it plays here. */
function useSection(h: MotionHost, n: DrawNode, shown: DrawNode): HTMLElement {
  const doc = h.canvas.doc;
  const current = shown.motion?.name ? `m:${shown.motion.name}` : shown.animate ? `b:${shown.animate.kind}` : "none";
  const options: [string, string][] = [["none", "No motion"], ...(doc.motions ?? []).map((m): [string, string] => [`m:${m.name}`, m.name]), ...BUILTIN_KINDS.map((k): [string, string] => [`b:${k}`, `${builtinName(k)} · built-in`]), ["new", "New motion…"]];
  if (shown.motion?.name && !doc.motions?.some((m) => m.name === shown.motion!.name)) options.splice(1, 0, [current, `${shown.motion.name} (missing)`]);
  const uses = select(options, current, (v) => {
    if (v === "new") return newMotion(h, n);
    h.change(() => {
      if (v === "none") {
        n.motion = undefined;
        n.animate = undefined;
      } else if (v.startsWith("m:")) {
        n.animate = undefined;
        n.motion = { ...(n.motion ?? {}), name: v.slice(2) };
      } else {
        const kind = v.slice(2) as AnimKind;
        n.motion = undefined;
        n.animate = { ...(shown.animate ?? {}), kind, ms: shown.animate?.ms || ((LOOP as readonly string[]).includes(kind) ? 2400 : 450) };
      }
    });
  });
  const rows: HTMLElement[] = [uses];
  if (shown.animate && !shown.motion) {
    const a = shown.animate;
    rows.push(pair(
      num("ms", a.ms, "animMs", (v) => h.change(() => (n.animate = { ...a, ms: Math.max(50, v) }))),
      num("Delay", a.delay ?? 0, "animDelay", (v) => h.change(() => (n.animate = { ...a, delay: Math.max(0, v) || undefined }))),
    ));
    rows.push(pair(
      button("Preview", () => h.canvas.previewMotion((a.delay ?? 0) + a.ms * ((LOOP as readonly string[]).includes(a.kind) ? 2 : 1))),
      button("Edit as keyframes", () => editAsKeyframes(h, a.kind, n)),
    ));
  }
  const use = shown.motion;
  if (use?.name) {
    const m = doc.motions?.find((x) => x.name === use.name);
    rows.push(pair(
      select([["default", m?.loop ? "Plays: loop" : "Plays: once"], ["loop", "Loop"], ["once", "Once"]], use.plays ?? "default", (v) => h.change(() => (n.motion = { ...use, plays: v === "default" ? undefined : v }))),
      select([["load", "Starts on load"], ["view", "Starts in view"], ["scroll", "Follows scroll"]], use.start ?? "load", (v) => h.change(() => (n.motion = { ...use, start: v === "load" ? undefined : (v as MotionStart) }))),
    ));
    rows.push(pair(
      num("Delay", use.delay ?? 0, "motionDelay", (v) => h.change(() => (n.motion = { ...use, delay: Math.max(0, v) || undefined }))),
      m ? button(h.timeline?.name === m.name ? "Timeline open" : "Edit timeline", () => h.timeline?.open(m.name)) : el("span"),
    ));
    if (m && !h.timeline?.isOpen) rows.push(button("Preview", () => h.canvas.previewMotion((use.delay ?? 0) + m.ms * (m.loop ? 2 : 1))));
    if (use.start === "scroll") rows.push(el("p", "dwp-note", "Follows the page scroll in exported pages (parallax); on the canvas it plays by time."));
  }
  const summary = use?.name ?? (shown.animate ? builtinName(shown.animate.kind) : "None");
  return section("Motion", rows, undefined, summary);
}

/** The curve a keyframe arrives with, drawn small. */
function curve(e: MotionEase): HTMLElement {
  const box = el("div", "dwp-curve");
  const c = EASE_CURVE[e];
  const [w, hgt, pad] = [240, 110, 18];
  const x = (v: number) => pad + v * (w - pad * 2);
  const y = (v: number) => hgt - pad - v * (hgt - pad * 2);
  const path = c ? `M${x(0)} ${y(0)} C ${x(c[0])} ${y(c[1])} ${x(c[2])} ${y(c[3])} ${x(1)} ${y(1)}` : `M${x(0)} ${y(0)} H${x(1)} V${y(1)}`;
  const handles = c ? `<path d="M${x(0)} ${y(0)} L${x(c[0])} ${y(c[1])}M${x(1)} ${y(1)} L${x(c[2])} ${y(c[3])}" class="h"/><circle cx="${x(c[0])}" cy="${y(c[1])}" r="4"/><circle cx="${x(c[2])}" cy="${y(c[3])}" r="4"/>` : "";
  box.innerHTML = `<svg viewBox="0 0 ${w} ${hgt}" aria-hidden="true"><path d="${path}" class="c"/>${handles}</svg>`;
  return box;
}

/** The keyframe picked on the timeline. */
function keySection(tl: MotionTimeline): HTMLElement | null {
  const s = tl.selected();
  if (!s) return null;
  const { m, t } = s;
  const k = t.keys[s.k];
  const edit = (run: (mm: Motion) => void) => tl.edit(run);
  let value: HTMLElement;
  if (typeof k.v === "string") {
    const input = el("input", "vin");
    input.value = k.v;
    input.addEventListener("keydown", (e) => e.stopPropagation());
    input.addEventListener("change", () => edit((mm) => (mm.tracks[tl.track].keys[tl.key].v = input.value.trim() || String(k.v))));
    value = input;
  } else value = num("Value", k.v, "keyV", (v) => edit((mm) => (mm.tracks[tl.track].keys[tl.key].v = t.prop === "active" ? Math.max(1, Math.round(v)) : v)));
  const at = num("At s", Math.round((m.ms * k.at) / 1000) / 100, "keyAt", (v) => edit((mm) => {
    const tt = mm.tracks[tl.track];
    const key = tt.keys[tl.key];
    key.at = Math.min(100, Math.max(0, Math.round(((v * 1000) / mm.ms) * 10000) / 100));
    tt.keys.sort((a, b) => a.at - b.at);
    tl.key = tt.keys.indexOf(key);
  }));
  const ease: MotionEase = k.ease ?? t.ease ?? "smooth";
  const pills = el("div", "dwp-pills");
  for (const e of MOTION_EASES) {
    const b = el("button", e === ease ? "on" : "", cap(e));
    b.type = "button";
    b.addEventListener("click", () => edit((mm) => (mm.tracks[tl.track].keys[tl.key].ease = e)));
    pills.append(b);
  }
  const first = s.k === 0;
  return section("Keyframe", [pair(value, at), ...(first ? [el("p", "dwp-note", "The first keyframe: where it starts.")] : [curve(ease), pills])], undefined, `${PROP_LABEL[t.prop]} at ${Math.round(k.at)}%`);
}

/** The carousel helper: slides, how long each stays, how long it moves, the dots. */
function carouselSection(h: MotionHost, tl: MotionTimeline, n: DrawNode | null): HTMLElement | null {
  const m = tl.motion;
  if (!m) return null;
  const doc = h.canvas.doc;
  const shape = carouselShape(doc, m);
  const c = m.carousel;
  if (!c && !(n && (n.children?.length ?? 0) >= 2 && n.motion?.name === m.name)) return null;
  const rebuild = (run: (cc: NonNullable<Motion["carousel"]>) => void) => tl.edit((mm) => {
    mm.carousel ??= { hold: 2500, move: 500 };
    run(mm.carousel);
    mm.carousel.auto = true;
    mm.loop = true;
    rebuildCarousel(doc, mm);
  }, false);
  if (!c) return section("Carousel helper", [el("p", "dwp-note", `${n!.children!.length} children: make this motion slide through them, one at a time.`), button("Make carousel", () => rebuild(() => undefined))]);
  const dots = select([["dots", "Dots: layer named dots"], ...[...new Set((doc.screens.flatMap((s) => s.children ?? []).map((x) => x.name)))].filter((x) => x.toLowerCase() !== "dots").slice(0, 20).map((x): [string, string] => [x, `Dots: ${x}`])], c.dots ?? "dots", (v) => rebuild((cc) => (cc.dots = v === "dots" ? undefined : v)));
  return section("Carousel helper", [
    pair(num("Slides", c.slides ?? shape?.slides ?? 3, "carSlides", (v) => rebuild((cc) => (cc.slides = Math.max(2, Math.min(12, Math.round(v)))))), num("Step px", c.step ?? shape?.step ?? 300, "carStep", (v) => rebuild((cc) => (cc.step = Math.max(0, v))))),
    pair(num("Hold s", c.hold / 1000, "carHold", (v) => rebuild((cc) => (cc.hold = Math.max(100, Math.round(v * 1000))))), num("Move s", c.move / 1000, "carMove", (v) => rebuild((cc) => (cc.move = Math.max(100, Math.round(v * 1000)))))),
    dots,
    el("p", "dwp-note", c.auto ? "The keyframes follow the slides' width and count." : "Keyframes edited by hand; Rebuild writes them again from these settings."),
    button("Rebuild keyframes", () => rebuild(() => undefined)),
  ], undefined, `${c.slides ?? shape?.slides ?? "?"} slides`);
}

/** With a layer: its motion, then the timeline's keyframe and helper; without: only those. */
export function motionSections(h: MotionHost, n: DrawNode | null, shown: DrawNode | null): HTMLElement[] {
  const out = n && shown ? [useSection(h, n, shown)] : [];
  const tl = h.timeline;
  if (tl?.isOpen) {
    const key = keySection(tl);
    if (key) out.push(key);
    const car = carouselSection(h, tl, n);
    if (car) out.push(car);
  }
  return out;
}
