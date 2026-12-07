// The diagram's properties panel (right): what is selected — a shape (size,
// colours, note), a table (its columns), a line (label, route, ends),
// several shapes (align, spread) — or tips when nothing is.
import { COLORS, height, SHAPES } from "../../model/diagram";
import type { DiagramCanvas } from "../diagram-canvas/diagram-canvas";
import { el } from "@shared/helpers/dom";
import type { DiagEdge, DiagNode, DiagRow } from "@shared/api/types";
import { newId } from "../../model/diagram";

const ROUTES: [NonNullable<DiagEdge["route"]>, string][] = [["straight", "Lurus"], ["orthogonal", "Siku"], ["curved", "Lengkung"]];
const ENDS: [NonNullable<DiagEdge["end"]>, string][] = [["none", "—"], ["arrow", "▶"], ["open", "▷"], ["diamond", "◆"], ["dot", "●"], ["one", "1"], ["many", "n"]];

export class DiagramProps {
  readonly root = el("aside", "dprops gprops");

  constructor(private canvas: DiagramCanvas) {}

  /** Changes one thing, remembered for undo, drawn and saved. */
  private change(run: () => void): void {
    this.canvas.remember();
    run();
    this.canvas.commit();
  }

  focusLabel(): void {
    this.root.querySelector<HTMLInputElement>(".gp-label")?.focus();
  }

  paint(): void {
    const c = this.canvas;
    const nodes = c.selectedNodes();
    if (c.selectedEdge !== null && c.doc.edges[c.selectedEdge]) return this.edge(c.doc.edges[c.selectedEdge]);
    if (nodes.length > 1) return this.many(nodes);
    if (nodes.length === 1) return this.node(nodes[0]);
    this.root.replaceChildren(
      el("b", "", "Diagram"),
      el("span", "dp-sel", `${c.doc.nodes.length} bentuk · ${c.doc.edges.length} garis`),
      tips([
        "Seret bentuk dari kiri, atau klik untuk menaruh di tengah.",
        "Pilih bentuk → tarik titik di sisinya ke bentuk lain untuk menyambung.",
        "Klik dua kali untuk menulis. Shift-klik atau tarik kotak untuk memilih banyak.",
        "Ctrl+Z / Ctrl+Y · Ctrl+C / V / D · Delete · Ctrl+scroll = zoom · Spasi+seret = geser.",
      ]),
    );
  }

  private node(n: DiagNode): void {
    const out: HTMLElement[] = [el("b", "dp-title", n.text.split("\n")[0] || name(n)), el("span", "dp-sel", name(n))];
    out.push(group("Ukuran"));
    const kv = el("div", "kv");
    for (const [key, label] of [["x", "X"], ["y", "Y"], ["w", "W"], ["h", "H"]] as const) {
      if (key === "h" && n.shape === "table") {
        kv.append(field(label, String(height(n)), null));
        continue;
      }
      kv.append(field(label, String(Math.round(n[key])), (v) => this.change(() => (n[key] = Math.max(key === "w" || key === "h" ? 24 : -99999, Number(v) || 0)))));
    }
    out.push(kv);
    if (n.shape !== "text") {
      out.push(group("Isi"), swatches(COLORS.fill, n.fill, (v) => this.change(() => (n.fill = v))));
      out.push(group("Garis tepi"), swatches(COLORS.stroke, n.stroke, (v) => this.change(() => (n.stroke = v))));
    }
    if (n.shape === "table") out.push(...this.columns(n));
    out.push(group("Catatan"));
    const note = el("textarea", "vin dp-in");
    note.rows = 4;
    note.placeholder = "Ikut terkirim ke agen bersama bentuk ini";
    note.value = n.note ?? "";
    note.addEventListener("change", () => this.change(() => (n.note = note.value.trim() || undefined)));
    out.push(note);
    this.root.replaceChildren(...out);
  }

  /** A table's columns, one per line: `name type pk|fk`. */
  private columns(n: DiagNode): HTMLElement[] {
    const box = el("textarea", "vin dp-in mono");
    box.rows = Math.min(12, Math.max(4, (n.rows?.length ?? 0) + 1));
    box.value = (n.rows ?? []).map((r) => [r.name, r.type ?? "", r.key ?? ""].filter(Boolean).join(" ")).join("\n");
    box.spellcheck = false;
    box.addEventListener("change", () => this.change(() => {
      const old = new Map((n.rows ?? []).map((r) => [r.name.toLowerCase(), r]));
      n.rows = box.value.split("\n").map((line) => line.trim()).filter(Boolean).map((line): DiagRow => {
        const [nm, ...rest] = line.split(/\s+/);
        const key = rest.find((p) => /^(pk|fk|pk,fk)$/i.test(p))?.toLowerCase() as DiagRow["key"];
        const type = rest.filter((p) => !/^(pk|fk|pk,fk)$/i.test(p)).join(" ") || undefined;
        // Kept ids keep the lines attached to these columns.
        return { id: old.get(nm.toLowerCase())?.id ?? newId("r"), name: nm, type, key };
      });
      const ids = new Set(n.rows.map((r) => r.id));
      for (const e of this.canvas.doc.edges) {
        if (e.from === n.id && e.fromRow && !ids.has(e.fromRow)) e.fromRow = undefined;
        if (e.to === n.id && e.toRow && !ids.has(e.toRow)) e.toRow = undefined;
      }
    }));
    return [group("Kolom (nama tipe pk/fk, satu per baris)"), box];
  }

