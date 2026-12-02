// Motions: named keyframe animations kept in the design's list (mockup kanvas-motion-keyframe.png),
// like components and styles. A motion has tracks (one property each: x, y, scale, …) with
// keyframes at a percentage of its length; layers use it by name (motion="Carousel slide"), and
// changing it changes every layer that uses it. The agent reads and writes the same list.
// A track may name the layer it moves (on="dots"): one motion then keeps a carousel's slides and
// its dots in step, each layer taking the tracks meant for it.
import type { AnimKind } from "./draw-anim";
import type { DrawDoc, DrawNode } from "./draw-model";

export const MOTION_PROPS = ["x", "y", "scale", "rotate", "opacity", "blur", "fill", "active"] as const;
export type MotionProp = (typeof MOTION_PROPS)[number];
export const MOTION_EASES = ["linear", "smooth", "snappy", "spring", "hold"] as const;
export type MotionEase = (typeof MOTION_EASES)[number];

export const EASE_CSS: Record<MotionEase, string> = {
  linear: "linear",
  smooth: "cubic-bezier(.65,0,.35,1)",
  snappy: "cubic-bezier(.2,.7,.2,1)",
  spring: "cubic-bezier(.34,1.56,.64,1)",
  hold: "steps(1,end)",
};
/** The curve's handles, for drawing it (hold has none). */
export const EASE_CURVE: Record<MotionEase, [number, number, number, number] | null> = {
  linear: [0, 0, 1, 1],
  smooth: [0.65, 0, 0.35, 1],
  snappy: [0.2, 0.7, 0.2, 1],
  spring: [0.34, 1.56, 0.64, 1],
  hold: null,
};
export const PROP_UNIT: Record<MotionProp, string> = { x: "px", y: "px", scale: "×", rotate: "deg", opacity: "0–1", blur: "px", fill: "colour", active: "" };
export const PROP_LABEL: Record<MotionProp, string> = { x: "X", y: "Y", scale: "Scale", rotate: "Rotate", opacity: "Opacity", blur: "Blur", fill: "Fill", active: "Active dot" };
/** A property's value when a layer is at rest. */
export const PROP_REST: Record<MotionProp, number | string> = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1, blur: 0, fill: "#ffffff", active: 1 };

export interface MotionKey { at: number; v: number | string; ease?: MotionEase }
export interface MotionTrack { prop: MotionProp; on?: string; ease?: MotionEase; keys: MotionKey[] }
/** The carousel helper's settings; `auto`: the keyframes follow the layer (slides, widths) until edited by hand. */
export interface Carousel { slides?: number; hold: number; move: number; step?: number; dots?: string; auto?: boolean }
export interface Motion { name: string; ms: number; loop?: boolean; tracks: MotionTrack[]; carousel?: Carousel }
export type MotionStart = "load" | "view" | "scroll";
export interface MotionUse { name: string; delay?: number; plays?: "loop" | "once"; start?: MotionStart }

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const clampAt = (v: number) => Math.min(100, Math.max(0, round(v)));

/** "0%:0 28%:0 33%:-262~smooth": keyframes at a percentage, a value, the ease arriving there. */
export function parseKeys(prop: MotionProp, text: string): MotionKey[] {
  const keys: MotionKey[] = [];
  for (const w of text.trim().split(/\s+/).filter(Boolean)) {
    const m = /^(-?\d+(?:\.\d+)?)%:([^~]+)(?:~([a-z]+))?$/.exec(w);
    if (!m) throw new Error(`<Track prop="${prop}">: keyframes are "at%:value", e.g. "0%:0 50%:-8~smooth 100%:0", got "${w}"`);
    const v = prop === "fill" ? m[2] : Number(m[2]);
    if (typeof v === "number" && !Number.isFinite(v)) throw new Error(`<Track prop="${prop}">: "${m[2]}" is not a number`);
    if (m[3] && !(MOTION_EASES as readonly string[]).includes(m[3])) throw new Error(`<Track>: ease "${m[3]}": ${MOTION_EASES.join(" | ")}`);
    keys.push({ at: clampAt(Number(m[1])), v, ...(m[3] ? { ease: m[3] as MotionEase } : {}) });
  }
  if (!keys.length) throw new Error(`<Track prop="${prop}"> has no keyframes: "0%:0 100%:1"`);
  return keys.sort((a, b) => a.at - b.at);
}

