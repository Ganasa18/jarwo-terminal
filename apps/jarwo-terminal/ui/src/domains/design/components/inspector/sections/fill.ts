// Fill (solid, gradient or picture, as tabs) and stroke, with the extra
// fills and strokes below them (sections/paint.ts).
import { el } from "@shared/helpers/dom";
import type { DrawNode, Gradient } from "../../../model/document";
import type { InspectorCtx } from "../context";
import { button, num, pair, section, select } from "../fields/fields";
import { extraFills, extraStrokes, type PaintHost } from "./paint";

export function fillSection(ctx: InspectorCtx, paint: PaintHost, n: DrawNode, shown: DrawNode): HTMLElement {
  const kind = shown.gradient ? "gradient" : shown.image ? "image" : "solid";
  if (kind === "solid" && !shown.fill) return section("Fill", [], { label: "+", run: () => ctx.change(() => (n.fill = "#ffffff")) });
  const setKind = (next: string) => {
    if (next === kind) return;
    if (next === "image") return ctx.hooks.pickImage((url) => ctx.change(() => {
      n.image = url;
      n.imageFit = "cover";
      n.gradient = undefined;
    }));
    ctx.change(() => {
      n.image = undefined;
      n.gradient = next === "gradient" ? { kind: "linear", angle: 135, stops: [{ at: 0, color: shown.fill ?? "#3d4bd6" }, { at: 100, color: "#f06595" }] } : undefined;
      if (next === "solid") n.fill = shown.fill ?? "#ffffff";
    });
  };
  const tabs = el("div", "seg dwp-tabs");
  for (const [v, label] of [["solid", "Solid"], ["gradient", "Gradient"], ["image", "Image"]] as const) {
    const b = el("button", v === kind ? "on" : "", label);
    b.type = "button";
    b.addEventListener("click", () => setKind(v));
    tabs.append(b);
  }
  const rows: HTMLElement[] = [tabs];
  if (kind === "solid") rows.push(ctx.color(shown.fill ?? "#ffffff", "fill", (v) => ctx.change(() => (n.fill = v || undefined)), () => ctx.change(() => (n.fill = undefined))));
  if (shown.gradient) rows.push(...gradientRows(ctx, n, shown.gradient));
  if (shown.image) {
    const thumb = el("img", "dwp-image");
    thumb.src = shown.image;
    thumb.alt = "";
    const fit = select([["cover", "Fill"], ["contain", "Fit"], ["crop", "Crop"], ["tile", "Tile"]], shown.imageFit ?? "cover", (v) => ctx.change(() => {
      n.imageFit = v;
      n.imageScale = v === "crop" ? 150 : v === "tile" ? 33 : undefined;
    }));
    const change = button("Change image", () => ctx.hooks.pickImage((url) => ctx.change(() => (n.image = url))));
    rows.push(thumb, pair(fit, change));
    if (shown.imageFit === "crop" || shown.imageFit === "tile") rows.push(pair(num(shown.imageFit === "crop" ? "Zoom %" : "Tile %", shown.imageScale ?? (shown.imageFit === "crop" ? 150 : 33), "imageScale", (v) => ctx.change(() => (n.imageScale = Math.max(shown.imageFit === "crop" ? 100 : 5, v)))), el("span")));
  }
  rows.push(...extraFills(paint, n, shown));
  return section("Fill", rows, undefined, `${kind === "gradient" ? "Gradient" : kind === "image" ? "Image" : shown.fill ?? ""}${shown.fills?.length ? ` +${shown.fills.length}` : ""}`);
}

function gradientRows(ctx: InspectorCtx, n: DrawNode, g: Gradient): HTMLElement[] {
  const set = (patch: Partial<Gradient>) => ctx.change(() => (n.gradient = { ...g, ...patch }));
  const bar = el("div", "dwp-grad");
  bar.style.background = `linear-gradient(90deg,${g.stops.map((x) => `${x.color.startsWith("$") ? `var(--t-${x.color.slice(1)},#888)` : x.color} ${x.at}%`).join(",")})`;
  for (const x of g.stops) {
    const u = el("u");
    u.style.left = `${x.at}%`;
    bar.append(u);
  }
  const stops = g.stops.map((x, i) => {
    const row = ctx.color(x.color, `stop${i}`, (v) => v && set({ stops: g.stops.map((q, k) => (k === i ? { ...q, color: v } : q)) }), g.stops.length > 2 ? () => set({ stops: g.stops.filter((_, k) => k !== i) }) : undefined);
    row.append(num("%", x.at, `stopAt${i}`, (v) => set({ stops: g.stops.map((q, k) => (k === i ? { ...q, at: Math.min(100, Math.max(0, v)) } : q)) })));
    return row;
  });
  const add = button("Add colour", () => set({ stops: [...g.stops, { at: 50, color: "#ffffff" }].sort((a, b) => a.at - b.at) }));
  return [bar, ...stops, add, pair(select([["linear", "Linear"], ["radial", "Radial"], ["angular", "Angular"]], g.kind, (kind) => set({ kind })), g.kind !== "radial" ? num("Angle", g.angle, "angle", (v) => set({ angle: v })) : el("span"))];
}

export function strokeSection(ctx: InspectorCtx, paint: PaintHost, n: DrawNode, shown: DrawNode): HTMLElement {
  const title = shown.type === "line" ? "Line" : "Stroke";
  if (!shown.stroke) return section(title, [], { label: "+", run: () => ctx.change(() => ((n.stroke = "#1d1f27"), (n.strokeW = 1))) });
  const rows: HTMLElement[] = [ctx.color(shown.stroke, "stroke", (v) => ctx.change(() => (n.stroke = v || undefined)), () => ctx.change(() => (n.stroke = undefined)))];
  const w = shown.strokeW ?? 1;
  if (shown.type === "line" || shown.type === "vector" || shown.strokeAlign === "outside") rows.push(pair(num("Weight", w, "strokeW", (v) => ctx.change(() => (n.strokeW = Math.max(0, v)))), el("span")));
  else {
    const sides = shown.strokeSides ?? [w, w, w, w];
    const row = el("div", "dwp-four");
    (["T", "R", "B", "L"] as const).forEach((label, i) => row.append(num(label, sides[i], `side${i}`, (v) => ctx.change(() => {
      const next = [...sides] as [number, number, number, number];
      next[i] = Math.max(0, v);
      n.strokeSides = next.every((x) => x === next[0]) ? undefined : next;
      if (!n.strokeSides) n.strokeW = next[0];
    }))));
    rows.push(row);
  }
  rows.push(pair(
    shown.type === "vector" || shown.type === "line" ? el("span") : select([["inside", "Inside"], ["outside", "Outside"]], shown.strokeAlign ?? "inside", (v) => ctx.change(() => (n.strokeAlign = v === "inside" ? undefined : v))),
    select([["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"]], shown.strokeStyle ?? "solid", (v) => ctx.change(() => (n.strokeStyle = v === "solid" ? undefined : v))),
  ));
  const settings = button(shown.strokeDynamic ? "Stroke settings · Dynamic" : shown.brush ? `Stroke settings · ${shown.brush.kind}` : "Stroke settings", () => {
    ctx.ui.strokeTab = ctx.ui.strokeTab ? null : shown.brush ? "brush" : shown.strokeDynamic ? "dynamic" : "basic";
    ctx.draw();
  });
  settings.classList.add("dws-open");
  rows.push(settings);
  rows.push(...extraStrokes(paint, n, shown));
  return section(title, rows, undefined, `${shown.stroke} · ${shown.strokeW ?? 1}${shown.strokes?.length ? ` +${shown.strokes.length}` : ""}`);
}
