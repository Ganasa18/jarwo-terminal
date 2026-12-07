// The Inspector's Appearance section: opacity, radius, a bar's cut ends, ambient light,
// hover/press and visibility (motion: domains/design/components/inspector/sections/motion.ts). Split out of domains/design/components/inspector/inspector.ts.
import { num, pair, section, select, type Binding } from "../fields/fields";
import type { DrawNode } from "../../../model/document";
import type { EndKind } from "../../../render/ends";
import { HOVERS, PRESSES, type Hover, type Press } from "../../../model/motion/anim";
import { el } from "@shared/helpers/dom";

export interface LookHost {
  change(run: () => void): void;
  binder(n: DrawNode, shown: DrawNode, key: string): Binding;
}

export function lookSection(h: LookHost, n: DrawNode, shown: DrawNode): HTMLElement {
  const radius = shown.type === "frame" || shown.type === "rect"
    ? num("Radius", shown.radius ?? 0, "radius", (v) => h.change(() => (n.radius = Math.max(0, v))), h.binder(n, shown, "radius"))
    : el("span");
  const seen = el("label", "dwp-chk");
  const box = el("input");
  box.type = "checkbox";
  box.checked = !shown.hidden;
  box.addEventListener("change", () => h.change(() => (n.hidden = box.checked ? undefined : true)));
  seen.append(box, el("span", "", "Visible"));
  // Ends: a ribbon's notched tails, a pointed button, a flag (domains/design/render/ends.ts).
  const ends = shown.type === "frame" || shown.type === "rect"
    ? [pair(
        select([["none", "Square ends"], ["notch", "Ribbon"], ["point", "Pointed"], ["flag", "Flag"]], shown.ends?.kind ?? "none", (v) => h.change(() => (n.ends = v === "none" ? undefined : { kind: v as EndKind, size: shown.ends?.size ?? 16 }))),
        shown.ends ? num("Cut", shown.ends.size, "endsSize", (v) => h.change(() => (n.ends = { ...shown.ends!, size: Math.max(0, v) }))) : el("span"),
      )]
    : [];
  // Ambient light over a frame (domains/design/render/light.ts): a preset colour and its strength.
  const LIGHTS: Record<string, string> = { warm: "#ffe4b0", cool: "#cfe3ff", white: "#ffffff" };
  const lightKind = shown.light ? Object.entries(LIGHTS).find(([, c]) => c === shown.light!.color)?.[0] ?? "custom" : "none";
  const light = shown.type === "frame"
    ? [pair(
        select([["none", "No light"], ["warm", "Warm light"], ["cool", "Cool light"], ["white", "White light"], ...(lightKind === "custom" ? [["custom", "Custom light"] as [string, string]] : [])], lightKind, (v) => h.change(() => {
          if (v === "none") n.light = undefined;
          else if (v !== "custom") n.light = { ...(shown.light ?? { intensity: 60, at: [50, 0] as [number, number], size: 80, vignette: 30 }), color: LIGHTS[v] };
        })),
        shown.light ? num("Light %", shown.light.intensity, "lightK", (v) => h.change(() => (n.light = { ...shown.light!, intensity: Math.min(100, Math.max(0, v)) }))) : el("span"),
      )]
    : [];
  // Interaction in the product (exported pages): hover and press.
  const cap = (k: string) => k[0].toUpperCase() + k.slice(1);
  const interaction = pair(
    select([["none", "No hover"], ...HOVERS.map((k): [string, string] => [k, `Hover: ${cap(k)}`])], shown.hover ?? "none", (v) => h.change(() => (n.hover = v === "none" ? undefined : (v as Hover)))),
    select([["none", "No press"], ...PRESSES.map((k): [string, string] => [k, `Press: ${cap(k)}`])], shown.press ?? "none", (v) => h.change(() => (n.press = v === "none" ? undefined : (v as Press)))),
  );
  return section("Appearance", [pair(num("Opacity", Math.round((shown.opacity ?? 1) * 100), "opacity", (v) => h.change(() => (n.opacity = Math.min(100, Math.max(0, v)) / 100))), radius), ...ends, ...light, interaction, seen], undefined, `${shown.vars?.radius ? `Radius $${shown.vars.radius}` : shown.radius ? `Radius ${shown.radius}` : `${Math.round((shown.opacity ?? 1) * 100)}%`}`);
}
