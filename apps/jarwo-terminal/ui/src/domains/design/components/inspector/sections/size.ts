// Position and Layout, as in Figma: alignment, X and Y, rotation (a star's
// points); then the dimensions, how they size, absolute position in auto
// layout, and the constraints.
import { el } from "@shared/helpers/dom";
import { resizeLayer, type DrawNode, type Sizing } from "../../../model/document";
import { alignSelected } from "../../design-page/actions";
import type { InspectorCtx } from "../context";
import { caption, iconRow, num, pair, section, select } from "../fields/fields";
import { ALIGN } from "./arrange";

const SIZING: [Sizing, string][] = [["fixed", "Fixed"], ["fill", "Fill"], ["hug", "Hug"]];

/** `flow`: placed by its parent's auto layout, so no X and Y. */
export function positionSection(ctx: InspectorCtx, n: DrawNode, shown: DrawNode, flow: boolean): HTMLElement {
  const c = ctx.canvas;
  const rows: HTMLElement[] = [];
  if (c.parentOf() && !flow) {
    const line = (list: typeof ALIGN) => iconRow(list.map(([how, label, d]) => ({ label, d, run: () => alignSelected(c, how) })));
    rows.push(caption("Alignment"), pair(line(ALIGN.slice(0, 3)), line(ALIGN.slice(3))));
  }
  if (!flow) rows.push(caption("Position"), pair(num("X", n.x, "x", (v) => ctx.change(() => (n.x = v))), num("Y", n.y, "y", (v) => ctx.change(() => (n.y = v)))));
  const points = shown.type === "star" || shown.type === "polygon"
    ? num(shown.type === "star" ? "Points" : "Sides", shown.sides ?? 5, "sides", (v) => ctx.change(() => (n.sides = Math.max(3, Math.round(v)))))
    : el("span");
  rows.push(caption("Rotation"), pair(num("∠", n.rotation ?? 0, "rot", (v) => ctx.change(() => (n.rotation = v || undefined))), points));
  return section("Position", rows);
}

/** `nested`: inside a frame, so it can hug or fill and has constraints. */
export function sizeSection(ctx: InspectorCtx, n: DrawNode, shown: DrawNode, nested: boolean, flow: boolean): HTMLElement {
  const box = ctx.canvas.box(n.id);
  // What is on screen, in whole pixels: a hugging text is 96, not 95.92.
  const round = (v: number) => Math.round(v);
  const rows: HTMLElement[] = [caption("Dimensions"), pair(
    num("W", round(box?.w ?? n.w), "w", (v) => ctx.change(() => {
      resizeLayer(n, Math.max(1, v), n.h);
      n.sizeW = "fixed";
    })),
    shown.type === "line" ? el("span") : num("H", round(box?.h ?? n.h), "h", (v) => ctx.change(() => {
      resizeLayer(n, n.w, Math.max(1, v));
      n.sizeH = "fixed";
    })),
  )];
  if (nested) {
    const sizing = SIZING.filter(([s]) => s !== "fill" || flow);
    rows.push(caption("Resizing"), pair(
      select(sizing.map(([s, label]): [Sizing, string] => [s, `W  ${label}`]), n.sizeW ?? "fixed", (v) => ctx.change(() => (n.sizeW = v))),
      shown.type === "line" ? el("span") : select(sizing.map(([s, label]): [Sizing, string] => [s, `H  ${label}`]), n.sizeH ?? "fixed", (v) => ctx.change(() => (n.sizeH = v))),
    ));
  }
  if (ctx.canvas.parentOf()?.layout) {
    const free = el("label", "dwp-chk");
    const check = el("input");
    check.type = "checkbox";
    check.checked = !!n.absolute;
    check.addEventListener("change", () => ctx.change(() => (n.absolute = check.checked || undefined)));
    free.append(check, el("span", "", "Absolute position"));
    rows.push(free);
  }
  const out = [section("Layout", rows)];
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
