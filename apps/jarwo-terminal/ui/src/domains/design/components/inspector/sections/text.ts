// Typography, as in Figma (the words are typed on the canvas: double-click),
// and a frame's colour mode.
import { shownModes, type DrawNode } from "../../../model/document";
import { DEFAULT_FONT, FONTS } from "../../../render/fonts";
import type { InspectorCtx } from "../context";
import { iconRow, num, pair, section, select } from "../fields/fields";

const WEIGHTS: [string, string][] = [["100", "Thin"], ["200", "Extra light"], ["300", "Light"], ["400", "Regular"], ["500", "Medium"], ["600", "Semibold"], ["700", "Bold"], ["800", "Extra bold"], ["900", "Black"]];
const ALIGNS: [NonNullable<DrawNode["textAlign"]>, string, string][] = [
  ["left", "Align left", "M4 6h16M4 12h10M4 18h14"],
  ["center", "Align centre", "M4 6h16M7 12h10M5 18h14"],
  ["right", "Align right", "M4 6h16M10 12h10M6 18h14"],
];

export function textSection(ctx: InspectorCtx, n: DrawNode, shown: DrawNode): HTMLElement {
  const styles = Object.keys(ctx.canvas.doc.styles ?? {});
  const flip = (key: "italic" | "underline" | "strike") => () => ctx.change(() => (n[key] = !shown[key] || undefined));
  const weight = String(Math.min(900, Math.max(100, Math.round((shown.fontWeight ?? 400) / 100) * 100)));
  return section("Typography", [
    ...(styles.length ? [select<string>([["", "No text style"], ...styles.map((x): [string, string] => [x, x])], n.textStyle ?? "", (v) => ctx.change(() => (n.textStyle = v || undefined)))] : []),
    select<string>([["", `${DEFAULT_FONT} (default)`], ...FONTS.filter((f) => f !== DEFAULT_FONT).map((f): [string, string] => [f, f])], shown.fontFamily ?? "", (v) => ctx.change(() => (n.fontFamily = v || undefined))),
    pair(select(WEIGHTS, weight, (v) => ctx.change(() => (n.fontWeight = Number(v)))), num("Size", shown.fontSize ?? 16, "size", (v) => ctx.change(() => (n.fontSize = Math.max(6, v))), ctx.binder(n, shown, "fontSize"))),
    pair(num("Line", shown.lineHeight ?? 1.35, "lh", (v) => ctx.change(() => (n.lineHeight = Math.max(0.5, v)))), num("Spacing", shown.letterSpacing ?? 0, "ls", (v) => ctx.change(() => (n.letterSpacing = v || undefined)))),
    pair(
      iconRow(ALIGNS.map(([a, label, d]) => ({ label, d, on: (shown.textAlign ?? "left") === a, run: () => ctx.change(() => (n.textAlign = a)) }))),
      iconRow([
        { label: "Italic", text: "I", cls: "i", on: !!shown.italic, run: flip("italic") },
        { label: "Underline", text: "U", cls: "u", on: !!shown.underline, run: flip("underline") },
        { label: "Strikethrough", text: "S", cls: "s", on: !!shown.strike, run: flip("strike") },
      ]),
    ),
    select<string>([["", "Case as typed"], ["upper", "UPPERCASE"], ["lower", "lowercase"], ["title", "Title Case"]], shown.textCase ?? "", (v) => ctx.change(() => (n.textCase = (v || undefined) as DrawNode["textCase"]))),
    ctx.color(shown.color ?? "#1d1f27", "color", (v) => ctx.change(() => (n.color = v || undefined))),
  ]);
}

export function modeSection(ctx: InspectorCtx, n: DrawNode): HTMLElement {
  return section("Colour mode", [select<string>([["", "Auto"], ...shownModes(ctx.canvas.doc).map((m): [string, string] => [m, m === "light" ? "Light" : m === "dark" ? "Dark" : m])], n.mode ?? "", (v) => ctx.change(() => (n.mode = v || undefined)))], undefined, n.mode ?? "Auto");
}
