// The Effects section: a layer's shadows, blurs and the rest, one box each
// (each kind's own fields: sections/effects.ts).
import { el } from "@shared/helpers/dom";
import type { DrawNode, Effect } from "../../../model/document";
import type { InspectorCtx } from "../context";
import { num, pair, section, select } from "../fields/fields";
import { effectDefaults, effectFields, effectMenu, type EffectHost } from "./effects";

const EFFECTS: [Effect["type"], string][] = [["inner", "Inner shadow"], ["shadow", "Drop shadow"], ["blur", "Layer blur"], ["bgblur", "Background blur"], ["noise", "Noise"], ["texture", "Texture"], ["glass", "Glass"], ["shader", "Shader"]];
const SHADOW: Effect = { type: "shadow", x: 0, y: 4, blur: 14, spread: 0, color: "#00000024" };

export function effectsSection(ctx: InspectorCtx, host: EffectHost, n: DrawNode, shown: DrawNode): HTMLElement {
  const list = shown.effects ?? (shown.shadow ? [{ ...SHADOW }] : []);
  const write = (next: Effect[]) => ctx.change(() => {
    n.effects = next.length ? next : undefined;
    n.shadow = undefined;
  });
  const rows = list.map((e, i) => {
    const box = el("div", "dwp-effect");
    const update = (patch: Partial<Effect>) => write(list.map((x, k) => (k === i ? { ...x, ...patch } : x)));
    const head = el("div", "dwp-paint");
    const x = el("button", "dwp-x", "−");
    x.type = "button";
    x.title = "Delete effect";
    x.addEventListener("click", () => write(list.filter((_, k) => k !== i)));
    head.append(select(EFFECTS, e.type, (v) => update({ type: v, ...effectDefaults(v) })), x);
    box.append(head);
    const fields = effectFields(host, e, i, update);
    if (fields) box.append(...fields);
    else {
      box.append(
        pair(num("X", e.x, `fx${i}x`, (v) => update({ x: v })), num("Y", e.y, `fx${i}y`, (v) => update({ y: v }))),
        pair(num("Blur", e.blur, `fx${i}b`, (v) => update({ blur: Math.max(0, v) })), num("Spread", e.spread, `fx${i}s`, (v) => update({ spread: v }))),
        ctx.color(e.color, `fx${i}c`, (v) => v && update({ color: v })),
      );
    }
    return box;
  });
  return section("Effects", rows, { label: "+", run: () => {
    const at = (document.activeElement as HTMLElement | null)?.getBoundingClientRect() ?? new DOMRect(window.innerWidth - 40, 200, 20, 20);
    effectMenu(at, EFFECTS, (t) => write([...list, { ...SHADOW, type: t, ...effectDefaults(t) }]));
  } }, list.map((e) => EFFECTS.find(([t]) => t === e.type)?.[1]).join(", "));
}
