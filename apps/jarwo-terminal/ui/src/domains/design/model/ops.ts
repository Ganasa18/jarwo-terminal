// What an agent does to a design: a list of operations applied together, all
// or none, as one undo step — so it can be told what was wrong and try again.
// The canvas draws the result; what is new is shown being built, in order.
import { PENCIL_SMOOTHING, keepSamples, smoothStroke } from "../components/canvas/tools/pencil";
import { vectorFrom } from "./path";
import { refreshPatternSources } from "../render/pattern/pattern-source";
import { refreshMotions, settleMotion } from "./motion/motion";
import { detach, innerNode, makeComponent } from "./components";
import { applyInstanceAttrs, parseMarkup, parseTags, setAttr, takeMotion } from "./markup/markup";
import { sectionAround } from "../components/canvas/sections";
import { direction } from "../agent/styles";
import { parseScale, scaleTokens } from "./scale";
import { hasReferences, parseBrief, protectedIds, referenceNodes, thumbFor } from "../references/refs";
import { approveLayout, fillBox, fillBoxes, layOut, type BoxSpec } from "./layout-ops";
import { hasBoxes, screenHolding, waitText } from "./boxes";
import { applyConcept } from "../agent/concepts";
import { tokensFromPalette } from "../references/ref-palette";
import { find, hasDark, newId, pageOf, walk, type CompProp, type Component, type DrawDoc, type DrawNode, type ScreenIntent, type TextStyle } from "./document";
import { PATTERNS, guessType } from "../agent/patterns";

export interface Op {
  op: "screen" | "component" | "add" | "set" | "replace" | "remove" | "tokens" | "make_component" | "detach" | "comment" | "resolve" | "section" | "copy" | "brief" | "concept" | "pencil" | "motion" | "intent" | "states" | "layout" | "fill" | "approve";
  /** pencil: the stroke's points in its parent, [[x, y], …]; stroke colour, width, smoothing 0..100. */
  points?: [number, number][];
  stroke?: string;
  width?: number;
  smooth?: number;
  id?: string;
  name?: string;
  w?: number;
  h?: number;
  x?: number;
  y?: number;
  parent?: string;
  index?: number;
  markup?: string;
  /** screen: which page (made if new). */
  page?: string;
  /** section: the names of the screens it goes around; none: it is removed. */
  screens?: string[];
  /** comment: the note; author is who writes. */
  text?: string;
  author?: string;
  props?: Record<string, unknown>;
  mode?: "light" | "dark";
  /** component: its properties. */
  properties?: CompProp[];
  /** tokens: name → [light, dark] (or one value for both), or by mode. */
  tokens?: Record<string, string | [string, string] | Record<string, string>>;
  /** tokens: number variables, the same way. */
  numbers?: Record<string, number | [number, number] | Record<string, number>>;
  /** tokens: named text styles. */
  styles?: Record<string, TextStyle>;
  /** tokens: modes besides light and dark. */
  modes?: string[];
  /** tokens: a kanvas_gaya direction applied first (domains/design/agent/styles.ts). */
  direction?: string;
  /** tokens: "golden 16": type on φ steps, spacing on Fibonacci (domains/design/model/scale.ts). */
  scale?: string;
  /** copy: the copy's name. */
  as?: string;
  /** intent (and screen): the screen's purpose; intent names the screen by `screen` or `name`. */
  intent?: Partial<ScreenIntent>;
  screen?: string;
  user?: string;
  goal?: string;
  primary?: string;
  priority?: string[];
  type?: string;
  /** states: the states of a screen to make as copies ("empty", "error"…). */
  make?: string[];
  /** layout: the screen's boxes; fill: markup by box name (domains/design/model/layout-ops.ts). */
  boxes?: BoxSpec[] | Record<string, string>;
  /** layout: the screen's colour and its guides ("columns 4 14 24"). */
  fill?: string;
  grid?: string;
  /** approve: the owner's own words. */
  said?: string;
  /** brief: what is taken from each reference, what is not, and the product's own idea; main is the
   *  one followed strongly. tokens: from is a reference's name, its measured palette becomes the tokens. */
  from?: { ref: string; take: string }[] | string;
  main?: string;
  /** concept: the card picked from the last deal (its letter or name), and why. */
  pick?: string;
  card?: string;
  why?: string;
  skip?: string;
  own?: string;
}

