// Diagram → Urutan, on screen: the text on the left (line numbers, syntax
// colours, wrong lines marked), the picture on the right, drawn again as the
// text changes — participants on top and at the bottom, lifelines,
// activations, messages, notes, fragments, as websequencediagrams.com draws
// them. The line the cursor is on lights up in the picture. The picture's
// colours are fixed (like the other diagrams), so its PNG looks the same.
import { el } from "@shared/helpers/dom";
import { parse, type Sequence } from "../../model/sequence";
import { draw } from "./parts/sequence-svg";
import { colour } from "./parts/syntax";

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