export const keysText = (keys: MotionKey[]) => keys.map((k) => `${round(k.at)}%:${typeof k.v === "number" ? round(k.v, 3) : k.v}${k.ease ? `~${k.ease}` : ""}`).join(" ");

/** "3 hold 2500 move 500 step 262 dots Dots": slides (or from the layer), times in ms. */
export function parseCarousel(v: string): Carousel {
  const w = v.trim().split(/\s+/);
  const c: Carousel = { hold: 2500, move: 500, auto: true };
  for (let i = 0; i < w.length; i++) {
    const k = w[i];
    if (/^\d+$/.test(k) && i === 0) c.slides = Math.max(2, Math.min(12, Number(k)));
    else if (k === "hold" || k === "move" || k === "step") {
      const n = Number(w[++i]);
      if (!Number.isFinite(n) || n < 0) throw new Error(`carousel: ${k} needs a number, got "${w[i]}"`);
      c[k] = k === "step" ? n : Math.max(100, n);
    } else if (k === "dots") c.dots = w[++i];
    else throw new Error(`carousel="3 hold 2500 move 500" (slides, ms each slide stays, ms to move; "step 262" px, "dots Dots" the dots layer), got "${k}"`);
  }
  return c;
}

export const carouselText = (c: Carousel) => [c.slides ?? "", `hold ${c.hold}`, `move ${c.move}`, c.step !== undefined ? `step ${c.step}` : "", c.dots ? `dots ${c.dots}` : ""].filter(Boolean).join(" ");

/** The keyframes of a carousel: each slide stays `hold` ms, moves in `move` ms; the dots follow. */
export function carouselMotion(c: Carousel, slides: number, step: number): { ms: number; tracks: MotionTrack[] } {
  const n = Math.max(2, Math.min(12, slides));
  const seg = c.hold + c.move;
  const total = n * seg;
  const at = (t: number) => clampAt((t / total) * 100);
  const x: MotionKey[] = [];
  const active: MotionKey[] = [{ at: 0, v: 1 }];
  for (let i = 0; i < n; i++) {
    const t0 = i * seg;
    if (i) x.push({ at: at(t0), v: -i * step, ease: "smooth" });
    else x.push({ at: 0, v: 0 });
    x.push({ at: at(t0 + c.hold), v: -i * step });
    if (i) active.push({ at: at(t0 - c.move / 2), v: i + 1 });
  }
  x.push({ at: 100, v: 0, ease: "smooth" });
  active.push({ at: at(total - c.move / 2), v: 1 });
  return { ms: total, tracks: [{ prop: "x", keys: x }, { prop: "active", on: c.dots ?? "dots", ease: "hold", keys: active }] };
}

interface TagLike { name: string; attrs: Record<string, string>; kids: (TagLike | string)[] }

/** <Motion name="…" ms="9000" loop="true"><Track prop="x" on="dots" ease="smooth">0%:0 …</Track></Motion>,
 *  or <Motion name="…" carousel="3 hold 2500 move 500"/>. */
export function parseMotion(tag: TagLike): Motion {
  const a = tag.attrs;
  const name = (a.name ?? "").trim();
  if (!name) throw new Error('<Motion> needs name="…" (layers use it as motion="…")');
  if (builtinKind(name)) throw new Error(`<Motion name="${name}">: that is a built-in motion; give yours another name`);
  const known = new Set(["name", "ms", "loop", "carousel"]);
  for (const k of Object.keys(a)) if (!known.has(k)) throw new Error(`<Motion> has no "${k}". Known: name ms loop carousel`);
  const m: Motion = { name, ms: 1000, tracks: [] };
  if (a.loop !== undefined) m.loop = a.loop !== "false";
  if (a.carousel !== undefined) {
    m.carousel = parseCarousel(a.carousel);
    m.loop ??= true;
    const built = carouselMotion(m.carousel, m.carousel.slides ?? 3, m.carousel.step ?? 300);
    Object.assign(m, built);
  }
  if (a.ms !== undefined) {
    const ms = Number(a.ms);
    if (!Number.isFinite(ms) || ms < 50 || ms > 120000) throw new Error(`<Motion ms="${a.ms}">: 50..120000`);
    m.ms = ms;
  }
  const tracks = tag.kids.filter((k): k is TagLike => typeof k !== "string");
  if (tag.kids.some((k) => typeof k === "string" && k.trim())) throw new Error("<Motion> holds <Track> tags only");
  if (tracks.length) {
    m.tracks = tracks.map((t) => {
      if (t.name.toLowerCase() !== "track") throw new Error(`<Motion> holds <Track> tags, not <${t.name}>`);
      const prop = t.attrs.prop as MotionProp;
      if (!MOTION_PROPS.includes(prop)) throw new Error(`<Track prop="${t.attrs.prop ?? ""}">: ${MOTION_PROPS.join(" | ")}`);
      const ease = t.attrs.ease as MotionEase | undefined;
      if (ease && !MOTION_EASES.includes(ease)) throw new Error(`<Track ease="${ease}">: ${MOTION_EASES.join(" | ")}`);
      const text = t.kids.filter((k): k is string => typeof k === "string").join(" ");
      return { prop, ...(t.attrs.on ? { on: t.attrs.on } : {}), ...(ease ? { ease } : {}), keys: parseKeys(prop, text) };
    });
    if (m.carousel) m.carousel.auto = false;
  }
  if (!m.tracks.length) throw new Error(`<Motion name="${name}"> needs <Track> children or carousel="…"`);
  return m;
}

