// The Inspector's colour field and its picker, after FigCraft and Figma: a row
// with the swatch, the hex (or the token) and the opacity; the swatch opens a
// picker with a saturation square, hue and alpha, the eyedropper, the colours this
// document already uses, and its tokens. Replaces the browser's own colour input
// (a Windows dialog without alpha) and the datalist of tokens.
import { el } from "@shared/helpers/dom";
import { icon } from "../../menus/menus";
import { walk, type DrawDoc } from "../../../model/document";

export interface ColorHost {
  doc(): DrawDoc;
  /** Many changes in a row (a drag): one undo, no Inspector redraw until done. */
  begin(): void;
  end(): void;
}

interface Rgba { r: number; g: number; b: number; a: number }
interface Hsva { h: number; s: number; v: number; a: number }

const DROPPER = "M19 5l-1-1a2 2 0 0 0-3 0l-2 2-1-1-2 2 1 1-7 7v3h3l7-7 1 1 2-2-1-1 2-2a2 2 0 0 0 0-3z";
const USED_MAX = 14;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const hex2 = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0");

/** #rgb, #rgba, #rrggbb, #rrggbbaa, rgb() and rgba(); anything else: null. */
function parseColor(text: string): Rgba | null {
  const t = text.trim().toLowerCase();
  let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(t);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { r: +m[1], g: +m[2], b: +m[3], a: clamp(a) };
}

function toHex(c: Rgba): string {
  const base = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
  return c.a >= 0.999 ? base : base + hex2(c.a * 255);
}

function toHsv({ r, g, b, a }: Rgba): Hsva {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const d = max - Math.min(R, G, B);
  let h = 0;
  if (d) h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max, a };
}

function toRgb({ h, s, v, a }: Hsva): Rgba {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return { r: f(5), g: f(3), b: f(1), a };
}

/** A token's value in the mode on the canvas. */
function tokenValue(doc: DrawDoc, name: string): string {
  const t = doc.tokens?.[name];
  return (t && (t[doc.preview ?? "light"] ?? t.light ?? Object.values(t)[0])) || "#888888";
}

/** The plain colours this document uses most, for one click. */
function usedColors(doc: DrawDoc): string[] {
  const count = new Map<string, number>();
  const add = (v?: string) => {
    const c = v && !v.startsWith("$") ? parseColor(v) : null;
    if (c) count.set(toHex(c), (count.get(toHex(c)) ?? 0) + 1);
  };
  walk([...doc.screens, ...(doc.components ?? []).map((c) => c.root)], (n) => {
    add(n.fill);
    add(n.stroke);
    add(n.color);
  });
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, USED_MAX).map(([c]) => c);
}

function swatchOf(value: string, cls = "dwc-swatch"): HTMLElement {
  const s = el("span", cls);
  const fill = el("i");
  fill.style.background = value;
  s.append(fill);
  return s;
}

let open: Picker | null = null;

/** Closes the picker (the selection changed, or the Inspector went away). */
export function closePicker(): void {
  open?.close();
}

/** The colour row of the Inspector. `set("")` removes the colour. */
export function colorField(host: ColorHost, value: string, key: string, set: (v: string) => void, drop?: () => void): HTMLElement {
  const doc = host.doc();
  const token = value.startsWith("$") ? value.slice(1) : "";
  const shown = token ? tokenValue(doc, token) : value;
  const rgba = parseColor(shown);
  const row = el("div", "dwp-paint");
  const swatch = el("button", "dwc-open");
  swatch.type = "button";
  swatch.title = "Pick a colour";
  swatch.append(swatchOf(shown));
  swatch.addEventListener("click", () => {
    if (open?.key === key) return open.close();
    open?.close();
    open = new Picker(host, key, value, set, swatch.getBoundingClientRect());
  });
  const text = el("input", "vin");
  text.dataset.k = key;
  text.value = token ? `$${token}` : rgba ? toHex({ ...rgba, a: 1 }).slice(1).toUpperCase() : value;
  text.placeholder = "FFFFFF or $token";
  text.title = token ? `Token ${token}: ${shown}` : "Hex, or $token";
  text.addEventListener("change", () => {
    const t = text.value.trim();
    if (!t) return set("");
    if (t.startsWith("$")) return set(t);
    const c = parseColor(t);
    if (c) set(toHex({ ...c, a: c.a < 1 ? c.a : rgba?.a ?? 1 }));
    else text.value = value;
  });
  row.append(swatch, text);
  if (!token && rgba) {
    const alpha = el("input", "vin dwc-alpha");
    alpha.dataset.k = `${key}-a`;
    alpha.value = `${Math.round(rgba.a * 100)}%`;
    alpha.title = "Opacity";
    alpha.addEventListener("change", () => {
      const a = parseFloat(alpha.value);
      if (Number.isFinite(a)) set(toHex({ ...rgba, a: clamp(a / 100) }));
    });
    row.append(alpha);
  }
  if (drop) {
    const x = el("button", "dwp-x", "−");
    x.type = "button";
    x.title = "Delete";
    x.addEventListener("click", drop);
    row.append(x);
  }
  return row;
}

