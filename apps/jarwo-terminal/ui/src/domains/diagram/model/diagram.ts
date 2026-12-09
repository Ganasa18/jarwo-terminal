// The diagram document and everything about it that is not drawing on
// screen: shape outlines, where a line leaves a shape, line routes, the
// Mermaid text an agent reads, and CREATE TABLE → tables. After Koma's
// diagram (aula-id/koma, Apache-2.0): its shape set (draw.io's) and its
// ideas — tables with keys, SQL import, Mermaid for the model — written
// again here for this window. Files saved before (box / round shapes) load.
import { uniqueId } from "@shared/helpers/id";
import type { DiagEdge, DiagNode, Diagram } from "@shared/api/types";

export const GRID = 16;
export const TABLE_HEAD = 30;
export const TABLE_ROW = 26;
export const GROUP_HEAD = 26;

export type Kind = DiagNode["shape"];
export type Arrow = NonNullable<DiagEdge["end"]>;
export type Route = NonNullable<DiagEdge["route"]>;

export const SHAPES: { kind: Kind; label: string; w: number; h: number }[] = [
  { kind: "rect", label: "Kotak", w: 140, h: 56 },
  { kind: "rounded", label: "Kotak bulat", w: 140, h: 56 },
  { kind: "ellipse", label: "Elips", w: 130, h: 70 },
  { kind: "diamond", label: "Pilihan", w: 140, h: 80 },
  { kind: "stadium", label: "Mulai / selesai", w: 140, h: 48 },
  { kind: "parallelogram", label: "Masukan", w: 150, h: 56 },
  { kind: "hexagon", label: "Persiapan", w: 150, h: 64 },
  { kind: "cylinder", label: "Database", w: 100, h: 80 },
  { kind: "document", label: "Dokumen", w: 130, h: 70 },
  { kind: "cloud", label: "Awan", w: 140, h: 84 },
  { kind: "triangle", label: "Segitiga", w: 100, h: 80 },
  { kind: "process", label: "Subproses", w: 150, h: 56 },
  { kind: "trapezoid", label: "Manual", w: 150, h: 56 },
  { kind: "text", label: "Teks", w: 120, h: 32 },
  { kind: "table", label: "Tabel", w: 210, h: TABLE_HEAD + 2 * TABLE_ROW },
];

export const COLORS = {
  fill: ["#1c1c22", "#20303a", "#1d2420", "#2c2618", "#1e1c26", "#2a1d1d"],
  stroke: ["#8a8c96", "#7fb7e0", "#8fc79f", "#d9a54a", "#9a8cd0", "#e08a8a"],
};

export const empty = (): Diagram => ({ nodes: [], edges: [] });

/** A file from the first version: `box` / `round` and nothing else. */
export function normalize(d: Diagram): Diagram {
  const old: Record<string, Kind> = { box: "rect", round: "stadium" };
  return {
    nodes: (d.nodes ?? []).map((n) => ({ ...n, shape: old[n.shape as string] ?? n.shape })),
    edges: (d.edges ?? []).map((e) => ({ ...e })),
    // An Urutan diagram is its text (domains/diagram/model/sequence.ts).
    ...(typeof d.sequence === "string" ? { sequence: d.sequence } : {}),
    ...(typeof d.from === "string" && d.from ? { from: d.from } : {}),
  };
}

export const snap = (v: number, on = true) => (on ? Math.round(v / GRID) * GRID : Math.round(v));

export function newId(prefix = "n"): string {
  return uniqueId(prefix);
}

