// One history row's piece of the graph (model/git-graph.ts) as SVG: lanes
// straight through, bends into and out of the dot, the dot itself.
import type { GraphRow } from "../../../model/git-graph";

const SVG = "http://www.w3.org/2000/svg";
/** Lane spacing and the row's height, in px. */
export const LANE = 14;
const H = 30;
const MID = H / 2;
/** Lane colours, round. */
const COLOURS = ["#a99be0", "#7fb7e0", "#7f9e88", "#d9a54a", "#e0827f", "#6cc3c0"];

const x = (lane: number) => 8 + lane * LANE;
const colour = (lane: number) => COLOURS[lane % COLOURS.length];

function path(d: string, lane: number): SVGPathElement {
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", d);
  p.setAttribute("stroke", colour(lane));
  return p;
}

/** `width` lanes wide (the widest row nearby, so the columns line up). */
export function graphCell(row: GraphRow, width: number, dashed: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  const w = 16 + (width - 1) * LANE;
  svg.setAttribute("viewBox", `0 0 ${w} ${H}`);
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(H));
  svg.setAttribute("class", "gitp-graph");
  for (const l of row.top) svg.append(path(`M${x(l)} 0V${MID}`, l));
  for (const l of row.bottom) svg.append(path(`M${x(l)} ${MID}V${H}`, l));
  for (const l of row.joins) svg.append(path(`M${x(l)} 0C${x(l)} ${MID * 0.6} ${x(row.lane)} ${MID * 0.5} ${x(row.lane)} ${MID}`, l));
  for (const l of row.forks) svg.append(path(`M${x(row.lane)} ${MID}C${x(row.lane)} ${MID * 1.5} ${x(l)} ${MID * 1.4} ${x(l)} ${H}`, l));
  const dot = document.createElementNS(SVG, "circle");
  dot.setAttribute("cx", String(x(row.lane)));
  dot.setAttribute("cy", String(MID));
  dot.setAttribute("r", "4.5");
  dot.setAttribute("stroke", colour(row.lane));
  dot.setAttribute("class", dashed ? "wip" : "");
  dot.setAttribute("fill", dashed ? "var(--term-bg)" : colour(row.lane));
  svg.append(dot);
  return svg;
}
