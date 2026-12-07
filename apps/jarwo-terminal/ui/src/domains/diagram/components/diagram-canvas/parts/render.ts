// The diagram drawn as SVG: groups under, then lines, then shapes and tables,
// the selection's handles, and what a drag is drawing. Colours are written
// onto the SVG itself, so the same drawing becomes the agent's PNG.
import type { DiagEdge, DiagNode, Diagram } from "@shared/api/types";
import { edgePath, GROUP_HEAD, height, shapePath, TABLE_HEAD, TABLE_ROW, type Arrow } from "../../../model/diagram";
import { svg } from "./svg";

const ACCENT = "#3d8bfd";

export interface RenderInput {
  doc: Diagram;
  selected: Set<string>;
  selectedEdge: number | null;
  /** A line being dragged out from a shape, or a selection marquee. */
  link?: { from: string; at: { x: number; y: number } };
  marquee?: { start: { x: number; y: number }; at: { x: number; y: number } };
  ink: string;
  dim: string;
}

export function drawLayer(input: RenderInput): SVGGElement {
  const { doc, selected } = input;
  const layer = svg("g");
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  for (const n of doc.nodes.filter((x) => x.shape === "group")) layer.append(group(n, selected.has(n.id)));
  doc.edges.forEach((e, i) => {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (a && b) layer.append(edge(e, i, a, b, input));
  });
  for (const n of doc.nodes.filter((x) => x.shape !== "group")) layer.append(n.shape === "table" ? table(n, selected.has(n.id), input) : shape(n, selected.has(n.id), input.ink));
  const one = selected.size === 1 ? byId.get([...selected][0]) : undefined;
  if (one) layer.append(handles(one));
  if (input.link) {
    const from = byId.get(input.link.from)!;
    const f = { x: from.x + from.w / 2, y: from.y + height(from) / 2 };
    layer.append(svg("line", { x1: f.x, y1: f.y, x2: input.link.at.x, y2: input.link.at.y, stroke: ACCENT, "stroke-width": 1.6, "stroke-dasharray": "5 4" }));
  }
  if (input.marquee) {
    const m = input.marquee;
    layer.append(svg("rect", { x: Math.min(m.start.x, m.at.x), y: Math.min(m.start.y, m.at.y), width: Math.abs(m.at.x - m.start.x), height: Math.abs(m.at.y - m.start.y), fill: "rgb(61 139 253 / 0.08)", stroke: ACCENT, "stroke-dasharray": "4 3" }));
  }
  return layer;
}

/** Text, one line or several, centred on (x, y) unless `anchor` says otherwise. */
function label(text: string, x: number, y: number, ink: string, size = 12.5, weight = 400, anchor = "middle"): SVGTextElement {
  const t = svg("text", { x, y, fill: ink, "font-size": size, "font-weight": weight, "text-anchor": anchor, "dominant-baseline": "middle", "font-family": "Segoe UI, system-ui, sans-serif" });
  const lines = text.split("\n");
  if (lines.length === 1) t.textContent = text;
  else lines.forEach((line, i) => {
    const span = svg("tspan", { x, dy: i === 0 ? `${-(lines.length - 1) * 0.6}em` : "1.2em" });
    span.textContent = line;
    t.append(span);
  });
  return t;
}

function shape(n: DiagNode, on: boolean, ink: string): SVGGElement {
  const g = svg("g", { transform: `translate(${n.x} ${n.y})`, "data-id": n.id, class: "dg-node" });
  if (n.shape !== "text") g.append(svg("path", { d: shapePath(n.shape, n.w, n.h), fill: n.fill ?? "#1c1c22", stroke: on ? ACCENT : n.stroke ?? "#8a8c96", "stroke-width": on ? 2 : 1.3 }));
  else g.append(svg("rect", { width: n.w, height: n.h, fill: "transparent", stroke: on ? ACCENT : "none", "stroke-dasharray": "3 3" }));
  g.append(label(n.text, n.w / 2, n.h / 2, ink));
  if (n.note) g.append(svg("circle", { cx: n.w - 6, cy: 6, r: 3.5, fill: "#d9a54a" }));
  return g;
}

function group(n: DiagNode, on: boolean): SVGGElement {
  const g = svg("g", { transform: `translate(${n.x} ${n.y})`, "data-id": n.id, class: "dg-node dg-group" });
  g.append(svg("rect", { width: n.w, height: n.h, rx: 8, fill: n.fill ?? "rgb(127 183 224 / 0.04)", stroke: on ? ACCENT : n.stroke ?? "rgb(127 183 224 / 0.45)", "stroke-dasharray": "5 4", "stroke-width": on ? 2 : 1.2 }));
  g.append(svg("rect", { width: n.w, height: GROUP_HEAD, fill: "transparent", class: "dg-grip" }));
  g.append(label(n.text, 12, GROUP_HEAD / 2 + 1, n.stroke ?? "#7fb7e0", 12, 600, "start"));
  return g;
}