export interface Applied {
  doc: DrawDoc;
  /** Screens touched, in the order they were. */
  screens: string[];
  /** Layers made, in order: what is shown being built. */
  fresh: string[];
  /** Layers changed. */
  changed: string[];
  notes: string[];
}

const GAP = 120;

/** After the last screen, in rows that get longer as there are more, so the whole stays about square. */
function nextPlace(doc: DrawDoc, page: string): { x: number; y: number } {
  const s = doc.screens.filter((n) => pageOf(doc, n) === page);
  if (!s.length) return { x: 0, y: 0 };
  const perRow = Math.max(6, Math.ceil(Math.sqrt(s.length * 2)));
  const lastRow = Math.max(...s.map((n) => n.y));
  const row = s.filter((n) => n.y === lastRow);
  if (row.length < perRow) return { x: Math.max(...row.map((n) => n.x + n.w)) + GAP, y: lastRow };
  return { x: 0, y: Math.max(...row.map((n) => n.y + n.h)) + GAP + 60 };
}

const ids = (nodes: DrawNode[]) => {
  const out: string[] = [];
  walk(nodes, (n) => out.push(n.id));
  return out;
};

function single(doc: DrawDoc, markup: string | undefined, what: string): DrawNode {
  const nodes = parseMarkup(doc, markup ?? "");
  if (nodes.length !== 1) throw new Error(`${what}: markup must be one parent tag (found ${nodes.length})`);
  return nodes[0];
}

/** Applies a batch to a copy; the original is not touched when one fails. */
/** An operation's kind; small models leave out "op" on the obvious case, a whole screen
 *  (markup with a size). */
export function opOf(o: Partial<Op>): string | undefined {
  return o.op ?? (o.markup && o.w !== undefined && o.h !== undefined ? "screen" : undefined);
}

const OP_NAMES = ["layout", "fill", "approve", "screen", "component", "concept", "tokens", "brief", "set", "add", "replace", "remove", "copy", "make_component", "detach", "section", "comment", "resolve", "pencil", "motion", "intent", "states"];

