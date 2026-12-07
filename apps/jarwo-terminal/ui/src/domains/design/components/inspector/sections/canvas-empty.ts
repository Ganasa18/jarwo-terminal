// Nothing selected: the canvas itself, new screens, the design's references
// and a few tips.
import { el } from "@shared/helpers/dom";
import { presetList } from "../../../kit/presets";
import type { InspectorCtx } from "../context";
import { button, section } from "../fields/fields";
import { designSection, type RefHost } from "./reference";

const TIPS = [
  "Click selects; Shift+click or a box on empty space selects several; double-click enters a component's layer, a path's points, or text. Esc goes up to the parent.",
  "Hold Alt to measure the distance to another element. Ctrl while dragging turns snap lines off.",
  "Shift+A: auto layout. Ctrl+Alt+K: component. Ctrl+G / Ctrl+Shift+G: group. While typing, Ctrl+B / I for part of the text.",
  "Ctrl+Z / Y · Ctrl+C / V / D · Delete · Ctrl+scroll = zoom · Space+drag = pan.",
];

export function canvasSections(ctx: InspectorCtx, refs: RefHost): HTMLElement[] {
  const screens = ctx.canvas.doc.screens.length;
  const out: HTMLElement[] = [el("b", "dwp-name", "Canvas"), el("span", "dwp-kind", `${screens} ${screens === 1 ? "screen" : "screens"}`), button("Manage variables", () => ctx.hooks.variables())];
  out.push(section("New screen", [presetList((p) => ctx.canvas.addScreen(p.name, p.w, p.h), () => ctx.draw())]), designSection(refs));
  const tips = el("div", "gp-tips");
  for (const t of TIPS) tips.append(el("p", "", t));
  out.push(tips);
  return out;
}
