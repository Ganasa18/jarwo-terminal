// The Inspector fields of the newer effects (mockup kanvas-efek-lanjut.png):
// Texture (torn, wrinkled, rough edges), Noise (mono, duo, multi), Layer blur
// that can be progressive, Glass with refraction and light, and the Brush of a
// line or vector. domains/design/components/inspector/inspector.ts lists the effects; the rows come from here.
import type { DashCap, StrokeDash } from "../../../render/dash";
import { el } from "@shared/helpers/dom";
import { BRUSHES, DOT_SHAPES, NOISE_MODES, PROFILES, SHADERS, TEXTURE_KINDS, brushFilter } from "../../../render/effects";
import type { DrawNode, Effect } from "../../../model/document";
import { num, pair, select } from "../fields/fields";

export interface EffectHost {
  change(run: () => void): void;
  color(value: string, key: string, set: (v: string) => void): HTMLElement;
}

/** Defaults when an effect row is switched to this type. */
export function effectDefaults(type: Effect["type"]): Partial<Effect> {
  if (type === "texture") return { kind: "torn", size: 22, radius: 18, seed: 1, clip: undefined };
  if (type === "noise") return { mode: "mono", size: 0.8, density: 45, color: "#f5a341" };
  if (type === "glass") return { blur: 8, frost: 8 };
  if (type === "shader") return { kind: "liquid", colors: ["#ff6b6b", "#845ef7", "#339af0"], size: 1, seed: 1 };
  return {};
}

function seg<T extends string>(options: readonly T[], current: T, set: (v: T) => void): HTMLElement {
  const box = el("div", "seg dwp-seg");
  for (const o of options) {
    const b = el("button", o === current ? "on" : "", o[0].toUpperCase() + o.slice(1));
    b.type = "button";
    b.addEventListener("click", () => set(o));
    box.append(b);
  }
  return box;
}

function check(label: string, on: boolean, set: (v: boolean) => void): HTMLElement {
  const row = el("label", "dwp-chk");
  const box = el("input");
  box.type = "checkbox";
  box.checked = on;
  box.addEventListener("change", () => set(box.checked));
  row.append(box, el("span", "", label));
  return row;
}

