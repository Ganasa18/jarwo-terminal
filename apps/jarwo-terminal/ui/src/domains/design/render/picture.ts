// A picture of a layer, from the document alone: its CSS as HTML inside an SVG
// image, drawn on a canvas. Nothing is loaded and no page runs, so a hundred
// screens cost little. A data: URL, since the window's CSP refuses blob: images.
const dashHtmlOf = (n: DrawNode) => (outlineOverlay(n) ? shapeHtml(n) : "");
import { resolved } from "../model/components";
import { css, styleText, textHtml, tokenVars, shapeHtml, outlineOverlay, overHtml, type DrawDoc, type DrawNode } from "../model/document";

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function html(doc: DrawDoc, n: DrawNode, parent: DrawNode | null): string {
  if (n.slice) return "";
  const vars = !parent || n.mode ? tokenVars(doc, n.mode ?? doc.preview ?? "light") : {};
  // A picture is still: the end state of any animation.
  const style = { ...vars, ...css(n, parent, doc), ...(parent ? {} : { left: "0", top: "0" }), animation: "none" };
  const inner = n.type === "vector" ? shapeHtml(n) : n.type === "text" ? textHtml(n, esc) : dashHtmlOf(n) + (n.children ?? []).map((c) => html(doc, c, n)).join("") + overHtml(n);
  return `<div style="${esc(styleText(style))}">${inner}</div>`;
}

/** A layer as an SVG document (its HTML inside): what "Export SVG" writes. */
export function svgOf(doc: DrawDoc, n: DrawNode): string {
  const w = Math.max(1, Math.round(n.w));
  const h = Math.max(1, Math.round(n.h));
  const body = html(doc, resolved(doc, n), null);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${w}px;height:${h}px;overflow:hidden;font-family:'DM Sans',system-ui,sans-serif">${body}</div></foreignObject></svg>`;
}

/** What a slice exports: a frame its size holding its screen moved so the slice's area shows
 *  (other slices left out). Null when the slice is not on a screen. */
export function sliceView(doc: DrawDoc, slice: DrawNode): DrawNode | null {
  const s = doc.screens.find((x) => x.id === slice.id || walkFind(x, slice.id));
  if (!s) return null;
  // The slice's place in its screen: the sum of its parents' places.
  let x = 0, y = 0;
  const path = pathTo(s, slice.id) ?? [];
  for (const n of path.slice(1)) {
    x += n.x;
    y += n.y;
  }
  const moved: DrawNode = { ...s, x: -x, y: -y, constraints: undefined };
  return { ...slice, slice: undefined, x: 0, y: 0, fill: undefined, clip: true, layout: undefined, children: [moved] };
}

function walkFind(n: DrawNode, id: string): boolean {
  return (n.children ?? []).some((c) => c.id === id || walkFind(c, id));
}

function pathTo(n: DrawNode, id: string): DrawNode[] | null {
  if (n.id === id) return [n];
  for (const c of n.children ?? []) {
    const p = pathTo(c, id);
    if (p) return [n, ...p];
  }
  return null;
}

/** A layer as a picture at `scale` (1 = its own size): PNG, JPG or WebP data URL. */
export async function imageOf(doc: DrawDoc, n: DrawNode, scale: number, type: "image/png" | "image/jpeg" | "image/webp"): Promise<string> {
  return draw(doc, n, scale, type, type === "image/png" ? undefined : 0.9);
}

/** `width`: of the picture, in pixels. */
export async function pictureOf(doc: DrawDoc, n: DrawNode, width = 320): Promise<string> {
  return draw(doc, n, Math.min(1, width / Math.max(1, Math.round(n.w))), "image/webp", 0.75);
}

async function draw(doc: DrawDoc, n: DrawNode, scale: number, type: string, quality?: number): Promise<string> {
  const w = Math.max(1, Math.round(n.w));
  const h = Math.max(1, Math.round(n.h));
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOf(doc, n))}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no canvas");
  if (type === "image/jpeg") {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type, quality);
}