/** A motion as markup: what the agent reads and may write back. */
export function motionText(m: Motion): string {
  const head = `<Motion name="${m.name}" ms="${m.ms}"${m.loop ? ' loop="true"' : ""}`;
  if (m.carousel?.auto) return `${head} carousel="${carouselText(m.carousel)}"/>`;
  const tracks = m.tracks.map((t) => `  <Track prop="${t.prop}"${t.on ? ` on="${t.on}"` : ""}${t.ease ? ` ease="${t.ease}"` : ""}>${keysText(t.keys)}</Track>`);
  return `${head}>\n${tracks.join("\n")}\n</Motion>`;
}

/** Put a motion in the design's list, replacing one of the same name. */
export function upsertMotion(doc: DrawDoc, m: Motion): void {
  const list = (doc.motions ??= []);
  const i = list.findIndex((x) => x.name === m.name);
  if (i >= 0) list[i] = m;
  else list.push(m);
}

export const motionOf = (doc: DrawDoc | undefined, name: string | undefined): Motion | undefined => (name ? doc?.motions?.find((m) => m.name === name) : undefined);

const onMatches = (on: string, name: string) => {
  const a = on.toLowerCase(), b = name.toLowerCase();
  return a === b || b.split(/[\s·_-]+/).includes(a);
};

/** The tracks a layer takes from a motion: those naming it, else those naming no layer. */
export function tracksFor(m: Motion, n: { name: string }): MotionTrack[] {
  const named = m.tracks.filter((t) => t.on && onMatches(t.on, n.name));
  return named.length ? named : m.tracks.filter((t) => !t.on);
}

/** A track's value at a percentage: numbers in between are interpolated, colours held. */
export function valueAt(t: MotionTrack, at: number): number | string {
  const k = t.keys;
  if (!k.length) return PROP_REST[t.prop];
  if (at <= k[0].at) return k[0].v;
  for (let i = 1; i < k.length; i++) {
    if (at <= k[i].at) {
      const a = k[i - 1], b = k[i];
      if (typeof a.v !== "number" || typeof b.v !== "number" || (b.ease ?? t.ease) === "hold") return at === b.at ? b.v : a.v;
      return a.v + ((b.v - a.v) * (at - a.at)) / (b.at - a.at || 1);
    }
  }
  return k[k.length - 1].v;
}

const slug = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `${s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "m"}${(h % 4096).toString(36)}`;
};

/** Properties that are animated together (x and y are one CSS translate). */
const GROUPS: { key: string; props: MotionProp[]; css: (v: Partial<Record<MotionProp, number | string>>) => string }[] = [
  { key: "t", props: ["x", "y"], css: (v) => `translate:${round(Number(v.x ?? 0))}px ${round(Number(v.y ?? 0))}px` },
  { key: "s", props: ["scale"], css: (v) => `scale:${round(Number(v.scale), 3)}` },
  { key: "r", props: ["rotate"], css: (v) => `rotate:${round(Number(v.rotate))}deg` },
  { key: "o", props: ["opacity"], css: (v) => `opacity:${round(Number(v.opacity), 3)}` },
  { key: "b", props: ["blur"], css: (v) => `filter:blur(${round(Number(v.blur))}px)` },
  { key: "f", props: ["fill"], css: (v) => `background-color:${String(v.fill)}` },
];
const ACTIVE_MAX = 12;
const DIM = 0.35;

