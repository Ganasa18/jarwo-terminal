// The motion timeline under the canvas (mockup kanvas-motion-keyframe.png, A): one motion at a
// time, a row per property grouped by the layer it moves, a diamond per keyframe. Drag a diamond
// to move it, double-click a row to add one, Delete removes the selected one; the ruler scrubs and
// the motion plays on the canvas while the timeline is open. The selected keyframe is edited in
// the Inspector (draw-props-motion.ts).
import type { DrawCanvas } from "./draw-canvas";
import { el } from "./dom";
import { MOTION_PROPS, PROP_LABEL, PROP_REST, PROP_UNIT, motionLayers, motionOf, tracksFor, valueAt, type Motion, type MotionProp, type MotionTrack } from "./draw-motion";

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

export interface TimelineHooks {
  /** The Inspector and the side list show what changed (a keyframe picked, the timeline closed). */
  changed(): void;
}

export class MotionTimeline {
  readonly root = el("div", "dwt");
  /** The motion open, its selected track and keyframe. */
  name = "";
  track = -1;
  key = -1;
  private playing = false;
  private t = 0;
  private started = 0;
  private frame = 0;
  private drag: { track: number; key: number; lane: DOMRect; moved: boolean } | { scrub: DOMRect } | null = null;

  constructor(private readonly canvas: DrawCanvas, private readonly host: HTMLElement, private readonly hooks: TimelineHooks) {
    this.root.tabIndex = -1;
    this.root.hidden = true;
    this.root.addEventListener("keydown", (e) => this.onKey(e));
    this.root.addEventListener("pointermove", (e) => this.onMove(e));
    this.root.addEventListener("pointerup", () => this.onUp());
    this.root.addEventListener("pointercancel", () => this.onUp());
  }

  get motion(): Motion | undefined {
    return motionOf(this.canvas.doc, this.name);
  }

  get isOpen(): boolean {
    return !!this.name;
  }

  /** The selected keyframe, if one is. */
  selected(): { m: Motion; t: MotionTrack; k: number } | null {
    const m = this.motion;
    const t = m?.tracks[this.track];
    return m && t && t.keys[this.key] ? { m, t, k: this.key } : null;
  }

  open(name: string): void {
    this.name = name;
    this.track = -1;
    this.key = -1;
    this.root.hidden = false;
    this.host.classList.add("dw-timeline-open");
    this.scrub(0);
    this.paint();
    this.hooks.changed();
  }

  close(): void {
    this.pause();
    this.canvas.root.classList.remove("dw-scrub", "dw-playing");
    this.name = "";
    this.root.hidden = true;
    this.host.classList.remove("dw-timeline-open");
    this.hooks.changed();
  }

  /** Pick a keyframe (from the timeline or the Inspector). */
  pick(track: number, key: number): void {
    this.track = track;
    this.key = key;
    const k = this.motion?.tracks[track]?.keys[key];
    if (k) this.scrub(((this.motion!.ms) * k.at) / 100);
    this.paint();
    this.hooks.changed();
  }

  /** One undoable change to the open motion; hand edits take a carousel off its helper. */
  /** A change while playing: stop where it is, so the canvas being drawn again does not start
   *  every animation over (it looked like each edit replayed the motion). */
  hold(): void {
    if (this.playing) this.scrub(this.t);
  }

  edit(run: (m: Motion) => void, byHand = true): void {
    const m = this.motion;
    if (!m) return;
    this.hold();
    this.canvas.remember();
    run(m);
    if (byHand && m.carousel) m.carousel.auto = false;
    this.canvas.commit();
    this.paint();
  }

  /** Show the motion at a time, paused. */
  scrub(ms: number): void {
    const was = this.playing;
    this.pause();
    const m = this.motion;
    this.t = Math.max(0, Math.min(m?.ms ?? 0, ms));
    const root = this.canvas.root;
    // A running animation keeps the time it has played when its delay changes: stop it first,
    // so the paused one starts at 0 and the negative delay alone sets where it shows.
    if (was || !root.classList.contains("dw-scrub")) {
      root.classList.remove("dw-scrub");
      void root.offsetWidth;
    }
    root.classList.add("dw-scrub");
    this.canvas.root.style.setProperty("--dwm-t", `${-Math.round(this.t)}ms`);
    if (was) this.paint();
    this.head();
  }