/** `alone`: nobody is there to approve a layout (a pipeline's design stage, Dark factory). */
export function applyOps(source: DrawDoc, ops: Op[], alone = false): Applied {
  const doc: DrawDoc = JSON.parse(JSON.stringify(source));
  doc.components ??= [];
  doc.tokens ??= {};
  const out: Applied = { doc, screens: [], fresh: [], changed: [], notes: [] };
  const touch = (id: string) => {
    if (!out.screens.includes(id)) out.screens.push(id);
  };
  const screenOfNode = (id: string) => doc.screens.find((s) => s.id === id.split("/")[0] || ids([s]).includes(id.split("/")[0]));
  const needNode = (o: Op): DrawNode => {
    if (o.id?.includes("/")) {
      const inner = innerNode(doc, o.id);
      if (!inner) throw new Error(`layer "${o.id}" does not exist`);
      return inner;
    }
    const hit = o.id ? find(doc, o.id)?.node : doc.screens.find((s) => s.name === o.name);
    if (!hit) throw new Error(`"${o.id ?? o.name}" does not exist. Read it first with kanvas_baca.`);
    return hit;
  };
  // The owner's references are read, never written.
  const kept = protectedIds(source);
  const guard = (id: string | undefined) => {
    if (id && kept.has(id.split("/")[0])) throw new Error(`"${id}" is a reference the owner marked: take from it, do not change it`);
  };
  // Boxes the owner has not approved: no content yet.
  const settled = (id: string) => {
    const s = screenHolding(doc, id.split("/")[0]);
    if (s?.waiting) throw new Error(waitText(s));
  };
  const needBrief = () => {
    if (!doc.brief && (doc.needsBrief || hasReferences(doc))) throw new Error("this design has references: write op brief first (from: [{ref, take}] for each, skip, own), then the screens");
  };
  /** The page a screen goes on, made if new. */
  const pageFor = (wanted: string | undefined, old: DrawNode | undefined) => {
    const page = wanted ?? (old ? pageOf(doc, old) : doc.pages?.[0] ?? "Page 1");
    if (!(doc.pages ??= ["Page 1"]).includes(page)) doc.pages.push(page);
    return page;
  };
  // An intent or states written before its screen in the same batch waits for it (agents put it first).
  const late = (o: Op) => opOf(o) === "intent" || opOf(o) === "states";
  const order = [...ops.keys()].sort((a, b) => Number(late(ops[a])) - Number(late(ops[b])));
  order.forEach((i) => {
    const o = ops[i];
    try {
      if (!o.op) (o as Op).op = opOf(o) as Op["op"];
      if (!o.op) throw new Error(`each operation needs "op": ${OP_NAMES.join(", ")} (a screen: {"op":"screen","name":"Home","w":390,"h":844,"markup":"…"})`);
      switch (o.op) {
        case "screen": {
          if (!o.name) throw new Error("screen needs name");
          const w = o.w ?? 390;
          const h = o.h ?? 844;
          const body = o.markup ? parseMarkup(doc, o.markup) : [];
          const old = doc.screens.find((s) => s.name === o.name);
          guard(old?.id);
          // A screen is only ever replaced on its own page; a version elsewhere is a copy.
          if (old && o.page && o.page !== pageOf(doc, old)) throw new Error(`screen "${o.name}" is on page "${pageOf(doc, old)}"; for a new version on page "${o.page}" use {op:"copy",name:"${o.name}",as:"<new name>",page:"${o.page}"} and change the copy, or give this screen a new name`);
          if (old) out.notes.push(`Screen ${o.name} was replaced in place (the owner can undo). To fix what a check flags, change those layers by id with set or replace instead of writing the screen again.`);
          if (old && hasBoxes(old)) throw new Error(old.waiting ? waitText(old) : `"${o.name}" is laid out in boxes: put content in them with {"op":"fill","screen":"${o.name}","boxes":{"<box>":"<markup>"}}, and move or add boxes with op layout`);
          if (!old) needBrief();
          // One tag with auto layout: it is the screen. Otherwise they are put in it.
          const only = body.length === 1 && body[0].type === "frame" ? body[0] : null;
          const base = only ?? { id: newId(), type: "frame" as const, name: o.name, x: 0, y: 0, w, h, fill: "#ffffff", children: body };
          const page = pageFor(o.page, old);
          const at = old ? { x: old.x, y: old.y } : { x: o.x ?? nextPlace(doc, page).x, y: o.y ?? nextPlace(doc, page).y };
          const s: DrawNode = { ...base, id: old?.id ?? base.id, name: o.name, page, ...at, w, h, sizeW: undefined, sizeH: undefined, clip: base.clip ?? true, fill: base.fill ?? "#ffffff", mode: o.mode ?? base.mode };
          s.intent = o.intent ? intentOf(o.intent, old?.intent ?? base.intent) : old?.intent ?? base.intent ?? { type: guessType(o.name), guessed: true };
          if (old) {
            const lost = droppedNames(old, s);
            if (lost.length) out.notes.push(lostNote(o.name, lost));
          }
          if (old) doc.screens[doc.screens.indexOf(old)] = s;
          else doc.screens.push(s);
          touch(s.id);
          out.fresh.push(...ids(s.children ?? []));
          break;
        }
        case "layout": {
          const name = o.screen ?? o.name;
          if (!name) throw new Error("layout needs screen: its name");
          const old = doc.screens.find((s) => s.name === name);
          guard(old?.id);
          if (!old) needBrief();
          const r = layOut(doc, { ...o, screen: name }, old, alone);
          if (!old) {
            const page = pageFor(o.page, undefined);
            const at = nextPlace(doc, page);
            Object.assign(r.screen, { page, x: o.x ?? at.x, y: o.y ?? at.y });
            doc.screens.push(r.screen);
          }
          if (o.intent || !r.screen.intent) r.screen.intent = o.intent ? intentOf(o.intent, old?.intent) : { type: guessType(name), guessed: true };
          touch(r.screen.id);
          out.fresh.push(...r.fresh);
          out.notes.push(...r.notes);
          break;
        }
        case "fill": {
          const name = o.screen ?? o.name;
          const s = doc.screens.find((x) => x.name === name || x.id === name);
          if (!s) throw new Error(`fill needs screen: the name of a screen. There are: ${doc.screens.map((x) => x.name).slice(0, 12).join(", ") || "none yet"}`);
          guard(s.id);
          const r = fillBoxes(doc, s, o);
          touch(s.id);
          out.fresh.push(...r.fresh);
          out.notes.push(...r.notes);
          break;
        }
        case "approve": {
          const r = approveLayout(doc, o);
          r.ids.forEach(touch);
          out.notes.push(r.note);
          break;
        }
        case "component": {
          if (!o.name) throw new Error("component needs name");
          const root = single(doc, o.markup, `component ${o.name}`);
          const old = doc.components!.find((c) => c.name === o.name);
          const c: Component = { id: old?.id ?? newId(), name: o.name, root: { ...root, name: root.name === "Frame" ? o.name : root.name }, props: o.properties ?? old?.props };
          for (const p of c.props ?? []) {
            if (p.type === "variant" && !Object.keys(p.variants ?? {}).length) throw new Error(`property ${p.name}: variant needs variants`);
            if (p.default === undefined) throw new Error(`property ${p.name} needs default`);
            if (p.type === "variant") p.variants = variantPatches(c, p.name, p.variants ?? {});
          }
          if (old) doc.components![doc.components!.indexOf(old)] = c;
          else doc.components!.push(c);
          if (old) out.notes.push(`Component ${o.name} replaced: every instance follows.`);
          break;
        }
        case "add": {
          const parent = o.parent ? find(doc, o.parent)?.node ?? doc.screens.find((s) => s.name === o.parent) : doc.screens.find((s) => s.name === o.name);
          // Not found: the frames there are, so the next try hits (agents guess names).
          if (!parent) {
            const frames: string[] = [];
            walk(doc.screens, (n) => {
              if (n.type === "frame" && frames.length < 16) frames.push(`${n.name} (${n.id})`);
            });
            throw new Error(`parent "${o.parent ?? o.name}" does not exist; parent takes a frame's id or a screen's name. Frames: ${frames.join(", ")}`);
          }
          if (parent.type !== "frame") throw new Error(`parent "${parent.name}" is not a frame`);
          guard(parent.id);
          settled(parent.id);
          const nodes = parseMarkup(doc, o.markup ?? "");
          parent.children ??= [];
          parent.children.splice(o.index ?? parent.children.length, 0, ...nodes);
          out.fresh.push(...ids(nodes));
          const s = screenOfNode(parent.id);
          if (s) touch(s.id);
          break;
        }
        case "pencil": {
          // A hand-drawn line (an arrow to a button, an underline, a doodle): the same as the pencil tool.
          const parent = o.parent ? find(doc, o.parent)?.node ?? doc.screens.find((s) => s.name === o.parent) : doc.screens.find((x) => x.name === o.name);
          if (!parent || parent.type !== "frame") throw new Error(`pencil needs parent: a frame or screen id (or name: a screen's name), got "${o.parent ?? o.name}"`);
          guard(parent.id);
          settled(parent.id);
          const pts = (o.points ?? []).filter((p) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite)).map(([x, y]) => ({ x, y }));
          if (pts.length < 2) throw new Error('pencil needs points: [[x, y], …], at least 2, in the parent\'s own coordinates');
          const n = vectorFrom(smoothStroke(pts, o.smooth ?? PENCIL_SMOOTHING), false, { x: 0, y: 0 }, o.stroke ?? "#1d1f27");
          n.name = o.id ?? "Pencil";
          n.strokeW = o.width ?? 3;
          n.pencil = { samples: keepSamples(pts, { x: n.x, y: n.y }), smooth: o.smooth ?? PENCIL_SMOOTHING };
          n.absolute = parent.layout ? true : undefined;
          parent.children = [...(parent.children ?? []), n];
          out.fresh.push(n.id);
          const sc = screenOfNode(parent.id);
          if (sc) touch(sc.id);
          break;
        }
        case "replace": {
          const f = o.id ? find(doc, o.id) : null;
          if (!f) throw new Error(`"${o.id}" does not exist`);
          guard(o.id);
          settled(f.node.id);
          if (f.node.box) {
            // A box keeps its place, size and mark: only what is in it is new.
            out.fresh.push(...fillBox(doc, f.node, o.markup ?? ""));
            touch(screenOfNode(f.node.id)!.id);
            break;
          }
          // A whole screen replaced here lost the owner's design (2026-11-06): screens change by name, versions are copies.
          if (doc.screens.includes(f.node)) throw new Error(`"${f.node.name}" is a whole screen: replace its layers, or use op screen with its name to redo it, or {op:"copy",name:"${f.node.name}",as:"<new name>",page:"<page>"} for another version beside it`);
          const n = single(doc, o.markup, "replace");
          const lost = droppedNames(f.node, n);
          if (lost.length) out.notes.push(lostNote(f.node.name, lost));
          const { x, y } = f.node;
          f.list.splice(f.list.indexOf(f.node), 1, { ...n, id: f.node.id, x: n.x || x, y: n.y || y });
          out.fresh.push(...ids([n]).slice(1));
          const s = screenOfNode(f.node.id);
          if (s) touch(s.id);
          break;
        }
        case "set": {
          const n = needNode(o);
          guard(n.id);
          const attrs = Object.fromEntries(Object.entries(o.props ?? {}).map(([k, v]) => [k, String(v)]));
          if (n.type === "instance") applyInstanceAttrs(doc, n, attrs);
          else for (const [k, v] of Object.entries(attrs)) if (!setAttr(n, k, v)) throw new Error(`unknown "${k}"`);
          settleMotion(n);
          out.changed.push(n.id);
          const s = screenOfNode(n.id);
          if (s) touch(s.id);
          break;
        }
        case "remove": {
          const f = o.id ? find(doc, o.id) : null;
          if (!f) throw new Error(`"${o.id}" does not exist`);
          guard(o.id);
          const s = screenOfNode(f.node.id);
          out.notes.push(`Removed "${f.node.name}"${f.node.children?.length ? ` and the ${countLayers(f.node) - 1} layers in it` : ""}.`);
          f.list.splice(f.list.indexOf(f.node), 1);
          if (s && s.id !== f.node.id) touch(s.id);
          break;
        }
        case "copy": {
          const from = o.id ? doc.screens.find((x) => x.id === o.id) : doc.screens.find((x) => x.name === o.name);
          if (!from) throw new Error(`screen "${o.id ?? o.name}" does not exist`);
          guard(from.id);
          const name = o.as?.trim() || `${from.name} · ${String.fromCharCode(65 + doc.screens.filter((x) => x.name.startsWith(`${from.name} · `)).length + 1)}`;
          if (doc.screens.some((x) => x.name === name)) throw new Error(`a screen "${name}" exists already`);
          const copy: DrawNode = JSON.parse(JSON.stringify(from));
          walk([copy], (n) => (n.id = newId()));
          const page = o.page?.trim() || pageOf(doc, from);
          if (!(doc.pages ??= ["Page 1"]).includes(page)) doc.pages.push(page);
          if (page !== pageOf(doc, from)) {
            const at = nextPlace(doc, page);
            Object.assign(copy, { name, page, x: o.x ?? at.x, y: o.y ?? at.y });
          } else {
            const right = Math.max(...doc.screens.filter((x) => pageOf(doc, x) === page).map((x) => (Math.abs(x.y - from.y) < from.h ? x.x + x.w : -Infinity)));
            Object.assign(copy, { name, x: o.x ?? right + 80, y: o.y ?? from.y });
          }
          doc.screens.push(copy);
          touch(copy.id);
          out.fresh.push(...ids(copy.children ?? []));
          break;
        }
        case "intent": {
          const target = o.screen ?? o.name ?? o.intent?.["screen" as keyof ScreenIntent];
          const s = doc.screens.find((x) => x.name === target || x.id === target || x.id === o.id);
          if (!s) throw new Error(`intent needs screen: the name of a screen. There are: ${doc.screens.map((x) => x.name).slice(0, 12).join(", ") || "none yet"}`);
          guard(s.id);
          s.intent = intentOf({ ...o.intent, ...(o.type ? { type: o.type } : {}), ...(o.user ? { user: o.user } : {}), ...(o.goal ? { goal: o.goal } : {}), ...(o.primary ? { primary: o.primary } : {}), ...(o.priority ? { priority: o.priority } : {}) }, s.intent);
          touch(s.id);
          break;
        }
        case "states": {
          // The states a screen needs, as copies to finish: "Keranjang · empty".
          const target = o.screen ?? o.name;
          const from = doc.screens.find((x) => x.name === target || x.id === o.id);
          if (!from) throw new Error(`states needs screen: the name of a screen`);
          guard(from.id);
          const make = (o.make?.length ? o.make : PATTERNS[from.intent?.type ?? ""]?.states ?? []).map((m) => String(m).trim()).filter(Boolean);
          if (!make.length) throw new Error(`states needs make: ["empty", "error", …]`);
          let x = Math.max(...doc.screens.filter((v) => pageOf(doc, v) === pageOf(doc, from)).map((v) => (Math.abs(v.y - from.y) < from.h ? v.x + v.w : -Infinity))) + 80;
          for (const state of make.slice(0, 6)) {
            const name = `${from.name} · ${state}`;
            if (doc.screens.some((v) => v.name === name)) continue;
            const copy: DrawNode = JSON.parse(JSON.stringify(from));
            walk([copy], (n) => (n.id = newId()));
            Object.assign(copy, { name, x, y: from.y, intent: { ...(from.intent ?? { type: guessType(from.name) }), state, guessed: false } });
            x += from.w + 80;
            doc.screens.push(copy);
            touch(copy.id);
            out.fresh.push(...ids(copy.children ?? []));
          }
          out.notes.push(`Made copies for the states: ${make.join(", ")}. Change each copy so it shows that state (an <EmptyState> for empty, the message and a way out for error), keep the rest.`);
          break;
        }
        case "motion": {
          // <Motion name="…">…</Motion>, one or more: into the design's list (same name: replaced).
          const tags = parseTags(o.markup ?? "");
          if (!tags.length) throw new Error('motion needs markup: <Motion name="Card in" ms="600"><Track prop="y">0%:24 100%:0~spring</Track><Track prop="opacity">0%:0 100%:1</Track></Motion>');
          for (const t of tags) if (!takeMotion(doc, t)) throw new Error(`op motion holds <Motion> tags, not <${t.name}>`);
          break;
        }
        case "tokens": {
          if (o.direction) {
            const d = direction(o.direction);
            if (!d) throw new Error(`no direction "${o.direction}" (see kanvas_gaya)`);
            const keepDark = hasDark(doc);
            for (const [name, [light, dark]] of Object.entries(d.tokens)) doc.tokens![name] = keepDark ? { light, dark } : { light };
            for (const [name, v] of Object.entries(d.numbers)) (doc.numbers ??= {})[name] = { light: v };
            Object.assign((doc.styles ??= {}), d.styles);
          }
          if (typeof o.from === "string" && o.from.trim()) {
            const palette = thumbFor(doc.refThumbs, o.from)?.palette;
            if (!palette) throw new Error(`tokens from "${o.from}": no reference of that name with a measured palette (${(doc.refThumbs ?? []).filter((t) => t.palette).map((t) => t.name).join(", ") || "call kanvas_referensi first"})`);
            const taken = tokensFromPalette(palette);
            const keepDark = hasDark(doc);
            for (const [name, [light, dark]] of Object.entries(taken)) doc.tokens![name] = keepDark ? { light, dark } : { light };
            out.notes.push(`Tokens from "${o.from}": ${Object.entries(taken).map(([k, v]) => `$${k} ${v[0]}`).join(", ")}. The first value is the reference's own look.`);
          }
          if (o.scale) {
            const sc = parseScale(o.scale);
            if (!sc) throw new Error(`scale="${o.scale}": use "golden 16" (base size 10..24)`);
            const t = scaleTokens(sc);
            // The scale sets size, weight and leading; a family from the direction stays.
            for (const [name, st] of Object.entries(t.styles)) (doc.styles ??= {})[name] = { ...(doc.styles?.[name] ?? {}), ...st };
            for (const [name, v] of Object.entries(t.numbers)) (doc.numbers ??= {})[name] = { light: v, dark: v };
            doc.scale = sc;
            out.notes.push(`Golden scale: text styles ${Object.entries(t.styles).map(([k, v]) => `${k} ${v.fontSize}`).join(", ")}; spacing $space1..$space7 = ${Object.values(t.numbers).join(", ")}.`);
          }
          const pairs = <T>(v: T | [T, T] | Record<string, T>): Record<string, T> => (Array.isArray(v) ? { light: v[0], dark: v[1] } : typeof v === "object" && v !== null ? (v as Record<string, T>) : { light: v as T, dark: v as T });
          for (const [name, v] of Object.entries(o.tokens ?? {})) doc.tokens![name] = pairs<string>(v);
          for (const [name, v] of Object.entries(o.numbers ?? {})) (doc.numbers ??= {})[name] = pairs<number>(v);
          Object.assign((doc.styles ??= {}), o.styles);
          for (const m of o.modes ?? []) if (!["light", "dark", ...(doc.modes ??= [])].includes(m)) doc.modes!.push(m);
          break;
        }
        case "section": {
          if (!o.name) throw new Error("section needs name");
          doc.sections = (doc.sections ?? []).filter((x) => x.name !== o.name);
          if (o.screens?.length) {
            const list = o.screens.map((n) => {
              const s = doc.screens.find((x) => x.name === n);
              if (!s) throw new Error(`screen "${n}" does not exist`);
              return s;
            });
            doc.sections.push(sectionAround(doc, o.name, list));
          }
          break;
        }
        case "comment": {
          const s = o.id ? doc.screens.find((x) => x.id === o.id) : doc.screens.find((x) => x.name === o.name);
          if (!s) throw new Error(`screen "${o.id ?? o.name}" does not exist`);
          if (!o.text?.trim()) throw new Error("comment needs text");
          (doc.comments ??= []).push({ id: newId(), screen: s.id, x: o.x ?? 12, y: o.y ?? 12, text: o.text.trim(), author: o.author ?? "Agent", at: Date.now() });
          break;
        }
        case "resolve": {
          const c = doc.comments?.find((x) => x.id === o.id);
          if (!c) throw new Error(`comment "${o.id}" does not exist`);
          c.done = true;
          break;
        }
        case "concept": {
          out.notes.push(...applyConcept(doc, o));
          break;
        }
        case "brief": {
          doc.brief = parseBrief(o, referenceNodes(doc).length || (doc.needsBrief ? 1 : 0));
          delete doc.needsBrief;
          break;
        }
        case "make_component": {
          if (!o.id || !o.name) throw new Error("make_component needs id and name");
          guard(o.id);
          const inst = makeComponent(doc, o.id, o.name);
          if (!inst) throw new Error(`"${o.id}" cannot become a component`);
          out.changed.push(inst.id);
          break;
        }
        case "detach": {
          guard(o.id);
          if (!o.id || !detach(doc, o.id)) throw new Error(`"${o.id}" is not an instance`);
          break;
        }
        default:
          throw new Error(`unknown op "${(o as Op).op}"`);
      }
    } catch (e) {
      throw new Error(`ops[${i}] (${o.op}): ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, "")}. Nothing was changed.`);
    }
  });
  // Pattern fills made from a group: drawn again from it, so a changed source shows everywhere.
  out.notes.push(...refreshMotions(doc));
  const missing = refreshPatternSources(doc);
  if (missing.length) out.notes.push(`Pattern source not found (or empty): ${missing.join(", ")}. Name a group, frame or component of this design that holds shapes.`);
  return out;
}

