// UI animation and sprites: a layer comes in (fade-up, slide, pop …) or keeps moving (float,
// pulse, spin, shimmer), and a picture strip plays as a sprite. One fixed sheet of keyframes
// is put into the canvas and into every exported page, so the agent only names a preset.
// Pictures of a screen (kanvas_lihat, thumbnails, lint) are taken still, at the end state.

export const ENTER = ["fade", "fade-up", "fade-down", "slide-left", "slide-right", "scale-in", "pop", "blur-in"] as const;
export const LOOP = ["float", "pulse", "spin", "shimmer", "wiggle"] as const;
export const ANIMS = [...ENTER, ...LOOP] as const;
export type AnimKind = (typeof ANIMS)[number];
const EASES = { out: "cubic-bezier(.2,.7,.2,1)", spring: "cubic-bezier(.34,1.56,.64,1)", linear: "linear", "in-out": "ease-in-out" } as const;

export interface Anim { kind: AnimKind; ms: number; delay?: number; ease?: keyof typeof EASES }
export interface Sprite { frames: number; fps: number }

/** "fade-up 400 delay 120 spring"; loops default to a slower beat. */
export function parseAnim(v: string): Anim {
  const w = v.trim().split(/\s+/);
  const kind = w[0] as AnimKind;
  if (!ANIMS.includes(kind)) throw new Error(`animate: ${ANIMS.join(" | ")} ("fade-up 400 delay 120"), got "${w[0]}"`);
  const out: Anim = { kind, ms: (LOOP as readonly string[]).includes(kind) ? 2400 : 450 };
  for (let i = 1; i < w.length; i++) {
    if (w[i] === "delay") out.delay = Math.max(0, Number(w[++i]) || 0);
    else if (w[i] in EASES) out.ease = w[i] as keyof typeof EASES;
    else if (/^\d+$/.test(w[i])) out.ms = Math.max(50, Number(w[i]));
    else throw new Error(`animate: "${w[i]}" is not a duration in ms, "delay <ms>" or an ease (${Object.keys(EASES).join(", ")})`);
  }
  return out;
}

export const animText = (a: Anim) => [a.kind, String(a.ms), a.delay ? `delay ${a.delay}` : "", a.ease ?? ""].filter(Boolean).join(" ");

/** "8 frames 12 fps" (or "8 12"). */
export function parseSprite(v: string): Sprite {
  const n = v.match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
  const [frames, fps = 12] = n;
  if (!frames || frames < 2 || frames > 120 || !Number.isInteger(frames) || fps <= 0 || fps > 60) throw new Error(`sprite: "8 frames 12 fps" (a picture strip of frames side by side), got "${v}"`);
  return { frames, fps };
}

export const spriteText = (s: Sprite) => `${s.frames} frames ${s.fps} fps`;

/** The CSS for a layer: its animation, and a sprite's strip size. */
export function animCss(a: Anim | undefined, s: Sprite | undefined): Record<string, string> {
  const parts: string[] = [];
  const out: Record<string, string> = {};
  if (a) {
    const loop = (LOOP as readonly string[]).includes(a.kind);
    const ease = EASES[a.ease ?? (a.kind === "pop" ? "spring" : loop ? "in-out" : "out")];
    parts.push(`dw-${a.kind} ${a.ms}ms ${a.kind === "spin" ? "linear" : ease} ${a.delay ?? 0}ms ${loop ? "infinite" : "both"}`);
  }
  if (s) {
    out["background-size"] = `${s.frames * 100}% 100%`;
    out["background-repeat"] = "no-repeat";
    parts.push(`dw-sprite ${Math.round((s.frames / s.fps) * 1000)}ms steps(${s.frames}, jump-none) infinite`);
  }
  if (parts.length) out.animation = parts.join(", ");
  return out;
}

/** The keyframes every animated page needs; still pictures turn them off. */
export const ANIM_CSS = `@keyframes dw-fade{from{opacity:0}}
@keyframes dw-fade-up{from{opacity:0;translate:0 16px}}
@keyframes dw-fade-down{from{opacity:0;translate:0 -16px}}
@keyframes dw-slide-left{from{opacity:0;translate:32px 0}}
@keyframes dw-slide-right{from{opacity:0;translate:-32px 0}}
@keyframes dw-scale-in{from{opacity:0;scale:.92}}
@keyframes dw-pop{0%{opacity:0;scale:.6}100%{opacity:1;scale:1}}
@keyframes dw-blur-in{from{opacity:0;filter:blur(12px)}}
@keyframes dw-float{50%{translate:0 -8px}}
@keyframes dw-pulse{50%{scale:1.05;opacity:.85}}
@keyframes dw-spin{to{rotate:360deg}}
@keyframes dw-shimmer{50%{opacity:.55}}
@keyframes dw-wiggle{25%{rotate:-3deg}75%{rotate:3deg}}
@keyframes dw-sprite{from{background-position:0 0}to{background-position:100% 0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;

/** For a still picture of a screen: every animation at its end state. */
export const STILL_CSS = "*{animation:none!important}";

/** Whether any layer of the design moves. */
export function animated(nodes: { animate?: Anim; sprite?: Sprite; children?: unknown[] }[]): boolean {
  return nodes.some((n) => !!n.animate || !!n.sprite || animated((n.children ?? []) as typeof nodes));
}

// Interaction: how a layer answers the pointer in the product (hover, press). Not run on the
// canvas, where the pointer selects; the exported page and React carry them as data
// attributes styled by one sheet.
export const HOVERS = ["lift", "glow", "scale", "darken", "underline"] as const;
export const PRESSES = ["shrink", "darken"] as const;
export type Hover = (typeof HOVERS)[number];
export type Press = (typeof PRESSES)[number];

export function parseHover(v: string): Hover {
  if (!(HOVERS as readonly string[]).includes(v.trim())) throw new Error(`hover: ${HOVERS.join(" | ")}, got "${v}"`);
  return v.trim() as Hover;
}

export function parsePress(v: string): Press {
  if (!(PRESSES as readonly string[]).includes(v.trim())) throw new Error(`press: ${PRESSES.join(" | ")}, got "${v}"`);
  return v.trim() as Press;
}

/** The attributes an exported element carries for its interaction. */
export function interactAttrs(n: { hover?: Hover; press?: Press }): string {
  return `${n.hover ? ` data-hover="${n.hover}"` : ""}${n.press ? ` data-press="${n.press}"` : ""}`;
}

export const INTERACT_CSS = `[data-hover],[data-press]{cursor:pointer;transition:translate .18s cubic-bezier(.2,.7,.2,1),scale .18s cubic-bezier(.2,.7,.2,1),box-shadow .18s,filter .18s}
[data-hover=lift]:hover{translate:0 -3px;box-shadow:0 12px 28px rgb(0 0 0/.18)}
[data-hover=glow]:hover{filter:brightness(1.06) drop-shadow(0 0 14px rgb(255 255 255/.35))}
[data-hover=scale]:hover{scale:1.03}
[data-hover=darken]:hover{filter:brightness(.92)}
[data-hover=underline]:hover{text-decoration:underline;text-underline-offset:3px}
[data-press=shrink]:active{scale:.97}
[data-press=darken]:active{filter:brightness(.88)}
@media (prefers-reduced-motion:reduce){[data-hover],[data-press]{transition:none}}`;

/** Whether any layer answers the pointer. */
export function interactive(nodes: { hover?: Hover; press?: Press; children?: unknown[] }[]): boolean {
  return nodes.some((n) => !!n.hover || !!n.press || interactive((n.children ?? []) as typeof nodes));
}
