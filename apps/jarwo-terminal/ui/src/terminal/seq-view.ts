// Diagram → Urutan, on screen: the text on the left (line numbers, syntax
// colours, wrong lines marked), the picture on the right, drawn again as the
// text changes — participants on top and at the bottom, lifelines,
// activations, messages, notes, fragments, as websequencediagrams.com draws
// them. The line the cursor is on lights up in the picture. The picture's
// colours are fixed (like the other diagrams), so its PNG looks the same.
import { el } from "./dom";
import { parse, type Sequence, type Step } from "./seq-model";

const SVG = "http://www.w3.org/2000/svg";
const C = { bg: "#0b0b0e", box: "#1c1c22", text: "#ededf2", dim: "#9c9ca8", line: "#b5b7c0", back: "#8a8a96", life: "#34343c", frame: "#4a4a54", tab: "#24242b", act: "#2b2f37", note: "#26221b", noteText: "#d8c9a8", hot: "#8799ab" };
const FONT = '"Segoe UI", system-ui, sans-serif';
const TOP = 24;
const BOX_H = 34;
const ROW = 38;
const PAD = 40;

export class SequenceView {
  readonly root = el("div", "seq");
  private readonly gutter = el("div", "seq-gutter");
  private readonly colours = el("pre", "seq-hl");
  private readonly input = el("textarea", "seq-in");
  private readonly pic = el("div", "seq-pic");
  private readonly problem = el("div", "seq-err");
  private last: Sequence | null = null;
  private svg: SVGSVGElement | null = null;
  private timer = 0;