/** A variant's changes as markup values ({Foto: {art: "landscape 2"}}) turned into layer fields,
 *  read like attributes in markup: a raw "landscape 2" where a parsed stand-in belongs broke every
 *  screen with that instance (2026-11-09 bench, "undefined is not iterable"). */
function variantPatches(c: Component, prop: string, variants: Record<string, Record<string, Record<string, unknown>>>): Record<string, Record<string, Partial<DrawNode>>> {
  const layers = new Map<string, DrawNode>();
  const visit = (n: DrawNode) => {
    if (!layers.has(n.name)) layers.set(n.name, n);
    for (const k of n.children ?? []) visit(k);
  };
  visit(c.root);
  const out: Record<string, Record<string, Partial<DrawNode>>> = {};
  for (const [value, changes] of Object.entries(variants)) {
    out[value] = {};
    for (const [layer, q] of Object.entries(changes ?? {})) {
      const base = layers.get(layer);
      if (!base) throw new Error(`property ${prop}, variant ${value}: no layer "${layer}" in ${c.name}. Its layers: ${[...layers.keys()].slice(0, 20).join(", ")}`);
      const patch: Partial<DrawNode> = {};
      for (const [k, v] of Object.entries(q ?? {})) {
        if (k === "text" || k === "hidden" || typeof v !== "string") {
          (patch as Record<string, unknown>)[k] = v;
          continue;
        }
        // Read as the attribute it is in markup; keep only what that changed.
        const scratch: DrawNode = JSON.parse(JSON.stringify({ ...base, children: undefined }));
        const before = JSON.stringify(scratch);
        if (!setAttr(scratch, k, v)) throw new Error(`property ${prop}, variant ${value}, layer ${layer}: "${k}" is not an attribute`);
        if (JSON.stringify(scratch) === before) continue;
        for (const [f, fv] of Object.entries(scratch)) if (JSON.stringify(fv) !== JSON.stringify((base as unknown as Record<string, unknown>)[f])) (patch as Record<string, unknown>)[f] = fv;
      }
      out[value][layer] = patch;
    }
  }
  return out;
}