  private play(): void {
    const m = this.motion;
    if (!m) return;
    this.playing = true;
    this.canvas.root.classList.remove("dw-scrub");
    // The class going on starts every motion on the canvas from its beginning.
    this.canvas.root.classList.remove("dw-playing");
    void this.canvas.root.offsetWidth;
    this.canvas.root.classList.add("dw-playing");
    this.started = performance.now();
    const tick = () => {
      if (!this.playing) return;
      const mm = this.motion;
      if (!mm) return this.pause();
      const at = performance.now() - this.started;
      this.t = mm.loop ? at % mm.ms : Math.min(at, mm.ms);
      this.head();
      if (!mm.loop && at >= mm.ms) {
        this.playing = false;
        this.paint();
        return;
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
    this.paint();
  }

  private pause(): void {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.frame);
    this.canvas.root.classList.remove("dw-playing");
  }

  /** The playhead where the time is. */
  private head(): void {
    const m = this.motion;
    if (m) this.root.style.setProperty("--p", String(this.t / m.ms));
    const time = this.root.querySelector<HTMLElement>(".dwt-time");
    if (time) time.textContent = `${(this.t / 1000).toFixed(1)} s`;
  }

  paint(): void {
    const m = this.motion;
    if (!m) {
      if (this.name) this.close();
      return;
    }
    const layers = motionLayers(this.canvas.doc, m.name);
    // Header: play, name, length, loop, add a property, done.
    const top = el("div", "dwt-top");
    const play = el("button", "dwt-play");
    play.type = "button";
    play.setAttribute("aria-label", this.playing ? "Pause" : "Play");
    play.append(svgIcon(this.playing ? PAUSE : PLAY));
    play.addEventListener("click", () => (this.playing ? this.scrub(this.t) : this.play()));
    const name = el("input", "dwt-name");
    name.value = m.name;
    name.setAttribute("aria-label", "Motion name");
    name.addEventListener("keydown", (e) => e.stopPropagation());
    name.addEventListener("change", () => {
      const next = name.value.trim();
      if (!next || next === m.name || this.canvas.doc.motions?.some((x) => x.name === next)) return void (name.value = m.name);
      const old = m.name;
      this.edit((mm) => {
        mm.name = next;
        for (const n of motionLayers(this.canvas.doc, old)) n.motion = { ...n.motion!, name: next };
        this.name = next;
      }, false);
    });
    const secs = el("input", "dwt-secs");
    secs.value = String(Math.round(m.ms / 100) / 10);
    secs.setAttribute("aria-label", "Length in seconds");
    secs.addEventListener("keydown", (e) => e.stopPropagation());
    secs.addEventListener("change", () => {
      const v = Number(secs.value);
      if (Number.isFinite(v) && v >= 0.05 && v <= 120) this.edit((mm) => (mm.ms = Math.round(v * 1000)));
      else secs.value = String(m.ms / 1000);
    });
    const loop = el("div", "dwt-seg");
    for (const [v, label] of [[true, "Loop"], [false, "Once"]] as const) {
      const b = el("button", !!m.loop === v ? "on" : "", label);
      b.type = "button";
      b.addEventListener("click", () => this.edit((mm) => (mm.loop = v || undefined), false));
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
      this.edit((mm) => {
        const rest = p === "fill" ? (layers[0]?.fill ?? PROP_REST.fill) : PROP_REST[p];
        mm.tracks.push({ prop: p, ...(on ? { on } : {}), keys: [{ at: 0, v: rest }, { at: 100, v: rest }] });
        this.track = mm.tracks.length - 1;
        this.key = 0;
      });
      this.hooks.changed();
    });
    const done = el("button", "dwt-done", "Done");
    done.type = "button";
    done.addEventListener("click", () => this.close());
    const used = el("span", "dwt-used", layers.length ? `used on ${[...new Set(layers.map((n) => n.name))].slice(0, 4).join(", ")}` : "not used yet: pick it in the Inspector");
    top.append(play, name, secs, el("span", "dwt-unit", "s"), loop, el("span", "dwt-time", "0.0 s"), used, el("span", "dwt-gap"), add, done);

    // Ruler and rows.
    const grid = el("div", "dwt-grid");
    const ruler = el("div", "dwt-ruler");
    const step = m.ms <= 1500 ? 100 : m.ms <= 4000 ? 500 : m.ms <= 20000 ? 1000 : 5000;
    for (let t = 0; t <= m.ms + 1; t += step) {
      const tick = el("span", "", step < 1000 ? (t / 1000).toFixed(1) : String(t / 1000));
      tick.style.left = `${(t / m.ms) * 100}%`;
      ruler.append(tick);
    }
    ruler.addEventListener("pointerdown", (e) => {
      const r = ruler.getBoundingClientRect();
      this.drag = { scrub: r };
      this.root.setPointerCapture(e.pointerId);
      this.scrub(((e.clientX - r.left) / r.width) * m.ms);
    });
    const groups = [...new Set(m.tracks.map((t) => t.on ?? ""))];
    for (const on of groups) {
      // The layers this group moves, by their names (on="dots" moves the layer "Dots").
      const names = [...new Set(layers.filter((n) => { const ts = tracksFor(m, n); return ts.some((t) => (t.on ?? "") === on); }).map((n) => n.name))];
      const label = names.slice(0, 2).join(", ") || (on ? `${on} (no layer)` : "Layers using it");
      grid.append(el("div", "dwt-group", label), el("div", "dwt-glane"));
      m.tracks.forEach((t, ti) => {
        if ((t.on ?? "") !== on) return;
        grid.append(this.trackLabel(t, ti), this.lane(m, t, ti));
      });
    }
    if (!m.tracks.length) grid.append(el("div", "dwt-group", "No properties yet: + Property"), el("div", "dwt-glane"));
    const rulerRow = el("div", "dwt-rrow");
    rulerRow.append(el("span", ""), ruler);
    this.root.replaceChildren(top, rulerRow, grid);
    // The playhead spans the lanes column.
    const head = el("i", "dwt-head");
    grid.append(head);
    this.head();
  }