/** The fields under one effect row; null for the kinds domains/design/components/inspector/inspector.ts draws itself (shadows). */
export function effectFields(h: EffectHost, e: Effect, i: number, update: (patch: Partial<Effect>) => void): HTMLElement[] | null {
  const k = (s: string) => `fx${i}${s}`;
  if (e.type === "texture" && e.kind === "stamp") {
    return [
      seg(TEXTURE_KINDS, "stamp", (v) => update({ kind: v, ...(v === "wrinkled" ? { size: 88, radius: 8 } : v === "rough" ? { size: 6, radius: 3 } : v === "stamp" ? { size: 16, radius: 4 } : v === "brush" ? { size: 18, radius: 0 } : { size: 22, radius: 18 }) })),
      pair(num("Spacing", e.size ?? 16, k("sx"), (v) => update({ size: Math.max(4, v) })), num("Hole", e.radius ?? 4, k("r"), (v) => update({ radius: Math.max(1, v) }))),
    ];
  }
  if (e.type === "texture") {
    return [
      seg(TEXTURE_KINDS, (e.kind ?? "torn") as (typeof TEXTURE_KINDS)[number], (v) => update({ kind: v, ...(v === "wrinkled" ? { size: 88, radius: 8 } : v === "rough" ? { size: 6, radius: 3 } : v === "stamp" ? { size: 16, radius: 4 } : v === "brush" ? { size: 18, radius: 0 } : { size: 22, radius: 18 }) })),
      pair(num("Size X", e.size ?? 22, k("sx"), (v) => update({ size: Math.max(2, v) })), num("Size Y", e.size2 ?? e.size ?? 22, k("sy"), (v) => update({ size2: Math.max(2, v) }))),
      pair(num("Radius", e.radius ?? 18, k("r"), (v) => update({ radius: Math.max(0, v) })), num("Seed", e.seed ?? 1, k("seed"), (v) => update({ seed: Math.max(0, Math.round(v)) }))),
      check("Clip to shape", !!e.clip, (v) => update({ clip: v || undefined })),
    ];
  }
  if (e.type === "noise") {
    const rows = [
      seg(NOISE_MODES, (e.mode ?? "mono") as (typeof NOISE_MODES)[number], (v) => update({ mode: v })),
      pair(num("Size", e.size ?? 0.8, k("ns"), (v) => update({ size: Math.max(0.1, v) })), num("Density %", e.density ?? 45, k("nd"), (v) => update({ density: Math.max(0, Math.min(100, v)) }))),
    ];
    if (e.mode === "duo") rows.push(h.color(e.color, k("nc"), (v) => v && update({ color: v })));
    return rows;
  }
  if (e.type === "blur") {
    const rows = [seg(["uniform", "progressive"] as const, e.progressive ? "progressive" : "uniform", (v) => update(v === "progressive" ? { progressive: true, start: 0, end: e.blur || 12, from: 35, angle: 180 } : { progressive: undefined }))];
    if (!e.progressive) rows.push(pair(num("Blur", e.blur, k("b"), (v) => update({ blur: Math.max(0, v) })), el("span")));
    else rows.push(
      pair(num("Start", e.start ?? 0, k("ps"), (v) => update({ start: Math.max(0, v) })), num("End", e.end ?? e.blur, k("pe"), (v) => update({ end: Math.max(0, v), blur: Math.max(0, v) }))),
      pair(num("From %", e.from ?? 35, k("pf"), (v) => update({ from: Math.max(0, Math.min(100, v)) })), num("Angle", e.angle ?? 180, k("pa"), (v) => update({ angle: v }))),
    );
    return rows;
  }
  if (e.type === "glass") {
    return [
      pair(num("Frost", e.frost ?? e.blur, k("gf"), (v) => update({ frost: Math.max(0, v), blur: Math.max(0, v) })), num("Refraction", e.refract ?? 0, k("gr"), (v) => update({ refract: Math.max(0, v) || undefined }))),
      pair(num("Dispersion", e.disperse ?? 0, k("gd"), (v) => update({ disperse: Math.max(0, Math.min(1, v)) || undefined })), num("Light °", e.light ?? 45, k("gl"), (v) => update({ light: v }))),
      pair(num("Intensity %", e.intensity ?? 60, k("gi"), (v) => update({ intensity: Math.max(0, Math.min(100, v)), light: e.light ?? 45 })), el("span")),
    ];
  }
  if (e.type === "bgblur") return [pair(num("Blur", e.blur, k("b"), (v) => update({ blur: Math.max(0, v) })), el("span"))];
  if (e.type === "shader" && e.kind === "halftone") {
    return [
      select(SHADERS.map((x) => [x, x[0].toUpperCase() + x.slice(1)] as [string, string]), "halftone", (v) => update({ kind: v, ...(v === "halftone" ? {} : { colors: ["#ff6b6b", "#845ef7", "#339af0"] }) })),
      pair(num("Dot scale", e.size ?? 12, k("hs"), (v) => update({ size: Math.max(3, v) })), num("Angle", e.angle ?? 45, k("ha"), (v) => update({ angle: v }))),
      h.color(e.color || "#000000", k("hc"), (v) => v && update({ color: v })),
      h.color(e.colors?.[0] ?? "", k("hb"), (v) => update({ colors: v ? [v] : undefined })),
      pair(num("Contrast %", e.contrast ?? 100, k("hk"), (v) => update({ contrast: Math.max(10, v) })), num("Spacing", e.spacing ?? 0, k("hg"), (v) => update({ spacing: Math.max(0, v) }))),
      seg(DOT_SHAPES, (e.dotShape ?? "circle") as (typeof DOT_SHAPES)[number], (v) => update({ dotShape: v })),
      check("Invert", !!e.invert, (v) => update({ invert: v || undefined })),
    ];
  }
  if (e.type === "shader") {
    const cols = e.colors ?? ["#ff6b6b", "#845ef7", "#339af0"];
    return [
      select(SHADERS.map((x) => [x, x[0].toUpperCase() + x.slice(1)] as [string, string]), e.kind ?? "liquid", (v) => update({ kind: v, ...(v === "halftone" ? { color: "#000000", colors: ["#ffffff"], size: 12, angle: 45 } : {}) })),
      ...cols.map((c, j) => h.color(c, k(`sc${j}`), (v) => v && update({ colors: cols.map((x, m) => (m === j ? v : x)) }))),
      pair(num("Scale", e.size ?? 1, k("ss"), (v) => update({ size: Math.max(0.2, v) })), num("Seed", e.seed ?? 1, k("sd"), (v) => update({ seed: Math.max(0, Math.round(v)) }))),
    ];
  }
  return null;
}