const onKey = (on: string | undefined) => slug(on ?? "self");
const frameName = (m: Motion, on: string | undefined, part: string) => `dwm-${slug(m.name)}-${onKey(on)}-${part}`;

/** The groups of tracks that move one layer, each as a keyframes name. */
function groupsOf(m: Motion, tracks: MotionTrack[]): { name: string; tracks: MotionTrack[]; g: (typeof GROUPS)[number] }[] {
  const on = tracks[0]?.on;
  return GROUPS.map((g) => ({ g, tracks: tracks.filter((t) => g.props.includes(t.prop) && t.keys.length), name: frameName(m, on, g.key) })).filter((x) => x.tracks.length);
}

function framesCss(name: string, tracks: MotionTrack[], g: (typeof GROUPS)[number]): string {
  const ats = [...new Set([0, 100, ...tracks.flatMap((t) => t.keys.map((k) => k.at))])].sort((a, b) => a - b);
  const blocks = ats.map((at) => {
    const v: Partial<Record<MotionProp, number | string>> = {};
    for (const t of tracks) v[t.prop] = valueAt(t, at);
    // The ease of the stretch that starts here: the one the next keyframe arrives with.
    let ease: MotionEase = "smooth";
    let next = Infinity;
    for (const t of tracks) {
      const k = t.keys.find((x) => x.at > at);
      if (k && k.at < next) {
        next = k.at;
        ease = k.ease ?? t.ease ?? "smooth";
      }
    }
    return `${round(at)}%{${g.css(v)};animation-timing-function:${EASE_CSS[ease]}}`;
  });
  return `@keyframes ${name}{${blocks.join("")}}`;
}

/** The keyframes of every motion of the design, for the canvas and exported pages. */
export function motionSheet(doc: DrawDoc): string {
  const out: string[] = [];
  for (const m of doc.motions ?? []) {
    const ons = [...new Set(m.tracks.map((t) => t.on))];
    for (const on of ons) {
      const tracks = m.tracks.filter((t) => t.on === on);
      for (const x of groupsOf(m, tracks)) out.push(framesCss(x.name, x.tracks, x.g));
      const active = tracks.find((t) => t.prop === "active" && t.keys.length);
      if (!active) continue;
      const ats = [...new Set([0, 100, ...active.keys.map((k) => k.at)])].sort((a, b) => a - b);
      for (let i = 0; i < ACTIVE_MAX; i++) {
        const blocks = ats.map((at) => `${round(at)}%{opacity:${Math.round(Number(valueAt({ ...active, ease: "hold" }, at))) === i + 1 ? 1 : DIM};animation-timing-function:steps(1,end)}`);
        out.push(`@keyframes ${frameName(m, on, `a${i}`)}{${blocks.join("")}}`);
      }
    }
  }
  return out.join("\n");
}

function playing(m: Motion, use: MotionUse, ms = m.ms): string {
  const loop = (use.plays ?? (m.loop ? "loop" : "once")) === "loop" && (use.start ?? "load") === "load";
  return `${ms}ms linear ${use.start && use.start !== "load" ? 0 : use.delay ?? 0}ms ${loop ? "infinite" : "1"} both`;
}

/** The CSS a layer gets from motions: its own, and the dot it is in a parent's "active" track. */
export function motionCss(doc: DrawDoc, n: DrawNode, parent: DrawNode | null): Record<string, string> | null {
  const list: string[] = [];
  const out: Record<string, string> = {};
  const m = motionOf(doc, n.motion?.name);
  if (m && n.motion) {
    for (const x of groupsOf(m, tracksFor(m, n))) list.push(`${x.name} ${playing(m, n.motion)}`);
    const start = n.motion.start ?? "load";
    if (start === "view") Object.assign(out, { "animation-timeline": "view()", "animation-range": "entry 0% cover 45%" });
    if (start === "scroll") out["animation-timeline"] = "scroll(nearest block)";
  }
  const pm = parent?.motion ? motionOf(doc, parent.motion.name) : undefined;
  if (pm && parent?.motion) {
    const tracks = tracksFor(pm, parent);
    const active = tracks.find((t) => t.prop === "active" && t.keys.length);
    const i = active ? (parent.children ?? []).findIndex((c) => c.id === n.id) : -1;
    if (active && i >= 0 && i < ACTIVE_MAX) list.push(`${frameName(pm, tracks[0].on, `a${i}`)} ${playing(pm, parent.motion)}`);
  }
  if (!list.length) return null;
  return { animation: list.join(", "), ...out };
}

