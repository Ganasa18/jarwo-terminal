// The motion timeline under the canvas (mockup kanvas-motion-keyframe.png, A): one motion at a
// time, a row per property grouped by the layer it moves, a diamond per keyframe. Drag a diamond
// to move it, double-click a row to add one, Delete removes the selected one; the ruler scrubs and
// the motion plays on the canvas while the timeline is open. The selected keyframe is edited in
// the Inspector (domains/design/components/inspector/sections/motion.ts).
//
// The header and the ruler and rows are drawn by parts/ (what they use of the
// timeline: context.ts).
import { el } from "@shared/helpers/dom";
import { motionLayers, motionOf, type Motion, type MotionTrack } from "../../model/motion/motion";
import type { DrawCanvas } from "../canvas/canvas";
import type { TimelineCtx, TimelineDrag } from "./context";
import { timelineHeader } from "./parts/header";
import { timelineGrid, timelineRuler } from "./parts/lanes";

interface TimelineHooks {
  /** The Inspector and the side list show what changed (a keyframe picked, the timeline closed). */
  changed(): void;
}

export class MotionTimeline implements TimelineCtx {
  readonly root = el("div", "dwt");
  /** The motion open, its selected track and keyframe. */
  name = "";
  track = -1;
  key = -1;
  private playing = false;
  private t = 0;
  private started = 0;
  private frame = 0;
  private drag: TimelineDrag | null = null;

  constructor(readonly canvas: DrawCanvas, private readonly host: HTMLElement, private readonly hooks: TimelineHooks) {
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

  get isPlaying(): boolean {
    return this.playing;
  }

  get time(): number {
    return this.t;
  }

  changed(): void {
    this.hooks.changed();
  }

  startDrag(drag: TimelineDrag, pointerId: number): void {
    this.drag = drag;
    this.root.setPointerCapture(pointerId);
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

  play(): void {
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
    const top = timelineHeader(this, m, layers);
    const rulerRow = timelineRuler(this, m);
    const grid = timelineGrid(this, m, layers);
    this.root.replaceChildren(top, rulerRow, grid);
    // The playhead spans the lanes column.
    const head = el("i", "dwt-head");
    grid.append(head);
    this.head();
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
