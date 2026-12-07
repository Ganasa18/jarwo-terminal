// What an agent wrote, built in front of the owner from nothing. The batch is
// already in the document; here it is played back a layer at a time: the screen
// starts empty, a swarm of the agent's cursors (one with its name) take the
// layers in order, each flying to its corner and dragging it into being, text
// appearing as if typed. Components are built from the layers inside them. A
// screen at a time per agent, the camera on it unless the owner is using the
// canvas; several agents work at once, each in its colour. When many screens
// wait the pace rises, and past MAX_WAITING the oldest are simply there.
import type { DrawDoc } from "../../model/document";
import { walk } from "../../model/document";
import type { Applied } from "../../model/ops";

const LABEL_MS = 8000;
/** The agent's outline: the screens it wrote last, not all of them. */
const LABEL_SCREENS = 3;
const MAX_WAITING = 20;
const MAX_CURSORS = 4;
/** One layer, from flying off to finished: slowest and fastest. */
const STEP_MAX_MS = 900;
const STEP_MIN_MS = 110;
/** A whole screen takes about this long, however many layers it has. */
const SCREEN_MS = 9000;
const FLY_SHARE = 0.4;
const CURSOR_LINGER_MS = 900;
const CAMERA_MS = 500;
const ARROW = "M3 2l14 7-6 1.800L8.500 17z";

interface TurnsHost {
  draw(): void;
  glide(screen: string): void;
  element(id: string): HTMLElement | null;
  /** Over the canvas: the cursors, in window pixels. */
  layer: HTMLElement;
  overlay(): void;
}

interface Turn {
  screen: string;
  fresh: string[];
  changed: string[];
  /** Nothing of it was there before: the frame is built too. */
  whole: boolean;
}

interface Run {
  name: string;
  color: string;
  screens: Set<string>;
  labelTimer: number;
  waiting: Turn[];
  current: string;
  done: number;
  total: number;
  cursors: HTMLElement[];
  timers: number[];
}

interface AgentLabel {
  label: string;
  color: string;
  screens: Set<string>;
  /** The screen its label is on. */
  at: string;
}

export class AgentTurns {
  private readonly runs = new Map<string, Run>();

  constructor(private readonly host: TurnsHost) {}

  /** The screens being built now: they stay as DOM. */
  playing(): string[] {
    return [...this.runs.values()].map((r) => r.current).filter(Boolean);
  }

  isWaiting(id: string): boolean {
    for (const r of this.runs.values()) if (r.waiting.some((t) => t.screen === id && t.whole)) return true;
    return false;
  }

  /** Who is working, for the outlines and the list. */
  labels(): AgentLabel[] {
    return [...this.runs.values()].filter((r) => r.screens.size).map((r) => {
      const busy = !!(r.current || r.waiting.length);
      return {
        // One label, where it works now; done: just who did it, until it fades.
        label: busy ? `${r.name}${r.current && r.total ? ` · ${r.done}/${r.total}` : ""}` : r.name,
        color: r.color,
        screens: r.screens,
        at: r.current || [...r.screens].pop() || "",
      };
    });
  }

  /** Agents working, and the screen each is on, to jump to it. */
  working(): { name: string; color: string; screen: string; left: number }[] {
    return [...this.runs.values()].filter((r) => r.current || r.waiting.length).map((r) => ({ name: r.name, color: r.color, screen: r.current || r.waiting[0].screen, left: r.total - r.done + r.waiting.length }));
  }

  add(doc: DrawDoc, a: Applied, name: string, color: string): void {
    let run = this.runs.get(name);
    if (!run) {
      run = { name, color, screens: new Set(), labelTimer: 0, waiting: [], current: "", done: 0, total: 0, cursors: [], timers: [] };
      this.runs.set(name, run);
    }
    const r = run;
    window.clearTimeout(r.labelTimer);
    r.screens = new Set([...r.screens, ...a.screens].slice(-LABEL_SCREENS));
    r.labelTimer = window.setTimeout(() => this.settle(r), LABEL_MS);
    for (const id of a.screens) {
      const s = doc.screens.find((x) => x.id === id);
      if (!s) continue;
      const inside = new Set<string>();
      walk([s], (n) => inside.add(n.id));
      const fresh = a.fresh.filter((f) => inside.has(f));
      const changed = a.changed.filter((f) => inside.has(f.split("/")[0]));
      const whole = fresh.length > 0 && inside.size - 1 === fresh.length;
      const queued = r.waiting.find((t) => t.screen === id);
      if (queued) {
        queued.fresh.push(...fresh);
        queued.changed.push(...changed);
        queued.whole ||= whole;
      } else r.waiting.push({ screen: id, fresh, changed, whole });
    }
    r.waiting = r.waiting.slice(-MAX_WAITING);
  }

  /** Each agent with nothing on goes on to its next screen. */
  next(): void {
    for (const r of this.runs.values()) this.nextOf(r);
  }

  private settle(r: Run): void {
    if (r.current || r.waiting.length) {
      r.labelTimer = window.setTimeout(() => this.settle(r), LABEL_MS);
      return;
    }
    this.runs.delete(r.name);
    this.host.overlay();
  }

