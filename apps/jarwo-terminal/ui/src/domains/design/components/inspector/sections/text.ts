// A text layer's words and type, and a frame's colour mode.
import { el } from "@shared/helpers/dom";
import { shownModes, type DrawNode } from "../../../model/document";
import { DEFAULT_FONT, FONTS } from "../../../render/fonts";
import type { InspectorCtx } from "../context";
import { button, num, pair, section, select } from "../fields/fields";

export function textSection(ctx: InspectorCtx, n: DrawNode, shown: DrawNode): HTMLElement {
  const t = el("textarea", "vin dwp-text");
  t.rows = 3;
  t.value = shown.text ?? "";
  t.dataset.k = "text";
  t.addEventListener("change", () => ctx.change(() => (n.text = t.value)));
  const styles = Object.keys(ctx.canvas.doc.styles ?? {});
  const toggle = (label: string, on: boolean, run: () => void) => {
    const b = el("button", `btn dwp-btn${on ? " pri" : ""}`, label);
    b.type = "button";
    b.addEventListener("click", () => ctx.change(run));
    return b;
  };
  const look = el("div", "dwp-trio");
  look.append(toggle("Italic", !!shown.italic, () => (n.italic = !shown.italic || undefined)), toggle("Underline", !!shown.underline, () => (n.underline = !shown.underline || undefined)));
  return section("Text", [
    t,
    ...(styles.length ? [select<string>([["", "No text style"], ...styles.map((x): [string, string] => [x, x])], n.textStyle ?? "", (v) => ctx.change(() => (n.textStyle = v || undefined)))] : []),
    select<string>([["", `${DEFAULT_FONT} (default)`], ...FONTS.filter((f) => f !== DEFAULT_FONT).map((f): [string, string] => [f, f])], shown.fontFamily ?? "", (v) => ctx.change(() => (n.fontFamily = v || undefined))),
    select<string>([["", "As typed"], ["upper", "UPPERCASE"], ["lower", "lowercase"], ["title", "Title Case"]], shown.textCase ?? "", (v) => ctx.change(() => (n.textCase = (v || undefined) as DrawNode["textCase"]))),
    look,
    pair(num("Size", shown.fontSize ?? 16, "size", (v) => ctx.change(() => (n.fontSize = Math.max(6, v))), ctx.binder(n, shown, "fontSize")), num("Weight", shown.fontWeight ?? 400, "weight", (v) => ctx.change(() => (n.fontWeight = Math.min(900, Math.max(100, Math.round(v / 100) * 100)))))),
    pair(num("Line", shown.lineHeight ?? 1.35, "lh", (v) => ctx.change(() => (n.lineHeight = Math.max(0.5, v)))), num("Spacing", shown.letterSpacing ?? 0, "ls", (v) => ctx.change(() => (n.letterSpacing = v || undefined)))),
    select([["left", "Align left"], ["center", "Align centre"], ["right", "Align right"]], shown.textAlign ?? "left", (v) => ctx.change(() => (n.textAlign = v))),
    ctx.color(shown.color ?? "#1d1f27", "color", (v) => ctx.change(() => (n.color = v || undefined))),
  ]);
}

export function modeSection(ctx: InspectorCtx, n: DrawNode): HTMLElement {
  return section("Colour mode", [select<string>([["", "Auto"], ...shownModes(ctx.canvas.doc).map((m): [string, string] => [m, m === "light" ? "Light" : m === "dark" ? "Dark" : m])], n.mode ?? "", (v) => ctx.change(() => (n.mode = v || undefined))), button("Manage variables", () => ctx.hooks.variables())], undefined, n.mode ?? "Auto");
}
