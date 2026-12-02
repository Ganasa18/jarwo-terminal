// A pattern fill whose tile is a group drawn on the canvas (Figma's Fill → Pattern →
// Pattern sources): a few random ellipses become crystal scratches over a title.
// The source is drawn into SVG here, without the DOM, so css() stays synchronous:
// shapes, frames and vectors with their fill, stroke, dashes, rotation and opacity.
// Tokens become their light colour (a picture cannot read CSS variables); text and
// pictures in the source are left out. Tiles are redrawn after every kanvas_tulis,
// so a changed source changes every fill made from it.
import type { DrawDoc, DrawNode } from "./draw-model";
import type { Paint } from "./draw-paint";

const SHAPES = new Set(["rect", "ellipse", "star", "polygon", "vector", "line", "frame", "instance"]);
const r2 = (v: number) => Math.round(v * 100) / 100;
const esc = (v: string) => v.replace(/[<>"&]/g, "");

/** A colour as a picture can hold it: a token becomes its light value; a gradient or picture: none. */
function solid(doc: DrawDoc, c: string | undefined): string {
  if (!c) return "none";
  if (c.startsWith("$")) {
    const t = doc.tokens?.[c.slice(1)];
    return t ? solid(doc, t.light ?? Object.values(t)[0]) : "none";
  }
  return /^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|[a-z]+)$/i.test(c) ? c : "none";
}

function points(n: DrawNode): string {
  const star = n.type === "star";
  const sides = Math.max(3, Math.round(n.sides ?? (star ? 5 : 6)));
  const count = star ? sides * 2 : sides;
  return Array.from({ length: count }, (_, i) => {
    const k = star && i % 2 ? 0.46 : 1;
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    return `${r2(n.w / 2 + (n.w / 2) * k * Math.cos(a))},${r2(n.h / 2 + (n.h / 2) * k * Math.sin(a))}`;
  }).join(" ");
}

/** One layer as SVG, in its parent's coordinates. */
function shapeSvg(doc: DrawDoc, n: DrawNode, depth = 0): string {
  if (n.hidden || !SHAPES.has(n.type) || depth > 8) return "";
  const fill = solid(doc, n.fill);
  const stroke = n.stroke ? ` stroke="${esc(solid(doc, n.stroke))}" stroke-width="${n.strokeW ?? 1}"${n.strokeDash ? ` stroke-dasharray="${n.strokeDash.dash} ${n.strokeDash.gap}" stroke-linecap="${n.strokeDash.cap ?? "butt"}"` : ' stroke-linecap="round"'}` : "";
  const look = `fill="${esc(fill)}"${stroke}${n.opacity !== undefined && n.opacity < 1 ? ` opacity="${n.opacity}"` : ""}`;
  const spin = n.rotation ? ` rotate(${n.rotation} ${r2(n.w / 2)} ${r2(n.h / 2)})` : "";
  const at = `transform="translate(${r2(n.x)} ${r2(n.y)})${spin}"`;
  switch (n.type) {
    case "ellipse":
      return `<ellipse ${at} cx="${r2(n.w / 2)}" cy="${r2(n.h / 2)}" rx="${r2(n.w / 2)}" ry="${r2(n.h / 2)}" ${look}/>`;
    case "rect":
      return `<rect ${at} width="${r2(n.w)}" height="${r2(n.h)}" rx="${n.radius ?? 0}" ${look}/>`;
    case "star":
    case "polygon":
      return `<polygon ${at} points="${points(n)}" ${look}/>`;
    case "line":
      return `<line ${at} x1="0" y1="0" x2="${r2(n.w)}" y2="0" stroke="${esc(solid(doc, n.stroke ?? "#1d1f27"))}" stroke-width="${n.strokeW ?? 1}" stroke-linecap="round"/>`;
    case "vector": {
      const [vw, vh] = n.vb ?? [n.w, n.h];
      return `<g ${at}><svg width="${r2(n.w)}" height="${r2(n.h)}" viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="none" overflow="visible"><path d="${esc(n.path ?? "")}" ${look} fill-rule="evenodd" vector-effect="non-scaling-stroke"/></svg></g>`;
    }
    default: {
      // A frame or group: its own box (when painted), then what is in it.
      const box = fill !== "none" || n.stroke ? `<rect width="${r2(n.w)}" height="${r2(n.h)}" rx="${n.radius ?? 0}" ${look}/>` : "";
      return `<g ${at}>${box}${(n.children ?? []).map((c) => shapeSvg(doc, c, depth + 1)).join("")}</g>`;
    }
  }
}

/** The layer or component a pattern names: a component first, then a layer anywhere in the design. */
export function findSource(doc: DrawDoc, name: string): DrawNode | null {
  const want = name.trim().toLowerCase();
  const comp = (doc.components ?? []).find((c) => c.name.toLowerCase() === want);
  if (comp) return comp.root;
  let hit: DrawNode | null = null;
  const visit = (list: DrawNode[] | undefined) => {
    for (const n of list ?? []) {
      if (hit) return;
      if (n.name.toLowerCase() === want) hit = n;
      else visit(n.children);
    }
  };
  visit(doc.screens);
  return hit;
}

/** The source drawn as one tile: its contents at their places in its box. */
export function sourceTile(doc: DrawDoc, src: DrawNode): { svg: string; size: [number, number] } | null {
  const inside = src.type === "frame" || src.type === "instance" ? (src.children ?? []).map((c) => shapeSvg(doc, c)).join("") : shapeSvg(doc, { ...src, x: 0, y: 0 });
  if (!inside || src.w < 2 || src.h < 2) return null;
  return { svg: inside, size: [r2(src.w), r2(src.h)] };
}

/** Every pattern fill with a source, redrawn from it; a source that is gone keeps its last tile. */
export function refreshPatternSources(doc: DrawDoc): string[] {
  const missing: string[] = [];
  const visit = (list: DrawNode[] | undefined) => {
    for (const n of list ?? []) {
      for (const f of n.fills ?? []) {
        if (f.kind !== "pattern" || !f.source) continue;
        const src = findSource(doc, f.source);
        const t = src && src !== n ? sourceTile(doc, src) : null;
        if (t) Object.assign(f, { tile: t.svg, tileSize: t.size } satisfies Partial<Paint>);
        else if (!missing.includes(f.source)) missing.push(f.source);
      }
      visit(n.children);
    }
  };
  visit(doc.screens);
  visit((doc.components ?? []).map((c) => c.root));
  return missing;
}