/** The SVG path of a shape at its own origin. */
export function shapePath(kind: Kind, w: number, h: number): string {
  const s = Math.min(w * 0.2, h * 0.5);
  switch (kind) {
    case "rounded":
      return round(w, h, Math.min(12, h / 3));
    case "stadium":
      return round(w, h, h / 2);
    case "ellipse":
      return `M${w / 2} 0A${w / 2} ${h / 2} 0 1 1 ${w / 2} ${h}A${w / 2} ${h / 2} 0 1 1 ${w / 2} 0Z`;
    case "diamond":
      return `M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z`;
    case "triangle":
      return `M${w / 2} 0L${w} ${h}L0 ${h}Z`;
    case "parallelogram":
      return `M${s} 0H${w}L${w - s} ${h}H0Z`;
    case "trapezoid":
      return `M0 0H${w}L${w - s} ${h}H${s}Z`;
    case "hexagon":
      return `M${s} 0H${w - s}L${w} ${h / 2}L${w - s} ${h}H${s}L0 ${h / 2}Z`;
    case "cylinder": {
      const r = Math.min(h * 0.15, 14);
      return `M0 ${r}A${w / 2} ${r} 0 0 1 ${w} ${r}V${h - r}A${w / 2} ${r} 0 0 1 0 ${h - r}Z M0 ${r}A${w / 2} ${r} 0 0 0 ${w} ${r}`;
    }
    case "document": {
      const d = h * 0.12;
      return `M0 0H${w}V${h - d}C${w * 0.75} ${h - 3 * d} ${w * 0.25} ${h + d} 0 ${h - d}Z`;
    }
    case "cloud":
      return `M${w * 0.25} ${h * 0.8}C${w * 0.02} ${h * 0.8} ${w * 0.02} ${h * 0.42} ${w * 0.22} ${h * 0.4}C${w * 0.22} ${h * 0.08} ${w * 0.55} ${h * 0.02} ${w * 0.62} ${h * 0.25}C${w * 0.78} ${h * 0.1} ${w} ${h * 0.25} ${w * 0.9} ${h * 0.5}C${w * 1.02} ${h * 0.62} ${w * 0.95} ${h * 0.82} ${w * 0.78} ${h * 0.8}Z`;
    case "process":
      return `M0 0H${w}V${h}H0Z M${Math.min(14, w * 0.1)} 0V${h} M${w - Math.min(14, w * 0.1)} 0V${h}`;
    case "text":
      return "";
    default:
      return `M0 0H${w}V${h}H0Z`;
  }
}

function round(w: number, h: number, r: number): string {
  return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
}

function tableHeight(n: DiagNode): number {
  return TABLE_HEAD + Math.max(1, n.rows?.length ?? 0) * TABLE_ROW;
}

export function height(n: DiagNode): number {
  return n.shape === "table" ? tableHeight(n) : n.h;
}

type Side = "l" | "r" | "t" | "b";
interface Point { x: number; y: number }

const centre = (n: DiagNode): Point => ({ x: n.x + n.w / 2, y: n.y + height(n) / 2 });

/** Where a line between two shapes leaves `a`, and from which side. */
function exit(a: DiagNode, b: DiagNode, row?: string): { p: Point; side: Side } {
  const ca = centre(a);
  const cb = centre(b);
  const h = height(a);
  if (a.shape === "table" && row) {
    const i = Math.max(0, a.rows?.findIndex((r) => r.id === row) ?? 0);
    const y = a.y + TABLE_HEAD + i * TABLE_ROW + TABLE_ROW / 2;
    return cb.x >= ca.x ? { p: { x: a.x + a.w, y }, side: "r" } : { p: { x: a.x, y }, side: "l" };
  }
  const dx = cb.x - ca.x;
  const dy = cb.y - ca.y;
  // Sideways when the other shape is more beside than above / below.
  if (Math.abs(dx) * h > Math.abs(dy) * a.w) return dx >= 0 ? { p: { x: a.x + a.w, y: ca.y }, side: "r" } : { p: { x: a.x, y: ca.y }, side: "l" };
  return dy >= 0 ? { p: { x: ca.x, y: a.y + h }, side: "b" } : { p: { x: ca.x, y: a.y }, side: "t" };
}

/** The line's path, and where its label goes. */
export function edgePath(e: DiagEdge, a: DiagNode, b: DiagNode): { d: string; mid: Point } {
  const s = exit(a, b, e.fromRow);
  const t = exit(b, a, e.toRow);
  const route = e.route ?? "orthogonal";
  if (route === "straight") return { d: `M${s.p.x} ${s.p.y}L${t.p.x} ${t.p.y}`, mid: { x: (s.p.x + t.p.x) / 2, y: (s.p.y + t.p.y) / 2 } };
  const out = (p: Point, side: Side, len: number): Point => ({ x: p.x + (side === "r" ? len : side === "l" ? -len : 0), y: p.y + (side === "b" ? len : side === "t" ? -len : 0) });
  if (route === "curved") {
    const len = Math.max(40, Math.hypot(t.p.x - s.p.x, t.p.y - s.p.y) / 3);
    const c1 = out(s.p, s.side, len);
    const c2 = out(t.p, t.side, len);
    return { d: `M${s.p.x} ${s.p.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${t.p.x} ${t.p.y}`, mid: { x: (s.p.x + t.p.x) / 2, y: (s.p.y + t.p.y) / 2 } };
  }
  // Right angles: out of the side, across halfway, into the other side.
  const a1 = out(s.p, s.side, 16);
  const b1 = out(t.p, t.side, 16);
  const flat = (side: Side) => side === "l" || side === "r";
  let pts: Point[];
  if (flat(s.side) && flat(t.side)) {
    const mx = (a1.x + b1.x) / 2;
    pts = [s.p, { x: mx, y: s.p.y }, { x: mx, y: t.p.y }, t.p];
  } else if (!flat(s.side) && !flat(t.side)) {
    const my = (a1.y + b1.y) / 2;
    pts = [s.p, { x: s.p.x, y: my }, { x: t.p.x, y: my }, t.p];
  } else if (flat(s.side)) {
    pts = [s.p, { x: t.p.x, y: s.p.y }, t.p];
  } else {
    pts = [s.p, { x: s.p.x, y: t.p.y }, t.p];
  }
  const mid = pts.length === 4 ? { x: (pts[1].x + pts[2].x) / 2, y: (pts[1].y + pts[2].y) / 2 } : pts[1];
  return { d: `M${pts.map((p) => `${p.x} ${p.y}`).join("L")}`, mid };
}