/** A screen's intent from what the agent wrote, over what it had. */
function intentOf(v: Partial<ScreenIntent> | undefined, had?: ScreenIntent): ScreenIntent {
  const type = String(v?.type ?? had?.type ?? "home").toLowerCase();
  if (!PATTERNS[type]) throw new Error(`intent type "${type}": ${Object.keys(PATTERNS).join(", ")}`);
  const priority = v?.priority ?? had?.priority;
  if (priority && (!Array.isArray(priority) || priority.some((p) => typeof p !== "string"))) throw new Error('intent priority: a list of what must be seen first, ["Total bayar", "Daftar item"]');
  return { type, ...(v?.user ?? had?.user ? { user: v?.user ?? had?.user } : {}), ...(v?.goal ?? had?.goal ? { goal: v?.goal ?? had?.goal } : {}), ...(v?.primary ?? had?.primary ? { primary: v?.primary ?? had?.primary } : {}), ...(priority ? { priority: priority.slice(0, 8) } : {}), ...(had?.state ? { state: had.state } : {}) };
}

const DEFAULT_NAMES = /^(Frame|Group|Row|Col|Grid|Rect|Rectangle|Ellipse|Line|Vector|Star|Polygon|Arrow|Image|Text|Repeat|Ring|Slice|Spoke|Circle|Tile|Dot \d+|Icon.*)$/;

/** Named parts (frames, components, pictures) that were in `old` and are not in `now`. */
function droppedNames(old: DrawNode, now: DrawNode): string[] {
  const names = (n: DrawNode) => {
    const out = new Set<string>();
    walk([n], (k) => {
      if (k !== n && k.type !== "text" && !DEFAULT_NAMES.test(k.name)) out.add(k.name);
    });
    return out;
  };
  const after = names(now);
  return [...names(old)].filter((x) => !after.has(x));
}

function lostNote(where: string, lost: string[]): string {
  return `"${where}" no longer has: ${lost.slice(0, 8).join(", ")}${lost.length > 8 ? ` and ${lost.length - 8} more` : ""}. If the request did not ask to remove them, put them back: a screen scrolls and grows to fit what is added, so making room is never a reason to remove or shorten other parts.`;
}

function countLayers(n: DrawNode): number {
  let k = 0;
  walk([n], () => void k++);
  return k;
}