  private edge(e: DiagEdge): void {
    const label = el("input", "vin gp-label");
    label.placeholder = "Label garis (mis. ya / tidak)";
    label.value = e.label ?? "";
    label.addEventListener("change", () => this.change(() => (e.label = label.value.trim() || undefined)));
    const dashed = el("button", `btn${e.dashed ? " pri" : ""}`, e.dashed ? "Putus-putus" : "Utuh");
    dashed.type = "button";
    dashed.addEventListener("click", () => this.change(() => (e.dashed = !e.dashed)));
    this.root.replaceChildren(
      el("b", "dp-title", "Garis"),
      el("span", "dp-sel", `${this.canvas.node(e.from)?.text || "?"} → ${this.canvas.node(e.to)?.text || "?"}`),
      group("Label"), label,
      group("Jalur"), seg(ROUTES, e.route ?? "orthogonal", (v) => this.change(() => (e.route = v))),
      group("Ujung awal"), seg(ENDS, e.start ?? "none", (v) => this.change(() => (e.start = v))),
      group("Ujung akhir"), seg(ENDS, e.end ?? "arrow", (v) => this.change(() => (e.end = v))),
      group("Garis"), dashed,
      group("Warna"), swatches(COLORS.stroke, e.color, (v) => this.change(() => (e.color = v))),
    );
  }

  private many(nodes: DiagNode[]): void {
    const act = (label: string, run: () => void) => {
      const b = el("button", "btn", label);
      b.type = "button";
      b.addEventListener("click", () => this.change(run));
      return b;
    };
    const minX = Math.min(...nodes.map((n) => n.x));
    const maxR = Math.max(...nodes.map((n) => n.x + n.w));
    const minY = Math.min(...nodes.map((n) => n.y));
    const midX = (minX + maxR) / 2;
    const spread = (axis: "x" | "y") => () => {
      const sorted = [...nodes].sort((a, b) => a[axis] - b[axis]);
      const size = (n: DiagNode) => (axis === "x" ? n.w : height(n));
      const first = sorted[0][axis];
      const last = sorted[sorted.length - 1][axis] + size(sorted[sorted.length - 1]);
      const gap = (last - first - sorted.reduce((s, n) => s + size(n), 0)) / Math.max(1, sorted.length - 1);
      let at = first;
      for (const n of sorted) {
        n[axis] = Math.round(at);
        at += size(n) + gap;
      }
    };
    const grid = el("div", "gp-grid");
    grid.append(
      act("Rata kiri", () => nodes.forEach((n) => (n.x = minX))),
      act("Rata tengah", () => nodes.forEach((n) => (n.x = Math.round(midX - n.w / 2)))),
      act("Rata atas", () => nodes.forEach((n) => (n.y = minY))),
      act("Sebar ↔", spread("x")),
      act("Sebar ↕", spread("y")),
    );
    this.root.replaceChildren(
      el("b", "dp-title", `${nodes.length} bentuk dipilih`),
      group("Susun"), grid,
      group("Isi"), swatches(COLORS.fill, undefined, (v) => this.change(() => nodes.forEach((n) => (n.fill = v)))),
      group("Garis tepi"), swatches(COLORS.stroke, undefined, (v) => this.change(() => nodes.forEach((n) => (n.stroke = v)))),
    );
  }
}

function name(n: DiagNode): string {
  return n.shape === "group" ? "Grup" : SHAPES.find((s) => s.kind === n.shape)?.label ?? n.shape;
}

function group(title: string): HTMLElement {
  return el("div", "dp-grp", title);
}

function tips(lines: string[]): HTMLElement {
  const box = el("div", "gp-tips");
  for (const line of lines) box.append(el("p", "", line));
  return box;
}

function field(label: string, value: string, set: ((v: string) => void) | null): HTMLElement {
  const cell = el("label", "gp-field");
  const input = el("input");
  input.value = value;
  input.disabled = !set;
  input.inputMode = "numeric";
  if (set) input.addEventListener("change", () => set(input.value));
  cell.append(el("span", "", label), input);
  return cell;
}

function swatches(colours: string[], current: string | undefined, set: (v: string) => void): HTMLElement {
  const row = el("div", "gp-sw");
  for (const c of colours) {
    const b = el("button", c === current ? "on" : "");
    b.type = "button";
    b.style.background = c;
    b.title = c;
    b.addEventListener("click", () => set(c));
    row.append(b);
  }
  return row;
}

function seg<T extends string>(options: [T, string][], current: T, set: (v: T) => void): HTMLElement {
  const box = el("div", "seg gp-seg");
  for (const [value, label] of options) {
    const b = el("button", value === current ? "on" : "", label);
    b.type = "button";
    if (value !== current) b.addEventListener("click", () => set(value));
    box.append(b);
  }
  return box;
}