/** Whether a layer moves by a motion (its own, or as a child of an "active" track). */
export const movesByMotion = (n: DrawNode, parent: DrawNode | null) => !!n.motion || !!parent?.motion;

// ---- the built-in motions: today's presets, kept as keyframes so one can be copied and edited ----

const BUILT: Record<AnimKind, { ms: number; loop?: boolean; tracks: [MotionProp, string, MotionEase?][] }> = {
  "fade": { ms: 450, tracks: [["opacity", "0%:0 100%:1"]] },
  "fade-up": { ms: 450, tracks: [["opacity", "0%:0 100%:1"], ["y", "0%:16 100%:0"]] },
  "fade-down": { ms: 450, tracks: [["opacity", "0%:0 100%:1"], ["y", "0%:-16 100%:0"]] },
  "slide-left": { ms: 450, tracks: [["opacity", "0%:0 100%:1"], ["x", "0%:32 100%:0"]] },
  "slide-right": { ms: 450, tracks: [["opacity", "0%:0 100%:1"], ["x", "0%:-32 100%:0"]] },
  "scale-in": { ms: 450, tracks: [["opacity", "0%:0 100%:1"], ["scale", "0%:0.92 100%:1"]] },
  "pop": { ms: 400, tracks: [["opacity", "0%:0 100%:1"], ["scale", "0%:0.6 100%:1", "spring"]] },
  "blur-in": { ms: 450, tracks: [["opacity", "0%:0 100%:1"], ["blur", "0%:12 100%:0"]] },
  "float": { ms: 2400, loop: true, tracks: [["y", "0%:0 50%:-8 100%:0"]] },
  "pulse": { ms: 2400, loop: true, tracks: [["scale", "0%:1 50%:1.05 100%:1"], ["opacity", "0%:1 50%:0.85 100%:1"]] },
  "spin": { ms: 2400, loop: true, tracks: [["rotate", "0%:0 100%:360", "linear"]] },
  "shimmer": { ms: 2400, loop: true, tracks: [["opacity", "0%:1 50%:0.55 100%:1"]] },
  "wiggle": { ms: 2400, loop: true, tracks: [["rotate", "0%:0 25%:-3 75%:3 100%:0"]] },
};

export const builtinName = (k: AnimKind) => k[0].toUpperCase() + k.slice(1).replace("-", " ");
export const BUILTIN_KINDS = Object.keys(BUILT) as AnimKind[];

/** "Fade up" / "fade-up" → the preset, or undefined. */
export function builtinKind(name: string): AnimKind | undefined {
  const k = name.trim().toLowerCase().replace(/\s+/g, "-");
  return (BUILTIN_KINDS as string[]).includes(k) ? (k as AnimKind) : undefined;
}

/** A built-in as an ordinary motion, to edit under a new name. */
export function builtinMotion(k: AnimKind, name = `${builtinName(k)} copy`): Motion {
  const b = BUILT[k];
  return { name, ms: b.ms, ...(b.loop ? { loop: true } : {}), tracks: b.tracks.map(([prop, keys, ease]) => ({ prop, keys: parseKeys(prop, keys), ...(ease ? { ease } : {}) })) };
}