  private nextOf(r: Run): void {
    if (r.current) return;
    // Another agent on that screen: its turn comes after.
    const at = r.waiting.findIndex((t) => !this.playing().includes(t.screen));
    if (at < 0) {
      if (r.waiting.length) r.timers.push(window.setTimeout(() => this.nextOf(r), 300));
      else this.host.draw();
      return;
    }
    const [turn] = r.waiting.splice(at, 1);
    r.current = turn.screen;
    this.host.glide(turn.screen);
    this.host.draw();
    const route = this.routeOf(turn);
    for (const e of route) e.classList.add("dw-unbuilt");
    r.done = 0;
    r.total = route.length;
    this.host.overlay();
    r.timers.push(window.setTimeout(() => this.build(r, route), CAMERA_MS));
  }

  /** The elements to build, in the order they stand: parents before what is in them. */
  private routeOf(turn: Turn): HTMLElement[] {
    const screen = this.host.element(turn.screen);
    if (!screen) return [];
    const fresh = new Set(turn.fresh);
    const isFresh = (id: string) => {
      if (fresh.has(id)) return true;
      // Inside an instance: the layers it is made of.
      const slash = id.indexOf("/");
      return slash > 0 && fresh.has(id.slice(0, slash));
    };
    const out = [...screen.querySelectorAll<HTMLElement>("[data-id]")].filter((e) => isFresh(e.dataset.id!));
    if (turn.whole) out.unshift(screen);
    for (const id of turn.changed) {
      const e = this.host.element(id);
      if (e && !out.includes(e)) out.push(e);
    }
    return out;
  }

  private build(r: Run, route: HTMLElement[]): void {
    if (!route.length) return this.finish(r);
    const count = Math.min(MAX_CURSORS, Math.max(1, Math.ceil(route.length / 5)));
    // The more waits, the faster.
    const paced = (SCREEN_MS * count) / route.length / (1 + r.waiting.length / 2);
    const step = Math.max(STEP_MIN_MS, Math.min(STEP_MAX_MS, paced));
    const box = this.host.layer.getBoundingClientRect();
    const start = route[0].getBoundingClientRect();
    r.cursors = Array.from({ length: count }, (_, i) => this.cursor(r, i === 0, start.left - box.left - 50 + i * 30, start.top - box.top - 40 - i * 14));
    let next = 0;
    const work = (c: HTMLElement) => {
      const e = route[next++];
      if (!e) {
        r.timers.push(window.setTimeout(() => this.cursorDone(r, c), CURSOR_LINGER_MS));
        return;
      }
      // Rebuilt under it (the owner changed something): nothing left to draw here.
      if (!e.isConnected) return work(c);
      const at = e.getBoundingClientRect();
      const fly = step * FLY_SHARE;
      const draw = step - fly;
      c.style.transitionDuration = `${fly}ms`;
      place(c, at.left - box.left, at.top - box.top);
      r.timers.push(window.setTimeout(() => {
        const text = e.classList.contains("dw-text");
        e.style.setProperty("--dur", `${draw}ms`);
        if (text) e.style.setProperty("--chars", String(Math.max(1, e.textContent?.length ?? 1)));
        e.style.setProperty("--agent", r.color);
        e.classList.remove("dw-unbuilt");
        e.classList.add(text ? "dw-typing" : "dw-drawing");
        c.style.transitionDuration = `${draw}ms`;
        place(c, at.right - box.left, text ? at.top - box.top + at.height / 2 : at.bottom - box.top);
        r.timers.push(window.setTimeout(() => {
          e.classList.remove("dw-typing", "dw-drawing");
          r.done++;
          this.host.overlay();
          work(c);
        }, draw));
      }, fly));
    };
    r.cursors.forEach((c, i) => r.timers.push(window.setTimeout(() => work(c), 60 + i * 120)));
  }

  private cursor(r: Run, named: boolean, x: number, y: number): HTMLElement {
    const c = document.createElement("div");
    c.className = "dw-cursor";
    c.style.color = r.color;
    c.innerHTML = `<svg viewBox="0 0 20 20"><path d="${ARROW}"/></svg>`;
    if (named) {
      const name = document.createElement("span");
      name.style.background = r.color;
      name.textContent = r.name;
      c.append(name);
    }
    place(c, x, y);
    this.host.layer.append(c);
    return c;
  }

  private cursorDone(r: Run, c: HTMLElement): void {
    c.remove();
    r.cursors = r.cursors.filter((x) => x !== c);
    if (!r.cursors.length) this.finish(r);
  }

  private finish(r: Run): void {
    r.current = "";
    r.total = 0;
    r.done = 0;
    this.host.overlay();
    this.nextOf(r);
  }

  end(): void {
    for (const r of this.runs.values()) {
      window.clearTimeout(r.labelTimer);
      r.timers.forEach((t) => window.clearTimeout(t));
      r.cursors.forEach((c) => c.remove());
    }
    this.runs.clear();
  }
}

function place(c: HTMLElement, x: number, y: number): void {
  c.style.transform = `translate(${x}px, ${y}px)`;
}
