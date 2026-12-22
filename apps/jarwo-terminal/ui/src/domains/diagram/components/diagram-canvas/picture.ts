// A diagram as a PNG without the page: the flow drawn the way the canvas draws
// it (parts/render.ts), an Urutan the way the sequence view does. The canvas's
// own PNG for an agent, and the Chat card's picture of what an agent wrote.
import type { Diagram } from "@shared/api/types";
import { height } from "../../model/diagram";
import { parse } from "../../model/sequence";
import { draw } from "../sequence/parts/sequence-svg";
import { drawLayer } from "./parts/render";
import { markerDefs, SVG, svg } from "./parts/svg";

/** Same as the screen when the page is not there to ask. */
const INK = "#d6d6de";
const DIM = "#7c7c88";

/** An SVG drawn onto a canvas: base64 PNG. */
export async function rasterize(picture: SVGSVGElement, w: number, h: number, scale: number): Promise<string> {
  // A data: URL: the window's CSP allows images from 'self' and data: only.
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(picture))}`;
  const img = new Image();
  await new Promise((ok, fail) => {
    img.onload = ok;
    img.onerror = fail;
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL("image/png").split(",")[1];
}

/** A flow's shapes and lines, nothing selected, on the canvas's dark ground ("" when empty). */
export async function flowPng(doc: Diagram, ink = INK, dim = DIM): Promise<string> {
  const nodes = doc.nodes;
  if (!nodes.length) return "";
  const pad = 24;
  const x0 = Math.min(...nodes.map((n) => n.x)) - pad;
  const y0 = Math.min(...nodes.map((n) => n.y)) - pad;
  const x1 = Math.max(...nodes.map((n) => n.x + n.w)) + pad;
  const y1 = Math.max(...nodes.map((n) => n.y + height(n))) + pad;
  const [w, h] = [x1 - x0, y1 - y0];
  const picture = svg("svg", { xmlns: SVG, width: w, height: h, viewBox: `${x0} ${y0} ${w} ${h}` });
  picture.append(markerDefs(), svg("rect", { x: x0, y: y0, width: w, height: h, fill: "#0b0b0e" }), drawLayer({ doc, selected: new Set(), selectedEdge: null, ink, dim }));
  return rasterize(picture, w, h, Math.min(2, 2400 / Math.max(w, h)));
}

/** An Urutan's picture (its colours are fixed). */
export async function sequencePng(picture: SVGSVGElement): Promise<string> {
  return rasterize(picture, Number(picture.getAttribute("width")), Number(picture.getAttribute("height")), 2);
}

/** Whichever the diagram is ("" when there is nothing to draw). */
export function diagramPng(doc: Diagram): Promise<string> {
  return typeof doc.sequence === "string" ? sequencePng(draw(parse(doc.sequence))) : flowPng(doc);
}
