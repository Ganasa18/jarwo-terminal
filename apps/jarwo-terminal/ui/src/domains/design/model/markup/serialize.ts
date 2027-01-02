// Layers → markup: what an agent reads back (kanvas_baca), the same short
// form it writes.
import { adjustText } from "../adjust";
import { dashText } from "../../render/dash";
import { endsText } from "../../render/ends";
import { lightText } from "../../render/light";
import { animText, spriteText } from "../motion/anim";
import { parseMotion, upsertMotion, useAttrs } from "../motion/motion";
import { effectMarkup } from "../../render/effects";
import { componentOf, propValues } from "../components";
import { gradientText, paintsText, strokesText } from "../../render/paint";
import { pascal, type DrawDoc, type DrawNode, type Sizing } from "../document";
import { escape, type Tag } from "./tags";
import { pickedSrc } from "./nodes";

/** <Motion> anywhere in markup goes into the design's motion list, not onto the canvas. */
export function takeMotion(doc: DrawDoc, t: Tag): boolean {
  if (t.name.toLowerCase() !== "motion") return false;
  upsertMotion(doc, parseMotion(t));
  return true;
}

export const size = (v: number, s?: Sizing) => (s && s !== "fixed" ? s : String(Math.round(v)));

/** A layer as markup, ids included: what the agent reads. `depth`: how far down. */
export function toMarkup(doc: DrawDoc, n: DrawNode, depth = 12, indent = ""): string {
  const attrs: [string, string | number | undefined][] = [["id", n.id]];
  const keep = (k: string, v: string | number | boolean | undefined) => {
    if (v !== undefined && v !== false && v !== "") attrs.push([k, String(v)]);
  };
  const c = n.type === "instance" ? componentOf(doc, n) : undefined;
  if (c) {
    const values = propValues(c, n);
    for (const p of c.props ?? []) if (n.props?.[p.name] !== undefined) keep(p.name, String(values[p.name]));
    for (const [layer, q] of Object.entries(n.over ?? {})) for (const [k, v] of Object.entries(q)) if (typeof v !== "object") keep(`${layer}.${k === "fontSize" ? "size" : k === "fontWeight" ? "weight" : k}`, v as string | number);
  } else if (n.type !== "text" || n.name !== (n.text ?? "").slice(0, 32)) keep("name", n.name);
  if (n.sizeW !== undefined || n.type !== "text") keep("w", size(n.w, n.sizeW));
  if (n.type !== "line" && (n.sizeH !== undefined || n.type !== "text")) keep("h", size(n.h, n.sizeH));
  keep("absolute", n.absolute);
  keep("x", n.x || undefined);
  keep("y", n.y || undefined);
  keep("fill", n.fill);
  if (n.gradient) {
    const g = n.gradient;
    keep("gradient", gradientText(g));
  }
  if (n.image) keep("src", n.src ?? pickedSrc(n.image));
  if (n.art) keep("art", `${n.art.kind} ${n.art.seed}`);
  if (n.focus) keep("focus", n.focus.join(" "));
  if (n.imageFit && n.imageFit !== "cover") keep("fit", `${n.imageFit}${n.imageScale !== undefined ? ` ${n.imageScale}` : ""}`);
  if (n.adjust && adjustText(n.adjust)) keep("adjust", adjustText(n.adjust));
  if (n.fills?.length) keep("fills", paintsText(n.fills));
  if (n.strokes?.length) keep("strokes", strokesText(n.strokes));
  keep("blend", n.blend);
  keep("smooth", n.smooth);
  keep("texture", n.texture);
  keep("mask", n.mask);
  if (n.grids?.[0]) keep("layoutGrid", n.grids[0].kind === "square" ? `square ${n.grids[0].size ?? 8}` : `${n.grids[0].kind} ${n.grids[0].count} ${n.grids[0].gutter} ${n.grids[0].margin}`);
  keep("sides", n.sides);
  if (n.type === "vector") {
    keep("path", n.path);
    if (n.vb) keep("viewBox", n.vb.join(" "));
  }
  keep("stroke", n.stroke);
  keep("strokeW", n.strokeW);
  keep("strokeSides", n.strokeSides?.join(" "));
  keep("strokeStyle", n.strokeStyle);
  if (n.strokeDash) keep("dash", dashText(n.strokeDash));
  if (n.ends) keep("ends", endsText(n.ends));
  if (n.light) keep("light", lightText(n.light));
  if (n.animate) keep("animate", animText(n.animate));
  if (n.sprite) keep("sprite", spriteText(n.sprite));
  if (n.motion) for (const [k, v] of useAttrs(n.motion)) keep(k, v);
  if (n.box?.kind) keep("box", n.box.kind);
  keep("rank", n.box?.rank);
  keep("free", n.box ? n.box.free?.join(" ") ?? "none" : undefined);
  keep("role", n.role);
  if (n.onPath) keep("onPath", n.onPath);
  if (n.slice) keep("export", `${n.slice.format} ${n.slice.scale}`);
  keep("link", n.link);
  keep("transition", n.transition);
  keep("hover", n.hover);
  keep("press", n.press);
  keep("strokeAlign", n.strokeAlign);
  keep("radius", n.vars?.radius ? `$${n.vars.radius}` : n.radii ? n.radii.join(" ") : n.radius);
  keep("minW", n.minW);
  keep("maxW", n.maxW);
  keep("minH", n.minH);
  keep("maxH", n.maxH);
  if (n.constraints) keep("constraints", `${n.constraints.h} ${n.constraints.v}`);
  keep("opacity", n.opacity);
  keep("rotation", n.rotation);
  keep("hidden", n.hidden);
  keep("clip", n.clip);
  keep("mode", n.mode);
  const shadows = (n.effects ?? []).filter((f) => f.type === "shadow");
  if (shadows.length) keep("shadow", shadows.map((e) => `${e.x} ${e.y} ${e.blur} ${e.spread} ${e.color}`).join(", "));
  for (const f of n.effects ?? []) {
    const fancy = effectMarkup(f);
    if (fancy) keep(fancy[0], fancy[1]);
  }
  for (const t of ["blur", "bgblur", "glass"] as const) {
    const f = n.effects?.find((x) => x.type === t);
    if (f && !effectMarkup(f)) keep(t, f.blur);
  }
  keep("profile", n.strokeProfile);
  keep("join", n.strokeJoin);
  if (n.strokeReverse) keep("reverse", "true");
  if (n.strokeDynamic) keep("dynamic", [n.strokeDynamic.freq, n.strokeDynamic.wiggle, n.strokeDynamic.smooth, ...(n.strokeDynamic.seed !== undefined ? [n.strokeDynamic.seed] : [])].join(" "));
  if (n.brush) keep("brush", `${n.brush.kind}${n.brush.seed !== undefined ? ` ${n.brush.seed}` : ""}`);
  const l = n.layout;
  if (l) {
    if (l.dir === "grid") keep("cols", l.cols ?? 2);
    keep("gap", n.vars?.gap ? `$${n.vars.gap}` : l.gap || undefined);
    if (n.vars?.pad) keep("pad", `$${n.vars.pad}`);
    else if (l.pad.some(Boolean)) keep("pad", l.pad.join(" "));
    if (l.align !== "start") keep("align", l.align);
    if (l.justify !== "start") keep("justify", l.justify);
    keep("wrap", l.wrap);
  }
  if (n.type === "text") {
    keep("textStyle", n.textStyle);
    keep("family", n.fontFamily);
    keep("italic", n.italic);
    keep("underline", n.underline);
    keep("strike", n.strike);
    keep("case", n.textCase);
    keep("size", n.vars?.fontSize ? `$${n.vars.fontSize}` : n.fontSize);
    keep("weight", n.fontWeight);
    keep("color", n.color);
    keep("textAlign", n.textAlign);
    keep("lineHeight", n.lineHeight);
    keep("letterSpacing", n.letterSpacing);
  }
  const name = c ? pascal(c.name) : n.slice ? "Slice" : n.type === "frame" ? (l ? (l.dir === "row" ? "Row" : l.dir === "grid" ? "Grid" : "Col") : "Frame") : n.type[0].toUpperCase() + n.type.slice(1);
  const open = `${indent}<${name} ${attrs.map(([k, v]) => `${k}="${escape(String(v))}"`).join(" ")}`;
  if (n.type === "text") {
    const body = n.runs?.length
      ? n.runs.map((r) => {
          const a = [r.bold ? ' bold="true"' : "", r.italic ? ' italic="true"' : "", r.color ? ` color="${escape(r.color)}"` : "", r.size ? ` size="${r.size}"` : "", r.family ? ` family="${escape(r.family)}"` : ""].join("");
          const text = escape(r.text).replace(/\n/g, "<br/>");
          return a ? `<Span${a}>${text}</Span>` : text;
        }).join("")
      : escape(n.text ?? "").replace(/\n/g, "<br/>");
    return `${open}>${body}</${name}>`;
  }
  if (!n.children?.length) return `${open}/>`;
  if (depth <= 0) return `${open}><!-- ${n.children.length} children --></${name}>`;
  return `${open}>\n${n.children.map((k) => toMarkup(doc, k, depth - 1, `${indent}  `)).join("\n")}\n${indent}</${name}>`;
}