  /** `changed`: the text, after typing stops a moment. */
  constructor(private readonly changed: (text: string) => void) {
    const editor = el("div", "seq-ed");
    const area = el("div", "seq-area");
    this.colours.setAttribute("aria-hidden", "true");
    this.input.spellcheck = false;
    this.input.wrap = "off";
    area.append(this.colours, this.input);
    editor.append(this.gutter, area);
    this.problem.hidden = true;
    this.pic.append(this.problem);
    this.root.append(editor, this.pic);
    this.input.addEventListener("input", () => {
      this.paint();
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.changed(this.input.value), 400);
    });
    this.input.addEventListener("scroll", () => {
      this.colours.scrollTop = this.gutter.scrollTop = this.input.scrollTop;
      this.colours.scrollLeft = this.input.scrollLeft;
    });
    for (const ev of ["keyup", "click", "select"]) this.input.addEventListener(ev, () => this.lightCursor());
    this.input.addEventListener("keydown", (e) => {
      // Tab indents (fragments read better indented) instead of leaving the editor.
      if (e.key !== "Tab") return;
      e.preventDefault();
      document.execCommand("insertText", false, "  ");
    });
  }

  get text(): string {
    return this.input.value;
  }

  set(text: string): void {
    this.input.value = text;
    this.paint();
  }

  /** For the foot: "4 peserta · 8 pesan". */
  counts(): string {
    const s = this.last;
    if (!s) return "";
    return `${s.participants.length} peserta · ${s.steps.filter((x) => x.t === "msg").length} pesan${s.errors.length ? ` · ${s.errors.length} baris salah` : ""}`;
  }

  /** The picture as a PNG (base64), the same colours as on screen. */
  async png(): Promise<string> {
    if (!this.svg) throw new Error("diagram kosong");
    const copy = this.svg.cloneNode(true) as SVGSVGElement;
    copy.querySelectorAll(".hot").forEach((n) => n.classList.remove("hot"));
    const w = Number(copy.getAttribute("width"));
    const h = Number(copy.getAttribute("height"));
    // A data: URL: the window's CSP allows images from 'self' and data: only.
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
    const img = new Image();
    await new Promise((ok, fail) => {
      img.onload = ok;
      img.onerror = fail;
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(2, 2);
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL("image/png").split(",")[1];
  }

  private paint(): void {
    const text = this.input.value;
    const seq = parse(text);
    const bad = new Set(seq.errors.map((e) => e.line));
    const lines = text.split("\n");
    this.gutter.replaceChildren(...lines.map((_, i) => el("div", bad.has(i + 1) ? "bad" : "", String(i + 1))));
    this.colours.replaceChildren(...lines.map((l) => colour(l)));
    // Wrong lines: the picture keeps what could be read.
    this.problem.hidden = !seq.errors.length;
    if (seq.errors.length) this.problem.textContent = `Baris ${seq.errors[0].line}: ${seq.errors[0].text}${seq.errors.length > 1 ? ` (+${seq.errors.length - 1} lagi)` : ""}`;
    this.last = seq;
    const svg = draw(seq);
    this.svg?.remove();
    this.svg = svg;
    this.pic.prepend(svg);
    this.lightCursor();
  }

  /** The step on the cursor's line, lit in the picture. */
  private lightCursor(): void {
    const line = this.input.value.slice(0, this.input.selectionStart).split("\n").length;
    this.svg?.querySelectorAll(".hot").forEach((n) => n.classList.remove("hot"));
    this.svg?.querySelectorAll(`[data-line="${line}"]`).forEach((n) => n.classList.add("hot"));
  }
}

/** One line of text, coloured: keywords, arrows, the message after ":". */
function colour(line: string): HTMLElement {
  const row = el("div");
  const m = line.match(/^(\s*)(title|participant|rparticipant|actor|database|boundary|control|entity|activate|deactivate|deactivateafter|note\s+(?:left of|right of|over)|alt|else|opt|loop|par|break|critical|group|end|autonumber|space)\b(.*)$/i);
  if (/^\s*(\/\/|#)/.test(line)) row.append(el("span", "c", line));
  else if (m) {
    const rest = m[3].replace(/\bas\b/, "\u0000");
    row.append(m[1], el("span", "k", m[2]));
    const parts = rest.split("\u0000");
    row.append(parts[0]);
    if (parts.length > 1) row.append(el("span", "k", "as"), parts[1]);
  } else {
    const a = line.match(/^(.*?)(<<--|<--|-->>|->>|-->|->|--x|-x)([+-]?)([^:]*)(:?)(.*)$/);
    if (a) row.append(a[1], el("span", "a", a[2] + a[3]), a[4], el("span", "s", a[5] + a[6]));
    else row.append(line);
  }
  if (!line) row.append("​");
  return row;
}

function node<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}

let measurer: CanvasRenderingContext2D | null = null;
function width(text: string, size = 13, weight = 400): number {
  measurer ??= document.createElement("canvas").getContext("2d");
  if (!measurer) return text.length * size * 0.55;
  measurer.font = `${weight} ${size}px ${FONT}`;
  return Math.max(...text.split("\n").map((t) => measurer!.measureText(t).width));
}

/** The picture: columns wide enough for what passes between them, a row per step. */
function draw(seq: Sequence): SVGSVGElement {
  const svg = node("svg", { xmlns: SVG, "font-family": FONT });
  const defs = node("defs", {});
  defs.append(arrowHead("full", false), arrowHead("open", true));
  svg.append(defs);
  const ps = seq.participants;
  if (!ps.length) {
    svg.setAttribute("width", "400");
    svg.setAttribute("height", "120");
    svg.append(node("rect", { width: 400, height: 120, fill: C.bg }), node("text", { x: 200, y: 64, fill: C.dim, "font-size": 13, "text-anchor": "middle" }, "Tulis pesan, mis. A->B: halo"));
    return svg;
  }
  const at = new Map(ps.map((p, i) => [p.id, i]));
  // Column gaps: the widest label between two neighbours decides.
  const boxW = ps.map((p) => Math.max(96, width(p.label, 13, 600) + 28));
  const gap = ps.map(() => 0);
  for (let i = 0; i < ps.length - 1; i++) gap[i] = Math.max(140, (boxW[i] + boxW[i + 1]) / 2 + 40);
  for (const s of seq.steps) {
    if (s.t === "msg" && s.from !== s.to) {
      const [a, b] = [at.get(s.from)!, at.get(s.to)!].sort((x, y) => x - y);
      const need = width(`${s.n ? `${s.n}. ` : ""}${s.text}`, 12.5) + 36;
      const have = gap.slice(a, b).reduce((x, y) => x + y, 0);
      if (need > have) for (let k = a; k < b; k++) gap[k] += (need - have) / (b - a);
    }
    if (s.t === "note" && s.side !== "over" && s.who.length) {
      const i = at.get(s.who[0])!;
      const need = width(s.text, 12) + 40;
      const k = s.side === "right" ? i : i - 1;
      if (k >= 0 && k < ps.length - 1) gap[k] = Math.max(gap[k], need + 20);
    }
  }
  const xs: number[] = [];
  let x = PAD + boxW[0] / 2;
  for (let i = 0; i < ps.length; i++) {
    xs.push(x);
    x += gap[i];
  }
  let right = xs[xs.length - 1] + boxW[ps.length - 1] / 2 + PAD;
  /** The furthest anything reaches (a note or a self message past the last column). */
  let reach = right;
  const leftEdge = (i: number) => xs[i];
  const g = node("g", {});
  const under = node("g", {});
  let y = TOP;
  if (seq.title) {
    g.append(node("text", { x: right / 2, y: y + 14, fill: C.text, "font-size": 15, "font-weight": 600, "text-anchor": "middle" }, seq.title));
    y += 36;
  }
  const headY = y;
  y += BOX_H + 24;
  const active = new Map<string, number[]>();
  const frames: { kind: string; label: string; y: number; line: number; elses: { y: number; label: string }[]; lo: number; hi: number; depth: number }[] = [];
  const touch = (lo: number, hi: number) => {
    for (const f of frames) {
      f.lo = Math.min(f.lo, lo);
      f.hi = Math.max(f.hi, hi);
    }
  };
  const bars: [number, number, number][] = [];
  const close = (who: string, end: number) => {
    const open = active.get(who);
    const start = open?.pop();
    if (start !== undefined) bars.push([at.get(who)!, start, end]);
  };
  for (const s of seq.steps) y = step(s, y);
  for (const [who, starts] of active) while (starts.length) close(who, y - 10);
  for (const [i, from, to] of bars) {
    const depth = bars.filter(([j, f, t]) => j === i && f < from && t > to).length;
    under.append(node("rect", { x: xs[i] - 5 + depth * 4, y: from, width: 10, height: Math.max(8, to - from), fill: C.act }));
  }
  const footY = y + 10;
  for (let i = 0; i < ps.length; i++) {
    under.prepend(node("path", { d: `M${xs[i]} ${headY + BOX_H}V${footY}`, stroke: C.life, "stroke-dasharray": "4 4" }));
    for (const top of [headY, footY]) {
      const b = node("g", {});
      b.append(node("rect", { x: xs[i] - boxW[i] / 2, y: top, width: boxW[i], height: BOX_H, rx: 6, fill: C.box }));
      b.append(node("text", { x: xs[i], y: top + 22, fill: C.text, "font-size": 13, "font-weight": 600, "text-anchor": "middle" }, kindLabel(ps[i].kind) + ps[i].label));
      g.append(b);
    }
  }
  const h = footY + BOX_H + TOP;
  right = Math.max(right, reach + PAD / 2);
  svg.setAttribute("width", String(Math.ceil(right)));
  svg.setAttribute("height", String(Math.ceil(h)));
  svg.setAttribute("viewBox", `0 0 ${Math.ceil(right)} ${Math.ceil(h)}`);
  svg.append(node("rect", { width: Math.ceil(right), height: Math.ceil(h), fill: C.bg }), under, g);
  return svg;

  function step(s: Step, y: number): number {
    if (s.t === "msg") {
      const a = at.get(s.from)!;
      const b = at.get(s.to)!;
      touch(Math.min(a, b), Math.max(a, b));
      const label = `${s.n ? `${s.n}. ` : ""}${s.text}`;
      const lines = label.split("\n");
      const tall = (lines.length - 1) * 15;
      const m = node("g", { "data-line": s.line, class: "seq-step" });
      const stroke = s.dashed ? C.back : C.line;
      if (a === b) {
        const x0 = leftEdge(a) + 5;
        m.append(node("path", { d: `M${x0} ${y + tall}h36v18h-32`, fill: "none", stroke, "stroke-width": 1.4, ...(s.dashed ? { "stroke-dasharray": "5 4" } : {}), "marker-end": `url(#${s.open ? "open" : "full"})` }));
        lines.forEach((t, k) => m.append(node("text", { x: x0 + 44, y: y + 4 + k * 15, fill: s.dashed ? C.dim : C.text, "font-size": 12.5 }, t)));
        reach = Math.max(reach, x0 + 44 + width(label, 12.5));
        g.append(m);
        return y + tall + ROW + 18;
      }
      const dir = b > a ? 1 : -1;
      const x1 = xs[a] + dir * 5;
      const x2 = xs[b] - dir * 6;
      const ly = y + tall;
      m.append(node("path", { d: `M${x1} ${ly}H${x2}`, stroke, "stroke-width": 1.4, ...(s.dashed ? { "stroke-dasharray": "5 4" } : {}), ...(s.lost ? {} : { "marker-end": `url(#${s.open ? "open" : "full"})` }) }));
      if (s.lost) m.append(node("path", { d: `M${x2 - 5} ${ly - 5}l10 10M${x2 + 5} ${ly - 5}l-10 10`, stroke: C.line, "stroke-width": 1.6 }));
      lines.forEach((t, k) => m.append(node("text", { x: (xs[a] + xs[b]) / 2, y: y - 8 + k * 15, fill: s.dashed ? C.dim : C.text, "font-size": 12.5, "text-anchor": "middle" }, t)));
      g.append(m);
      return ly + ROW;
    }
    if (s.t === "on") {
      if (!active.has(s.who)) active.set(s.who, []);
      active.get(s.who)!.push(y - ROW + 8);
      return y;
    }
    if (s.t === "off") {
      close(s.who, y - ROW + 14);
      return y;
    }
    if (s.t === "note") {
      const idx = s.who.map((w) => at.get(w)!);
      const lines = s.text.split("\n");
      const w = width(s.text, 12) + 24;
      const hgt = 14 + lines.length * 16;
      let x0: number;
      let x1: number;
      if (s.side === "over") {
        x0 = Math.min(...idx.map((i) => xs[i])) - Math.max(w / 2, 20);
        x1 = idx.length > 1 ? Math.max(...idx.map((i) => xs[i])) + 20 : x0 + Math.max(w, 40);
        if (idx.length === 1) x0 = xs[idx[0]] - Math.max(w, 40) / 2, x1 = x0 + Math.max(w, 40);
      } else if (s.side === "right") {
        x0 = xs[idx[0]] + 14;
        x1 = x0 + w;
      } else {
        x1 = xs[idx[0]] - 14;
        x0 = x1 - w;
      }
      touch(Math.min(...idx), Math.max(...idx));
      reach = Math.max(reach, x1);
      const n = node("g", { "data-line": s.line, class: "seq-step" });
      n.append(node("rect", { x: x0, y: y - 18, width: x1 - x0, height: hgt, rx: 4, fill: C.note }));
      lines.forEach((t, k) => n.append(node("text", { x: x0 + 12, y: y + k * 16, fill: C.noteText, "font-size": 12 }, t)));
      g.append(n);
      return y + hgt + 10;
    }
    if (s.t === "frag") {
      frames.push({ kind: s.kind, label: s.label, y: y - 22, line: s.line, elses: [], lo: Infinity, hi: -Infinity, depth: frames.length });
      return y + 16;
    }
    if (s.t === "else") {
      frames[frames.length - 1]?.elses.push({ y: y - 14, label: s.label });
      return y + 16;
    }
    if (s.t === "end") {
      const f = frames.pop();
      if (!f) return y;
      const lo = Number.isFinite(f.lo) ? f.lo : 0;
      const hi = Number.isFinite(f.hi) ? f.hi : ps.length - 1;
      // Around the participants it touches; a nested block sits a little inside.
      const x0 = xs[lo] - Math.max(boxW[lo] / 2, 60) + f.depth * 8;
      const x1 = xs[hi] + Math.max(boxW[hi] / 2, 60) - f.depth * 8;
      const bottom = y - 14;
      const fr = node("g", { "data-line": f.line, class: "seq-step" });
      fr.append(node("rect", { x: x0, y: f.y, width: x1 - x0, height: bottom - f.y, rx: 4, fill: "none", stroke: C.frame }));
      const tabW = width(f.kind, 12, 700) + 16;
      fr.append(node("path", { d: `M${x0} ${f.y}h${tabW + 6}v12l-6 8H${x0}z`, fill: C.tab }));
      fr.append(node("text", { x: x0 + 8, y: f.y + 15, fill: C.text, "font-size": 12, "font-weight": 700 }, f.kind));
      if (f.label) fr.append(node("text", { x: x0 + tabW + 14, y: f.y + 15, fill: C.dim, "font-size": 12 }, `[${f.label}]`));
      for (const e of f.elses) {
        fr.append(node("path", { d: `M${x0} ${e.y}H${x1}`, stroke: C.frame, "stroke-dasharray": "5 4" }));
        if (e.label) fr.append(node("text", { x: x0 + 8, y: e.y + 15, fill: C.dim, "font-size": 12 }, `[${e.label}]`));
      }
      under.append(fr);
      return y + 10;
    }
    if (s.t === "divider") {
      const d = node("g", { "data-line": s.line, class: "seq-step" });
      d.append(node("path", { d: `M${PAD / 2} ${y - 6}H${right - PAD / 2}`, stroke: C.frame, "stroke-dasharray": "2 3" }));
      const w = width(s.text, 12, 600) + 20;
      d.append(node("rect", { x: right / 2 - w / 2, y: y - 18, width: w, height: 24, rx: 4, fill: C.tab }));
      d.append(node("text", { x: right / 2, y: y - 2, fill: C.text, "font-size": 12, "font-weight": 600, "text-anchor": "middle" }, s.text));
      g.append(d);
      return y + ROW - 6;
    }
    return s.t === "space" ? y + s.size * 16 : y;
  }
}

function kindLabel(kind: string): string {
  return kind === "actor" ? "Aktor · " : kind === "database" ? "DB · " : "";
}

function arrowHead(id: string, open: boolean): SVGMarkerElement {
  const m = node("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 8, markerHeight: 8, orient: "auto" });
  m.append(open ? node("path", { d: "M0 0L10 5 0 10", fill: "none", stroke: C.line, "stroke-width": 1.6 }) : node("path", { d: "M0 0L10 5 0 10z", fill: C.line }));
  return m;
}
