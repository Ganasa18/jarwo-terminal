// Size and place: position, width and height and how they size, rotation,
// a star's points, absolute position in auto layout, and the constraints.
import { el } from "@shared/helpers/dom";
import { resizeLayer, type DrawNode, type Sizing } from "../../../model/document";
import type { InspectorCtx } from "../context";
import { num, pair, section, select } from "../fields/fields";

const SIZING: [Sizing, string][] = [["fixed", "Fixed"], ["fill", "Fill"], ["hug", "Hug"]];

export function sizeSection(ctx: InspectorCtx, n: DrawNode, shown: DrawNode, nested: boolean, flow: boolean): HTMLElement {
  const box = ctx.canvas.box(n.id);
  const rows: HTMLElement[] = [];
  if (!flow) rows.push(pair(num("X", n.x, "x", (v) => ctx.change(() => (n.x = v))), num("Y", n.y, "y", (v) => ctx.change(() => (n.y = v)))));
  rows.push(pair(
    num("W", box?.w ?? n.w, "w", (v) => ctx.change(() => {
      resizeLayer(n, Math.max(1, v), n.h);
      n.sizeW = "fixed";
    })),
    shown.type === "line" ? num("Rotate", n.rotation ?? 0, "rot", (v) => ctx.change(() => (n.rotation = v || undefined))) : num("H", box?.h ?? n.h, "h", (v) => ctx.change(() => {
      resizeLayer(n, n.w, Math.max(1, v));
      n.sizeH = "fixed";
    })),
  ));
  if (nested) {
    rows.push(pair(
      select(SIZING.filter(([s]) => s !== "fill" || flow), n.sizeW ?? "fixed", (v) => ctx.change(() => (n.sizeW = v))),
      shown.type === "line" ? el("span") : select(SIZING.filter(([s]) => s !== "fill" || flow), n.sizeH ?? "fixed", (v) => ctx.change(() => (n.sizeH = v))),
    ));
  }
  if (shown.type !== "line") rows.push(pair(num("Rotate", n.rotation ?? 0, "rot", (v) => ctx.change(() => (n.rotation = v || undefined))), shown.type === "star" || shown.type === "polygon" ? num(shown.type === "star" ? "Points" : "Sides", shown.sides ?? 5, "sides", (v) => ctx.change(() => (n.sides = Math.max(3, Math.round(v))))) : el("span")));
  if (ctx.canvas.parentOf()?.layout) {
    const free = el("label", "dwp-chk");
    const box = el("input");
    box.type = "checkbox";
    box.checked = !!n.absolute;
    box.addEventListener("change", () => ctx.change(() => (n.absolute = box.checked || undefined)));
    free.append(box, el("span", "", "Absolute position"));
    rows.push(free);
  }
  const out = [section("Size", rows)];
  if (nested) out.push(limitsSection(ctx, n, flow));
  const holder = el("div", "dwp-group");
  holder.append(...out);
  return holder;
}

export function limitsSection(ctx: InspectorCtx, n: DrawNode, flow: boolean): HTMLElement {
  const limit = (label: string, key: "minW" | "maxW", value: number | undefined) => num(label, value ?? 0, key, (v) => ctx.change(() => (n[key] = v > 0 ? v : undefined)));
  const c = n.constraints ?? { h: "left" as const, v: "top" as const };
  const edges: HTMLElement[] = [];
  if (!flow) edges.push(pair(
    select([["left", "Left"], ["right", "Right"], ["both", "Left + right"], ["center", "Centre"]], c.h, (h) => ctx.change(() => (n.constraints = { ...c, h }))),
    select([["top", "Top"], ["bottom", "Bottom"], ["both", "Top + bottom"], ["center", "Centre"]], c.v, (v) => ctx.change(() => (n.constraints = { ...c, v }))),
  ));
  edges.push(pair(limit("Min W", "minW", n.minW), limit("Max W", "maxW", n.maxW)));
  return section("Constraints", edges, undefined, n.minW || n.maxW ? "limits" : `${c.h} · ${c.v}`);
}