/** A name not taken yet: "Motion 1", "Fade up copy 2". */
export function freeMotionName(doc: DrawDoc, base: string): string {
  const taken = new Set((doc.motions ?? []).map((m) => m.name));
  if (!taken.has(base) && !builtinKind(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
}

function eachNode(doc: DrawDoc, f: (n: DrawNode, parent: DrawNode | null) => void): void {
  const go = (n: DrawNode, p: DrawNode | null) => {
    f(n, p);
    for (const c of n.children ?? []) go(c, n);
  };
  for (const s of doc.screens) go(s, null);
  for (const c of doc.components ?? []) go(c.root, null);
}

/** How many layers use each motion; built-ins by "builtin:<kind>". */
export function motionUses(doc: DrawDoc): Map<string, number> {
  const uses = new Map<string, number>();
  const add = (k: string) => uses.set(k, (uses.get(k) ?? 0) + 1);
  eachNode(doc, (n) => {
    if (n.motion?.name) add(n.motion.name);
    if (n.animate) add(`builtin:${n.animate.kind}`);
  });
  return uses;
}

/** The layers using a motion, by name. */
export function motionLayers(doc: DrawDoc, name: string): DrawNode[] {
  const out: DrawNode[] = [];
  eachNode(doc, (n) => {
    if (n.motion?.name === name) out.push(n);
  });
  return out;
}

/** The carousel's slides and step from the layer that moves: its children and gap. */
export function carouselShape(doc: DrawDoc, m: Motion): { slides: number; step: number } | null {
  const row = motionLayers(doc, m.name).find((n) => (n.children?.length ?? 0) >= 2 && tracksFor(m, n).some((t) => t.prop === "x"));
  if (!row) return null;
  const first = row.children![0];
  const gap = row.layout?.gap ?? 0;
  return { slides: row.children!.length, step: Math.round((row.layout?.dir === "column" ? first.h : first.w) + gap) };
}

/** Rebuild a carousel's keyframes from its settings and the layer it moves. */
export function rebuildCarousel(doc: DrawDoc, m: Motion): void {
  if (!m.carousel) return;
  const shape = carouselShape(doc, m);
  const built = carouselMotion(m.carousel, m.carousel.slides ?? shape?.slides ?? 3, m.carousel.step ?? shape?.step ?? 300);
  m.ms = built.ms;
  m.tracks = built.tracks;
}

/** After a change: carousels still on their helper follow their layers. Returns notes for the agent. */
export function refreshMotions(doc: DrawDoc): string[] {
  for (const m of doc.motions ?? []) if (m.carousel?.auto) rebuildCarousel(doc, m);
  const names = new Set((doc.motions ?? []).map((m) => m.name));
  const missing = new Set<string>();
  eachNode(doc, (n) => {
    if (n.motion?.name && !names.has(n.motion.name)) missing.add(n.motion.name);
  });
  return missing.size ? [`motion="…" names no motion: ${[...missing].join(", ")}. Define it with <Motion name="…"> (op motion) or use a built-in (${BUILTIN_KINDS.map(builtinName).join(", ")}).`] : [];
}

/** motion/delay/plays/start written on a layer, settled once its attributes are read: a built-in
 *  name becomes the preset (animate), a delay without a motion goes to the preset. */
export function settleMotion(n: DrawNode): void {
  const use = n.motion;
  if (!use) return;
  const kind = use.name ? builtinKind(use.name) : undefined;
  if (kind) {
    n.animate = { ...(n.animate?.kind === kind ? n.animate : { kind, ms: BUILT[kind].ms }), ...(use.delay ? { delay: use.delay } : {}) };
    n.motion = undefined;
  } else if (!use.name) {
    if (n.animate && use.delay) n.animate = { ...n.animate, delay: use.delay };
    n.motion = undefined;
  }
}

/** A layer's motion attributes as markup. */
export function useAttrs(u: MotionUse): [string, string][] {
  return [["motion", u.name], ...(u.delay ? [["delay", String(u.delay)] as [string, string]] : []), ...(u.plays ? [["plays", u.plays] as [string, string]] : []), ...(u.start && u.start !== "load" ? [["start", u.start] as [string, string]] : [])];
}

/** The motion list for kanvas_baca. */
export function motionsSummary(doc: DrawDoc): string {
  const list = doc.motions ?? [];
  if (!list.length) return "";
  const uses = motionUses(doc);
  const lines = ['Motions (use one with motion="Name" on a layer; change one by writing <Motion> again with the same name, op motion):'];
  for (const m of list) {
    const layers = motionLayers(doc, m.name).map((n) => n.name);
    lines.push(`- ${m.name}: ${round(m.ms / 1000, 2)} s${m.loop ? " loop" : ""}, ${m.tracks.map((t) => `${t.prop}${t.on ? `(${t.on})` : ""}`).join(" · ")}; ${uses.get(m.name) ? `on ${[...new Set(layers)].slice(0, 6).join(", ")}` : "unused"}`);
  }
  if (list.length <= 6) lines.push(...list.map(motionText));
  return lines.join("\n");
}