function table(n: DiagNode, on: boolean, { ink, dim }: RenderInput): SVGGElement {
  const g = svg("g", { transform: `translate(${n.x} ${n.y})`, "data-id": n.id, class: "dg-node dg-table" });
  g.append(svg("rect", { width: n.w, height: height(n), rx: 6, fill: n.fill ?? "#16181d", stroke: on ? ACCENT : n.stroke ?? "#6e8aa8", "stroke-width": on ? 2 : 1.2 }));
  g.append(svg("path", { d: `M6 0H${n.w - 6}A6 6 0 0 1 ${n.w} 6V${TABLE_HEAD}H0V6A6 6 0 0 1 6 0Z`, fill: "#20303a" }));
  g.append(label(n.text, 12, TABLE_HEAD / 2, ink, 12, 700, "start"));
  (n.rows ?? []).forEach((r, i) => {
    const y = TABLE_HEAD + i * TABLE_ROW;
    if (i) g.append(svg("line", { x1: 0, x2: n.w, y1: y, y2: y, stroke: "rgb(255 255 255 / 0.05)" }));
    const key = r.key?.includes("pk") ? "PK" : r.key === "fk" ? "FK" : "";
    if (key) g.append(label(key, 12, y + TABLE_ROW / 2, key === "PK" ? "#d9a54a" : "#7fb7e0", 9.5, 700, "start"));
    g.append(label(r.name, 36, y + TABLE_ROW / 2, ink, 12, 400, "start"));
    g.append(label(r.type ?? "", n.w - 10, y + TABLE_ROW / 2, dim, 11, 400, "end"));
    g.append(svg("rect", { x: 0, y, width: n.w, height: TABLE_ROW, fill: "transparent", "data-row": r.id, class: "dg-row" }));
  });
  return g;
}

function edge(e: DiagEdge, i: number, a: DiagNode, b: DiagNode, input: RenderInput): SVGGElement {
  const { d, mid } = edgePath(e, a, b);
  const on = input.selectedEdge === i;
  const colour = on ? ACCENT : e.color ?? "#8a8c96";
  const g = svg("g", { "data-edge": i, class: "dg-edge" });
  // A wide invisible stroke: the line is easy to click.
  g.append(svg("path", { d, fill: "none", stroke: "transparent", "stroke-width": 12 }));
  const line = svg("path", { d, fill: "none", stroke: colour, "stroke-width": on ? 2 : 1.4 });
  if (e.dashed) line.setAttribute("stroke-dasharray", "6 4");
  const marker = (m?: Arrow) => (m && m !== "none" ? `url(#dg-${m})` : "");
  if (marker(e.start ?? "none")) line.setAttribute("marker-start", marker(e.start));
  if (marker(e.end ?? "arrow")) line.setAttribute("marker-end", marker(e.end ?? "arrow"));
  g.append(line);
  if (e.label) {
    const w = e.label.length * 6.4 + 10;
    g.append(svg("rect", { x: mid.x - w / 2, y: mid.y - 9, width: w, height: 18, rx: 4, fill: "#0b0b0e" }));
    g.append(label(e.label, mid.x, mid.y, input.dim));
  }
  return g;
}

/** The selected shape's resize corners and the dots a line is dragged from. */
function handles(n: DiagNode): SVGGElement {
  const g = svg("g");
  const h = height(n);
  const corners: [string, number, number][] = [["nw", n.x, n.y], ["ne", n.x + n.w, n.y], ["sw", n.x, n.y + h], ["se", n.x + n.w, n.y + h]];
  for (const [c, x, y] of corners) g.append(svg("rect", { x: x - 4, y: y - 4, width: 8, height: 8, fill: "#fff", stroke: ACCENT, "stroke-width": 1.5, "data-resize": c, class: `dg-h dg-${c}` }));
  if (n.shape === "group") return g;
  // Where a line starts: the four sides, or each column of a table.
  const ports: [number, number, string?][] = n.shape === "table"
    ? (n.rows ?? []).flatMap((r, i) => [[n.x + n.w, n.y + TABLE_HEAD + i * TABLE_ROW + TABLE_ROW / 2, r.id], [n.x, n.y + TABLE_HEAD + i * TABLE_ROW + TABLE_ROW / 2, r.id]] as [number, number, string][])
    : [[n.x + n.w / 2, n.y - 12], [n.x + n.w + 12, n.y + h / 2], [n.x + n.w / 2, n.y + h + 12], [n.x - 12, n.y + h / 2]];
  for (const [x, y, row] of ports) {
    const dot = svg("circle", { cx: x, cy: y, r: n.shape === "table" ? 4 : 5, fill: "#0b0b0e", stroke: ACCENT, "stroke-width": 1.5, "data-port": n.id, class: "dg-port" });
    if (row) dot.setAttribute("data-row", row);
    g.append(dot);
  }
  return g;
}