/** Shapes inside a group's box move with it. */
export function inside(group: DiagNode, n: DiagNode): boolean {
  return n.id !== group.id && n.x >= group.x && n.y >= group.y && n.x + n.w <= group.x + group.w && n.y + height(n) <= group.y + group.h;
}

// ---- Mermaid, for the agent ----

const MERMAID: Partial<Record<Kind, [string, string]>> = {
  rect: ["[", "]"], rounded: ["(", ")"], stadium: ["([", "])"], diamond: ["{", "}"], ellipse: ["((", "))"],
  hexagon: ["{{", "}}"], cylinder: ["[(", ")]"], parallelogram: ["[/", "/]"], trapezoid: ["[/", "\\]"], process: ["[[", "]]"],
  document: [">", "]"], cloud: ["(", ")"], triangle: ["[", "]"], text: ["[", "]"],
};

const quote = (s: string) => `"${s.replace(/"/g, "'").replace(/\n/g, " ")}"`;

/** What an agent reads: the flow and the tables as Mermaid (one block
 *  each — a Mermaid block holds one kind of diagram), then the notes. */
export function toMarkdown(d: Diagram, name: string): string {
  const out = [`# Diagram: ${name}`, ""];
  for (const block of toMermaid(d)) out.push("```mermaid", block, "```", "");
  const notes = d.nodes.filter((n) => n.note);
  if (notes.length) {
    out.push("## Catatan");
    for (const n of notes) out.push(`- **${(n.text || n.shape).replace(/\n/g, " ")}**: ${n.note!.replace(/\n/g, " ")}`);
  }
  return out.join("\n");
}

/** The diagram as Mermaid blocks: a flowchart, and the tables as an ER diagram. */
function toMermaid(d: Diagram): string[] {
  const ids = new Map(d.nodes.map((n, i) => [n.id, `n${i}`]));
  const shapes = d.nodes.filter((n) => n.shape !== "table" && n.shape !== "group");
  const groups = d.nodes.filter((n) => n.shape === "group");
  const tables = d.nodes.filter((n) => n.shape === "table");
  const out: string[] = [];
  const blocks: string[] = [];
  const flowEdges = d.edges.filter((e) => !isTable(d, e.from) || !isTable(d, e.to));
  if (shapes.length) {
    out.push("flowchart TD");
    const placed = new Set<string>();
    for (const g of groups) {
      const members = shapes.filter((n) => inside(g, n));
      if (!members.length) continue;
      out.push(`  subgraph ${ids.get(g.id)}[${quote(g.text || "Group")}]`);
      for (const n of members) {
        out.push(`    ${node(n, ids)}`);
        placed.add(n.id);
      }
      out.push("  end");
    }
    for (const n of shapes) if (!placed.has(n.id)) out.push(`  ${node(n, ids)}`);
    for (const e of flowEdges) {
      const arrow = e.dashed ? (e.end === "none" ? "-.-" : "-.->") : e.end === "none" ? "---" : "-->";
      const label = e.label ? `|${quote(e.label)}|` : "";
      out.push(`  ${ids.get(e.from)} ${arrow}${label} ${ids.get(e.to)}`);
    }
    blocks.push(out.splice(0).join("\n"));
  }
  if (tables.length) {
    out.push("erDiagram");
    for (const t of tables) {
      out.push(`  ${safe(t.text)} {`);
      for (const r of t.rows ?? []) out.push(`    ${safe(r.type || "text")} ${safe(r.name)}${r.key ? ` ${r.key.toUpperCase().replace("PK,FK", "PK, FK")}` : ""}`);
      out.push("  }");
    }
    for (const e of d.edges.filter((x) => isTable(d, x.from) && isTable(d, x.to))) {
      const a = d.nodes.find((n) => n.id === e.from)!;
      const b = d.nodes.find((n) => n.id === e.to)!;
      out.push(`  ${safe(b.text)} ||--o{ ${safe(a.text)} : ${quote(e.label || "relasi")}`);
    }
    blocks.push(out.join("\n"));
  }
  return blocks;
}