  private trackLabel(t: MotionTrack, ti: number): HTMLElement {
    const row = el("div", `dwt-label${ti === this.track ? " on" : ""}`);
    row.append(el("span", "", PROP_LABEL[t.prop]), el("em", "", PROP_UNIT[t.prop]));
    const x = el("button", "dwt-x", "×");
    x.type = "button";
    x.setAttribute("aria-label", `Remove ${PROP_LABEL[t.prop]}`);
    x.addEventListener("click", () => this.edit((mm) => {
      mm.tracks.splice(ti, 1);
      this.track = -1;
      this.key = -1;
    }));
    row.append(x);
    return row;
  }

  private lane(m: Motion, t: MotionTrack, ti: number): HTMLElement {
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
      const d = el("button", `dwt-key${ti === this.track && ki === this.key ? " on" : ""}${t.prop === "active" || (k.ease ?? t.ease) === "hold" ? " hold" : ""}`);
      d.type = "button";
      d.style.left = `${k.at}%`;
      d.title = `${PROP_LABEL[t.prop]} ${k.v} at ${((m.ms * k.at) / 100000).toFixed(2)} s`;
      d.setAttribute("aria-label", d.title);
      d.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        this.root.focus();
        this.track = ti;
        this.key = ki;
        this.drag = { track: ti, key: ki, lane: lane.getBoundingClientRect(), moved: false };
        this.root.setPointerCapture(e.pointerId);
        this.canvas.remember();
        this.pick(ti, ki);
      });
      lane.append(d);
    });
    lane.addEventListener("pointerdown", (e) => {
      const r = lane.getBoundingClientRect();
      this.root.focus();
      this.scrub(((e.clientX - r.left) / r.width) * m.ms);
    });
    lane.addEventListener("dblclick", (e) => {
      const r = lane.getBoundingClientRect();
      const at = Math.round(((e.clientX - r.left) / r.width) * 1000) / 10;
      this.edit((mm) => {
        const tt = mm.tracks[ti];
        const v = valueAt(tt, at);
        tt.keys.push({ at, v: typeof v === "number" ? Math.round(v * 100) / 100 : v });
        tt.keys.sort((a, b) => a.at - b.at);
        this.track = ti;
        this.key = tt.keys.findIndex((k) => k.at === at);
      });
      this.hooks.changed();
    });
    return lane;
  }

  private onMove(e: PointerEvent): void {
    const d = this.drag;
    const m = this.motion;
    if (!d || !m) return;
    if ("scrub" in d) return this.scrub(((e.clientX - d.scrub.left) / d.scrub.width) * m.ms);
    const t = m.tracks[d.track];
    const k = t?.keys[d.key];
    if (!k) return;
    // Snap to a tenth of a second.
    const snap = (100 * 100) / m.ms;
    const raw = ((e.clientX - d.lane.left) / d.lane.width) * 100;
    const at = Math.min(100, Math.max(0, Math.round(raw / snap) * snap));
    if (Math.abs(at - k.at) < 0.01) return;
    k.at = Math.round(at * 100) / 100;
    d.moved = true;
    t.keys.sort((a, b) => a.at - b.at);
    this.key = t.keys.indexOf(k);
    d.key = this.key;
    if (m.carousel) m.carousel.auto = false;
    this.canvas.render();
    this.paint();
    this.scrub((m.ms * k.at) / 100);
  }

  private onUp(): void {
    const d = this.drag;
    this.drag = null;
    if (!d || "scrub" in d) return;
    // The undo step was taken when the drag began; a click that moved nothing leaves none.
    if (d.moved) this.canvas.commit();
    else this.canvas.dropRemembered();
    this.paint();
  }

  private onKey(e: KeyboardEvent): void {
    if ((e.target as HTMLElement).closest("input, select")) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      const s = this.selected();
      if (!s) return;
      if (s.t.keys.length <= 1) return;
      this.edit((m) => {
        m.tracks[this.track].keys.splice(this.key, 1);
        this.key = -1;
      });
      this.hooks.changed();
    } else if (e.code === "Space") {
      e.preventDefault();
      e.stopPropagation();
      if (this.playing) this.scrub(this.t);
      else this.play();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      this.close();
    }
  }
}
