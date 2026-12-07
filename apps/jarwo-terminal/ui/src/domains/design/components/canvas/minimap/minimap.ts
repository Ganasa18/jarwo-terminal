// The minimap: every screen of the page, what is on screen, where agents are
// working. Click or drag to go there. Folded to a small icon unless opened (it
// covers the canvas); colours from the theme.
import { el } from "@shared/helpers/dom";
import { ICONS, iconButton } from "../../menus/menus";
import type { DrawNode, Section } from "../../../model/document";

const W = 170;
const H = 104;
const PAD = 8;
const OPEN_KEY = "jarwo.terminal.draw-minimap";

interface MinimapHost {
  screens(): DrawNode[];
  sections(): Section[];
  /** Screens agents are building. */
  busy(): string[];
  /** The part of the world on screen. */
  seen(): { x: number; y: number; w: number; h: number };
  centerOn(x: number, y: number): void;
}

export class Minimap {
  readonly root = el("div", "dw-mini");
  private readonly map = el("canvas");
  private readonly toggle: HTMLButtonElement;
  private open = (() => {
    try {
      return localStorage.getItem(OPEN_KEY) === "1";
    } catch {
      return false;
    }
  })();
  private frame = 0;
  private fit = { x: 0, y: 0, k: 1 };

  constructor(private readonly host: MinimapHost) {
    const dpr = Math.ceil(window.devicePixelRatio || 1);
    this.map.width = W * dpr;
    this.map.height = H * dpr;
    this.map.setAttribute("aria-label", "Minimap");
    this.toggle = iconButton(ICONS.map, "Minimap", () => {
      this.open = !this.open;
      try {
        localStorage.setItem(OPEN_KEY, this.open ? "1" : "0");
      } catch {
        /* only a convenience */
      }
      this.draw();
    });
    this.root.append(this.map, this.toggle);
    this.root.addEventListener("pointerdown", (e) => e.stopPropagation());
    const go = (e: PointerEvent) => {
      const r = this.map.getBoundingClientRect();
      host.centerOn((e.clientX - r.left - this.fit.x) / this.fit.k, (e.clientY - r.top - this.fit.y) / this.fit.k);
    };
    let down = false;
    this.map.addEventListener("pointerdown", (e) => {
      down = true;
      this.map.setPointerCapture(e.pointerId);
      go(e);
    });
    this.map.addEventListener("pointermove", (e) => down && go(e));
    this.map.addEventListener("pointerup", () => (down = false));
  }

  /** At most once a frame. */
  paint(): void {
    if (!this.frame) this.frame = window.requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const screens = this.host.screens();
    this.root.hidden = screens.length < 2;
    this.map.hidden = !this.open;
    this.toggle.classList.toggle("on", this.open);
    const g = this.map.getContext("2d");
    if (!g || this.root.hidden || !this.open) return;
    const theme = getComputedStyle(this.root);
    const colour = (name: string, or: string) => theme.getPropertyValue(name).trim() || or;
    const dpr = this.map.width / W;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const x0 = Math.min(...screens.map((s) => s.x));
    const y0 = Math.min(...screens.map((s) => s.y));
    const x1 = Math.max(...screens.map((s) => s.x + s.w));
    const y1 = Math.max(...screens.map((s) => s.y + s.h));
    const k = Math.min((W - PAD * 2) / (x1 - x0 || 1), (H - PAD * 2) / (y1 - y0 || 1));
    const ox = (W - (x1 - x0) * k) / 2 - x0 * k;
    const oy = (H - (y1 - y0) * k) / 2 - y0 * k;
    this.fit = { x: ox, y: oy, k };
    g.fillStyle = colour("--dw-section", "#26262d");
    for (const s of this.host.sections()) g.fillRect(ox + s.x * k, oy + s.y * k, s.w * k, s.h * k);
    const busy = new Set(this.host.busy());
    for (const s of screens) {
      g.fillStyle = busy.has(s.id) ? "#e08a5f" : colour("--dw-shot", "#6a6a76");
      g.fillRect(ox + s.x * k, oy + s.y * k, Math.max(2, s.w * k), Math.max(2, s.h * k));
    }
    const v = this.host.seen();
    g.strokeStyle = "#3d8bfd";
    g.lineWidth = 1.5;
    // What is on screen, kept inside the map when the view is wider than everything.
    const left = Math.max(1, ox + v.x * k);
    const top = Math.max(1, oy + v.y * k);
    const right = Math.min(W - 1, ox + (v.x + v.w) * k);
    const bottom = Math.min(H - 1, oy + (v.y + v.h) * k);
    if (right > left && bottom > top) g.strokeRect(left, top, right - left, bottom - top);
  }
}