function node(n: DiagNode, ids: Map<string, string>): string {
  const [open, close] = MERMAID[n.shape] ?? ["[", "]"];
  return `${ids.get(n.id)}${open}${quote(n.text || " ")}${close}`;
}

const safe = (s: string) => (s || "x").replace(/[^\p{L}\p{N}_]/gu, "_");
const isTable = (d: Diagram, id: string) => d.nodes.find((n) => n.id === id)?.shape === "table";

// ---- CREATE TABLE → tables and their foreign keys ----

interface SqlResult { tables: DiagNode[]; edges: DiagEdge[]; columns: number }

export function fromSql(text: string, at: { x: number; y: number }): SqlResult {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
  const tables: DiagNode[] = [];
  const refs: { table: DiagNode; row: string; ref: string; refCol: string }[] = [];
  const re = /create\s+table\s+(?:if\s+not\s+exists\s+)?([`"[\]\w.]+)\s*\(/gi;
  let m: RegExpExecArray | null;
  let columns = 0;
  while ((m = re.exec(clean))) {
    const body = balanced(clean, re.lastIndex);
    const name = unquote(m[1].split(".").pop()!);
    const table: DiagNode = { id: newId("t"), shape: "table", text: name, x: 0, y: 0, w: 220, h: 0, rows: [] };
    const pk = new Set<string>();
    for (const part of splitTop(body)) {
      const p = part.trim();
      const tablePk = p.match(/^(?:constraint\s+\S+\s+)?primary\s+key\s*\(([^)]*)\)/i);
      if (tablePk) {
        tablePk[1].split(",").forEach((c) => pk.add(unquote(c.trim()).toLowerCase()));
        continue;
      }
      const tableFk = p.match(/^(?:constraint\s+\S+\s+)?foreign\s+key\s*\(([^)]*)\)\s*references\s+([`"[\]\w.]+)\s*(?:\(([^)]*)\))?/i);
      if (tableFk) {
        refs.push({ table, row: unquote(tableFk[1].trim()), ref: unquote(tableFk[2].split(".").pop()!), refCol: unquote(tableFk[3]?.trim() ?? "") });
        continue;
      }
      if (/^(constraint|unique|check|index|key)\b/i.test(p)) continue;
      const col = p.match(/^([`"[\]\w]+)\s+([\w]+(?:\s*\([^)]*\))?)(.*)$/s);
      if (!col) continue;
      const colName = unquote(col[1]);
      const rest = col[3];
      const ref = rest.match(/references\s+([`"[\]\w.]+)\s*(?:\(([^)]*)\))?/i);
      table.rows!.push({ id: newId("r"), name: colName, type: col[2].toLowerCase().replace(/\s+/g, ""), key: /primary\s+key/i.test(rest) ? "pk" : undefined });
      if (ref) refs.push({ table, row: colName, ref: unquote(ref[1].split(".").pop()!), refCol: unquote(ref[2]?.trim() ?? "") });
      columns++;
    }
    for (const r of table.rows!) if (pk.has(r.name.toLowerCase())) r.key = "pk";
    tables.push(table);
  }
  const edges: DiagEdge[] = [];
  for (const r of refs) {
    const target = tables.find((t) => t.text.toLowerCase() === r.ref.toLowerCase());
    const row = r.table.rows!.find((x) => x.name.toLowerCase() === r.row.toLowerCase());
    if (!target || !row) continue;
    row.key = row.key === "pk" ? "pk,fk" : "fk";
    const targetRow = target.rows!.find((x) => x.name.toLowerCase() === (r.refCol || "id").toLowerCase()) ?? target.rows!.find((x) => x.key?.includes("pk"));
    edges.push({ from: r.table.id, to: target.id, fromRow: row.id, toRow: targetRow?.id, route: "orthogonal", start: "many", end: "one" });
  }
  // A grid of tables, three to a row.
  tables.forEach((t, i) => {
    t.x = snap(at.x + (i % 3) * 280);
    t.y = snap(at.y + Math.floor(i / 3) * 260);
    t.h = tableHeight(t);
  });
  return { tables, edges, columns };
}

function balanced(text: string, from: number): string {
  let depth = 1;
  for (let i = from; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return text.slice(from, i);
  }
  return text.slice(from);
}

function splitTop(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "(") depth++;
    else if (body[i] === ")") depth--;
    else if (body[i] === "," && depth === 0) {
      out.push(body.slice(start, i));
      start = i + 1;
    }
  }
  out.push(body.slice(start));
  return out.filter((p) => p.trim());
}

const unquote = (s: string) => s.replace(/^[`"[]|[`"\]]$/g, "");