class Picker {
  private readonly root = el("div", "dwc");
  private hsv: Hsva;
  private readonly area = el("div", "dwc-area");
  private readonly dot = el("i", "dwc-dot");
  private readonly hue = el("div", "dwc-hue");
  private readonly alpha = el("div", "dwc-alphabar");
  private readonly hex = el("input", "vin");
  private readonly pct = el("input", "vin dwc-alpha");
  private tab: "custom" | "tokens";
  private readonly away = (e: PointerEvent) => {
    const t = e.target as HTMLElement;
    if (!this.root.contains(t) && !t.closest(".dwc-open")) this.close();
  };
  private readonly esc = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      this.close();
    }
  };

  constructor(private host: ColorHost, readonly key: string, private value: string, private set: (v: string) => void, at: DOMRect) {
    const doc = host.doc();
    const token = value.startsWith("$") ? value.slice(1) : "";
    this.hsv = toHsv(parseColor(token ? tokenValue(doc, token) : value) ?? { r: 255, g: 255, b: 255, a: 1 });
    this.tab = token ? "tokens" : "custom";
    document.body.append(this.root);
    // Beside the Inspector, its top at the swatch, inside the window.
    const w = 248;
    this.root.style.left = `${Math.max(8, at.left - w - 16)}px`;
    this.root.style.top = `${Math.min(window.innerHeight - 440, Math.max(8, at.top - 12))}px`;
    document.addEventListener("pointerdown", this.away, true);
    document.addEventListener("keydown", this.esc, true);
    this.draw();
  }

  close(): void {
    this.root.remove();
    document.removeEventListener("pointerdown", this.away, true);
    document.removeEventListener("keydown", this.esc, true);
    if (open === this) open = null;
  }

  private apply(v: string): void {
    this.value = v;
    this.set(v);
  }

  private draw(): void {
    const doc = this.host.doc();
    const tabs = el("div", "seg dwp-tabs");
    for (const [t, label] of [["custom", "Custom"], ["tokens", "Tokens"]] as const) {
      const b = el("button", t === this.tab ? "on" : "", label);
      b.type = "button";
      b.addEventListener("click", () => {
        this.tab = t;
        this.draw();
      });
      tabs.append(b);
    }
    this.root.replaceChildren(tabs, ...(this.tab === "custom" ? this.custom(doc) : this.tokens(doc)));
  }

  private custom(doc: DrawDoc): HTMLElement[] {
    this.area.replaceChildren(this.dot);
    this.drag(this.area, (x, y) => {
      this.hsv = { ...this.hsv, s: x, v: 1 - y };
    });
    this.hue.replaceChildren(el("i", "dwc-knob"));
    this.drag(this.hue, (x) => {
      this.hsv = { ...this.hsv, h: x * 360 };
    });
    this.alpha.replaceChildren(el("i", "dwc-fade"), el("i", "dwc-knob"));
    this.drag(this.alpha, (x) => {
      this.hsv = { ...this.hsv, a: Math.round(x * 100) / 100 };
    });
    this.hex.dataset.k = "dwc-hex";
    this.hex.onchange = () => {
      const c = parseColor(this.hex.value);
      if (!c) return this.paint();
      this.hsv = toHsv({ ...c, a: c.a < 1 ? c.a : this.hsv.a });
      this.paint();
      this.apply(toHex(toRgb(this.hsv)));
    };
    this.pct.onchange = () => {
      const a = parseFloat(this.pct.value);
      if (Number.isFinite(a)) this.hsv = { ...this.hsv, a: clamp(a / 100) };
      this.paint();
      this.apply(toHex(toRgb(this.hsv)));
    };
    const line = el("div", "dwc-line");
    line.append(this.hex, this.pct);
    if ("EyeDropper" in window) {
      const pick = el("button", "dw-ic");
      pick.type = "button";
      pick.title = "Pick from the screen";
      pick.append(icon(DROPPER));
      pick.addEventListener("click", async () => {
        try {
          const got = await new (window as unknown as { EyeDropper: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper().open();
          const c = parseColor(got.sRGBHex);
          if (!c) return;
          this.hsv = toHsv({ ...c, a: this.hsv.a });
          this.paint();
          this.apply(toHex(toRgb(this.hsv)));
        } catch {
          /* cancelled */
        }
      });
      line.prepend(pick);
    }
    const out: HTMLElement[] = [this.area, this.hue, this.alpha, line];
    const used = usedColors(doc);
    if (used.length) {
      out.push(el("div", "dwc-head", "In this document"));
      const grid = el("div", "dwc-used");
      for (const c of used) {
        const b = el("button", "dwc-chip");
        b.type = "button";
        b.title = c;
        b.append(swatchOf(c));
        b.addEventListener("click", () => {
          this.hsv = toHsv(parseColor(c)!);
          this.paint();
          this.apply(c);
        });
        grid.append(b);
      }
      out.push(grid);
    }
    window.requestAnimationFrame(() => this.paint());
    return out;
  }

  private tokens(doc: DrawDoc): HTMLElement[] {
    const names = Object.keys(doc.tokens ?? {});
    if (!names.length) return [el("p", "dwc-empty", "No colour tokens yet. Add them in Manage variables, or ask the agent.")];
    const list = el("div", "dwc-tokens");
    for (const name of names) {
      const b = el("button", this.value === `$${name}` ? "on" : "");
      b.type = "button";
      b.append(swatchOf(tokenValue(doc, name)), el("span", "dwc-name", name), el("em", "", tokenValue(doc, name).toUpperCase()));
      b.addEventListener("click", () => {
        this.apply(`$${name}`);
        this.draw();
      });
      list.append(b);
    }
    const out: HTMLElement[] = [list];
    if (this.value.startsWith("$")) {
      const detach = el("button", "dwc-detach", "Use the plain colour instead");
      detach.type = "button";
      detach.addEventListener("click", () => {
        const c = parseColor(tokenValue(doc, this.value.slice(1)));
        if (!c) return;
        this.hsv = toHsv(c);
        this.apply(toHex(c));
        this.tab = "custom";
        this.draw();
      });
      out.push(detach);
    }
    return out;
  }

  /** Pointer on a strip or the square: x and y from 0 to 1, as it moves. */
  private drag(target: HTMLElement, to: (x: number, y: number) => void): void {
    target.onpointerdown = (e) => {
      e.preventDefault();
      target.setPointerCapture(e.pointerId);
      this.host.begin();
      const at = (ev: PointerEvent) => {
        const r = target.getBoundingClientRect();
        to(clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height));
        this.paint();
        this.apply(toHex(toRgb(this.hsv)));
      };
      at(e);
      target.onpointermove = at;
      target.onpointerup = target.onlostpointercapture = () => {
        target.onpointermove = target.onpointerup = target.onlostpointercapture = null;
        this.host.end();
      };
    };
  }

  /** The picker's own marks, from the colour. */
  private paint(): void {
    const { h, s, v, a } = this.hsv;
    const rgb = toRgb({ h, s, v, a: 1 });
    this.area.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h} 100% 50%))`;
    this.dot.style.left = `${s * 100}%`;
    this.dot.style.top = `${(1 - v) * 100}%`;
    this.dot.style.background = toHex(rgb);
    (this.hue.firstElementChild as HTMLElement).style.left = `${(h / 360) * 100}%`;
    (this.alpha.firstElementChild as HTMLElement).style.background = `linear-gradient(to right, transparent, ${toHex(rgb)})`;
    (this.alpha.lastElementChild as HTMLElement).style.left = `${a * 100}%`;
    if (document.activeElement !== this.hex) this.hex.value = toHex(rgb).slice(1).toUpperCase();
    if (document.activeElement !== this.pct) this.pct.value = `${Math.round(a * 100)}%`;
  }
}