export type StrokeTab = "basic" | "dynamic" | "brush";

/** A brush's look, drawn with its own filter. */
function brushPreview(kind: string): HTMLElement {
  const box = el("span", "dws-brush-line");
  box.style.filter = kind === "taper" ? "" : brushFilter(kind, 2);
  if (kind === "taper") box.style.maskImage = "linear-gradient(90deg, transparent, #000 22%, #000 78%, transparent)";
  return box;
}

/** The floating Stroke settings (Figma's): Basic (style, width profile, join), Dynamic (frequency, wiggle,
 *  smoothen), Brush (the brushes with their look, direction, width profile). Brush: lines and vectors only. */
export function strokeSettings(h: EffectHost, n: DrawNode, shown: DrawNode, tab: StrokeTab, setTab: (t: StrokeTab) => void, close: () => void): HTMLElement {
  const pop = el("div", "dws-pop");
  pop.addEventListener("pointerdown", (e) => e.stopPropagation());
  const head = el("div", "dws-pop-h");
  const x = el("button", "dwp-x", "×");
  x.type = "button";
  x.setAttribute("aria-label", "Close stroke settings");
  x.addEventListener("click", close);
  head.append(el("b", "", "Stroke settings"), x);
  const line = shown.type === "line" || shown.type === "vector";
  const tabs = (line ? ["basic", "dynamic", "brush"] : ["basic", "dynamic"]) as StrokeTab[];
  pop.append(head, seg(tabs, tab, setTab));
  const field = (label: string, control: HTMLElement) => {
    const r = el("div", "dws-pop-row");
    r.append(el("span", "", label), control);
    return r;
  };
  const profileSelect = () => select(PROFILES.map((p) => [p, p === "uniform" ? "Uniform" : p === "taper" ? "Taper both ends" : p === "start" ? "Thin start" : "Thin end"] as [string, string]), shown.strokeProfile ?? "uniform", (v) => h.change(() => (n.strokeProfile = v === "uniform" ? undefined : (v as "taper" | "start" | "end"))));
  if (tab === "basic") {
    pop.append(field("Style", select([["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"], ["custom", "Custom"]], shown.strokeDash ? "custom" : shown.strokeStyle ?? "solid", (v) => h.change(() => {
      n.strokeStyle = v === "solid" || v === "custom" ? undefined : (v as "dashed" | "dotted");
      n.strokeDash = v === "custom" ? { dash: 12, gap: 8 } : undefined;
      n.strokeDynamic = undefined;
      n.brush = undefined;
    }))));
    if (shown.strokeDash) {
      const d = shown.strokeDash;
      const set = (patch: Partial<StrokeDash>) => h.change(() => (n.strokeDash = { ...d, ...patch }));
      pop.append(
        field("Dash", num("", d.dash, "dashLen", (v) => set({ dash: Math.max(0, v) }))),
        field("Gap", num("", d.gap, "dashGap", (v) => set({ gap: Math.max(0, v) }))),
        field("Cap", select([["butt", "Flat"], ["round", "Round"], ["square", "Square"]], d.cap ?? "butt", (v) => set({ cap: v === "butt" ? undefined : (v as DashCap) }))),
      );
    }
    if (line) {
      pop.append(field("Width profile", profileSelect()));
      if (shown.type === "vector") {
        const joins = el("div", "seg dwp-seg");
        for (const j of ["miter", "round", "bevel"] as const) {
          const b = el("button", (shown.strokeJoin ?? "round") === j ? "on" : "", j[0].toUpperCase() + j.slice(1));
          b.type = "button";
          b.addEventListener("click", () => h.change(() => (n.strokeJoin = j === "round" ? undefined : j)));
          joins.append(b);
        }
        pop.append(field("Join", joins));
      }
    }
  } else if (tab === "dynamic") {
    const d = shown.strokeDynamic ?? { freq: 7, wiggle: 30, smooth: 50 };
    const set = (patch: Partial<typeof d>) => h.change(() => {
      n.strokeDynamic = { ...d, ...patch };
      n.brush = undefined;
    });
    pop.append(
      field("Frequency", num("", d.freq, "dynFreq", (v) => set({ freq: Math.max(0.5, v) }))),
      field("Wiggle %", num("", d.wiggle, "dynWiggle", (v) => set({ wiggle: Math.max(0, v) }))),
      field("Smoothen %", num("", d.smooth, "dynSmooth", (v) => set({ smooth: Math.max(0, Math.min(100, v)) }))),
      field("Seed", num("", d.seed ?? 1, "dynSeed", (v) => set({ seed: Math.max(0, Math.round(v)) }))),
    );
    if (!shown.strokeDynamic) pop.append(el("span", "dwp-note", "Change a value to turn it on. With the stroke the colour of the fill, the shape turns fluffy."));
  } else {
    const list = el("div", "dws-brushes");
    const current = shown.brush?.kind;
    for (const b of BRUSHES) {
      const row = el("button", `dws-brush${b === current ? " on" : ""}`);
      row.type = "button";
      row.append(el("span", "l", b[0].toUpperCase() + b.slice(1)), brushPreview(b));
      row.addEventListener("click", () => h.change(() => {
        n.brush = { kind: b, seed: shown.brush?.seed };
        n.strokeDynamic = undefined;
      }));
      list.append(row);
    }
    const dir = el("div", "seg dwp-seg");
    for (const [rev, label] of [[true, "←"], [false, "→"]] as const) {
      const btn = el("button", !!shown.strokeReverse === rev ? "on" : "", label);
      btn.type = "button";
      btn.setAttribute("aria-label", rev ? "Right to left" : "Left to right");
      btn.addEventListener("click", () => h.change(() => (n.strokeReverse = rev || undefined)));
      dir.append(btn);
    }
    pop.append(list, field("Direction", dir), field("Width profile", profileSelect()), field("Seed", num("", shown.brush?.seed ?? 1, "brushSeed", (v) => h.change(() => (n.brush = { kind: current ?? "honky-tonk", seed: Math.max(0, Math.round(v)) })))));
    if (current) {
      const off = el("button", "btn", "No brush");
      off.type = "button";
      off.addEventListener("click", () => h.change(() => (n.brush = undefined)));
      pop.append(off);
    }
  }
  return pop;
}

/** The Effects "+" menu: every kind, as Figma lists them. */
export function effectMenu(at: DOMRect, kinds: [Effect["type"], string][], add: (t: Effect["type"]) => void): void {
  document.querySelectorAll(".dws-menu").forEach((m) => m.remove());
  const menu = el("div", "dws-menu");
  const close = () => {
    menu.remove();
    document.removeEventListener("pointerdown", away, true);
  };
  const away = (e: Event) => {
    if (!menu.contains(e.target as Node)) close();
  };
  for (const [t, label] of kinds) {
    const b = el("button", "", label);
    b.type = "button";
    b.addEventListener("click", () => {
      close();
      add(t);
    });
    menu.append(b);
  }
  Object.assign(menu.style, { right: `${Math.max(8, window.innerWidth - at.right)}px`, top: `${Math.min(at.bottom + 4, window.innerHeight - 320)}px` });
  document.body.append(menu);
  document.addEventListener("pointerdown", away, true);
}
