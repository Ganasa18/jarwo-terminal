// How kinds of screens are laid out (docs/buddy/PERANCANGAN-UX.md §3.3): where the main action
// goes, what must be seen first, which states the screen needs. kanvas_gaya with pola gives one
// to the agent; the usability checks (draw-ux.ts) judge a screen against its kind. And recipes:
// which of the canvas's features suit a kind of product, so a small model uses more than the
// first few it reads about. A kind has several layouts (draw-archetypes.ts): the skeleton here
// is only the usual one.
import { archetype, archetypeText } from "./draw-archetypes";
import type { DrawDoc, DrawNode, ScreenIntent } from "./draw-model";
import { walk } from "./draw-model";

/** Where the main action belongs: at the thumb (bottom of a phone), above the fold, after the last field. */
export type Place = "bottom" | "fold" | "after-form" | "any" | "none";

export interface Pattern {
  label: string;
  primary: Place;
  /** What must be seen first, in order (generic words the intent names more exactly). */
  first: string[];
  /** States the screen needs as screens or variants of its own ("Name · empty"). */
  states: string[];
  /** Missing states are a FIX for these kinds (money, data entry), an IDEA for the rest. */
  strict?: boolean;
  notes: string[];
  /** A skeleton to fill: structure only. */
  skeleton: string;
}

export const PATTERNS: Record<string, Pattern> = {
  home: {
    label: "Home",
    primary: "fold",
    first: ["what can be done now", "the next thing due"],
    states: ["empty"],
    notes: ["One clear action or search near the top; the rest are shortcuts.", "A new user sees an empty state that invites the first step, not blank cards.", "Bottom tab bar on a phone, 3–5 items, the current one marked."],
    skeleton: `<Col w="390" h="844" pad="0 20 24 20" gap="24"><StatusBar/><Col gap="4"><Text>greeting</Text><Text size="28" weight="700">what this space is</Text></Col><!-- the one thing to do now --><!-- shortcuts --><!-- recent --></Col>`,
  },
  list: {
    label: "List / catalogue",
    primary: "any",
    first: ["item name", "price or key number", "what tells items apart"],
    states: ["empty", "no results", "loading"],
    notes: ["Rows or cards of one shape; the key number in the same place on each.", "Search and filters above the list; more than 7 choices get grouped or searchable."],
    skeleton: `<Col gap="16"><!-- search --><!-- filter chips --><Grid cols="2" gap="12"><!-- cards --></Grid></Col>`,
  },
  detail: {
    label: "Product detail",
    primary: "bottom",
    first: ["name", "price", "options"],
    states: ["out of stock"],
    notes: ["A big picture first, then name and price together.", "The add/buy action sticks to the bottom, at the thumb, with the total beside it."],
    skeleton: `<Frame w="390" h="844"><Image w="390" h="360"/><Col absolute="true" y="320" w="390" pad="24" gap="16"><!-- name, price --><!-- options --></Col><StickyAction label="Add to cart"/></Frame>`,
  },
  checkout: {
    label: "Cart / checkout",
    primary: "bottom",
    first: ["total", "items", "payment method"],
    states: ["empty", "error", "processing", "success"],
    strict: true,
    notes: ["The total is the key number: big and next to the pay button.", "The pay button sticks to the bottom; costs (delivery, discount) are itemised above.", "One reassurance near paying: secure payment, refund, or who you pay."],
    skeleton: `<Col w="390" h="844" pad="0 20 120 20" gap="24"><!-- items --><!-- promo code --><!-- payment method --><!-- cost rows --></Col><StickyAction label="Pay now" note="Total" total="Rp 0"/>`,
  },
  form: {
    label: "Form / sign up",
    primary: "after-form",
    first: ["what the form is for", "the fields"],
    states: ["error", "success"],
    strict: true,
    notes: ["One column; a label above every field (a placeholder is not a label).", "The submit button after the last field, named by what it does (Create account, not Submit).", "Errors under the field they are about."],
    skeleton: `<Col pad="24" gap="16"><Text size="24" weight="700">what this is for</Text><Field label="Name"/><Field label="Email"/><Button kind="primary" label="Create account" w="fill"/></Col>`,
  },
  onboarding: {
    label: "Onboarding",
    primary: "bottom",
    first: ["one message"],
    states: [],
    notes: ["One idea per screen with a picture; a way to skip.", "Progress dots; the button at the bottom says what comes next."],
    skeleton: `<Col w="390" h="844" pad="24" justify="space-between"><!-- picture --><Col gap="8"><Text size="28" weight="700">one message</Text></Col><Button kind="primary" label="Next" w="fill"/></Col>`,
  },
  dashboard: {
    label: "Dashboard",
    primary: "none",
    first: ["3 to 5 key numbers", "the trend", "the latest items"],
    states: ["no data", "loading"],
    notes: ["Key numbers in a row at the top, the most important first and biggest.", "Then one chart, then a table of the latest; filters by the title.", "Status in tables by colour and a word, never colour alone."],
    skeleton: `<Row w="1440" h="1024"><!-- side nav --><Col pad="40" gap="24"><!-- title + filters --><Row gap="16"><!-- key numbers --></Row><!-- chart --><!-- table --></Col></Row>`,
  },
  landing: {
    label: "Landing page",
    primary: "fold",
    first: ["the promise (headline)", "the main action", "proof"],
    states: [],
    notes: ["Headline, one line under it and the main action in the first viewport; the action again at the end.", "Proof (numbers, logos, quotes) right after the promise; prices before the last call to action.", "Navigation: logo top left to home, 7 links at most."],
    skeleton: `<Col w="1440"><!-- nav --><!-- hero: headline, sub, primary action, picture --><!-- proof --><!-- features --><!-- pricing --><!-- final call --><!-- footer --></Col>`,
  },
  status: {
    label: "Status / tracking",
    primary: "any",
    first: ["where it is now", "when it arrives"],
    states: ["delayed", "done"],
    notes: ["The current step stands out from done and coming steps; a word with each colour.", "Time and the person to contact close to the top."],
    skeleton: `<Col pad="20" gap="24"><!-- now + time --><!-- steps --><!-- contact --></Col>`,
  },
  settings: {
    label: "Settings / profile",
    primary: "none",
    first: ["who", "groups of settings"],
    states: ["saved"],
    notes: ["Labelled groups of rows; each row says what it changes; a chevron when it opens more.", "Destructive actions (log out, delete) last and apart."],
    skeleton: `<Col pad="20" gap="24"><!-- profile --><!-- group: title + rows --><!-- danger zone --></Col>`,
  },
  empty: {
    label: "Empty state",
    primary: "fold",
    first: ["why it is empty", "the one way to fill it"],
    states: [],
    notes: ["A picture, one line why, one action to fill it. Never a blank list."],
    skeleton: `<EmptyState object="notebook" title="Nothing here yet" body="Why, in one line" action="Add the first one"/>`,
  },
};

const GUESS: [RegExp, string][] = [
  [/home|beranda|utama|dashboard admin|ringkasan/i, "home"],
  [/dashboard|admin|analytics|laporan|report/i, "dashboard"],
  [/landing|website|situs|web home/i, "landing"],
  [/cart|keranjang|checkout|bayar|payment|pembayaran/i, "checkout"],
  [/detail|produk|product|item/i, "detail"],
  [/login|masuk|daftar|sign ?up|register|form|isi|tulis|editor|new /i, "form"],
  [/onboard|welcome|selamat datang|intro/i, "onboarding"],
  [/lacak|track|status|progress|pesanan saya/i, "status"],
  [/setting|pengaturan|profil|profile|akun|account|me$/i, "settings"],
  [/kosong|empty/i, "empty"],
  [/menu|katalog|catalog|list|daftar|riwayat|history|memories|kenangan|journal|jurnal|search|cari/i, "list"],
];

/** A kind of screen from its name (Dashboard first: "Dashboard admin" is not a home). */
export function guessType(name: string): string {
  if (/dashboard|admin/i.test(name)) return "dashboard";
  return GUESS.find(([re]) => re.test(name))?.[1] ?? "home";
}

/** States written as screens "Name · state" (or "Name - state", "Name (state)"). */
export const STATE_WORDS: Record<string, RegExp> = {
  empty: /empty|kosong|belum ada/i,
  "no results": /no result|tidak ditemukan|tanpa hasil/i,
  loading: /loading|memuat|skeleton/i,
  error: /error|gagal|failed|galat/i,
  processing: /processing|memproses|diproses/i,
  success: /success|berhasil|sukses|terkirim|done/i,
  "out of stock": /out of stock|habis/i,
  delayed: /delay|terlambat/i,
  done: /done|selesai|tiba/i,
  saved: /saved|tersimpan/i,
  "no data": /no data|tanpa data|belum ada data/i,
};

export function patternOf(intent: ScreenIntent | undefined): Pattern | undefined {
  return intent ? PATTERNS[intent.type] : undefined;
}

/** One pattern for the agent; with `layout` (an archetype of that kind) its skeleton is that layout's. */
export function patternText(name?: string, layout?: string): string {
  const kind = name?.toLowerCase() ?? "";
  const p = name ? PATTERNS[kind] : undefined;
  if (!p) return `Screen patterns (kanvas_gaya with pola for one; name it in op intent type): ${Object.entries(PATTERNS).map(([k, v]) => `${k} (${v.label})`).join(", ")}.`;
  const place = { bottom: "stuck to the bottom, at the thumb (phone)", fold: "in the first viewport", "after-form": "after the last field", any: "where the task is", none: "none: this screen informs" }[p.primary];
  return [`# Pattern: ${p.label}`, `Main action: ${place}.`, `Seen first, in this order: ${p.first.join(" → ")}.`, p.states.length ? `States it needs (as screens "Name · state", op states makes them): ${p.states.join(", ")}.` : "", ...(archetype(kind, layout) ? [archetypeText(kind, layout)] : [...p.notes.map((n) => `- ${n}`), `Skeleton:\n${p.skeleton}`, archetypeText(kind)])].filter(Boolean).join("\n");
}

// ---- recipes: features that suit a kind of product ----

interface Feature { name: string; used: (n: DrawNode) => boolean; how: string }

const has = (re: RegExp) => (n: DrawNode) => re.test(JSON.stringify({ ...n, children: undefined }));
const F = {
  photo: { name: "a real photo", used: (n: DrawNode) => !!n.src && /^photo:|\.(jpe?g|png|webp)$/i.test(n.src), how: 'src="photo:<english words>" on an Image, full-bleed in the hero' },
  object: { name: "3D objects", used: (n: DrawNode) => !!n.src && /^object:/i.test(n.src), how: '<CategoryTile object="…" label="…"/> for categories, src="object:…" for promos and empty states' },
  carousel: { name: "a carousel", used: (n: DrawNode) => !!n.motion, how: '<Motion name="Promo" carousel="3 hold 2500 move 500"/> with motion="Promo" on the Row of slides and on <Dots>' },
  chart: { name: "a chart", used: has(/"Chart"|chart/i), how: '<Chart type="bar|line|donut" data="…"/>' },
  light: { name: "ambient light", used: (n: DrawNode) => !!n.light, how: 'light="#ffe4b0 60% at 30 0 size 80 vignette 40" on the hero frame' },
  ring: { name: "a ring of items", used: (n: DrawNode) => n.name === "Ring", how: '<Ring radius="220" ring="$gold 1" spokes="$gold 1 from 110"> for elements, a skill wheel' },
  particles: { name: "moving particles", used: (n: DrawNode) => n.name === "Repeat" && JSON.stringify(n).includes("motion"), how: '<Repeat mode="grid" …> of small glowing dots with a looping motion' },
  gradientText: { name: "a gradient or glowing title", used: (n: DrawNode) => n.type === "text" && (!!n.gradient || !!n.fills?.length), how: 'gradient="linear 180 #fff3d0 #e8c07a" on the display title, shadow for glow' },
  ends: { name: "cut corners", used: (n: DrawNode) => !!n.ends, how: 'ends="point 18" on buttons and banners' },
  paper: { name: "paper and texture", used: (n: DrawNode) => !!n.effects?.some((e) => e.type === "texture" || e.type === "noise") || !!n.fills?.some((f) => f.kind === "pattern"), how: 'fills="pattern paper #e9dcc6 70% multiply" or texture="torn 22 18" on a card' },
  stamp: { name: "stamps, tape and rotation", used: (n: DrawNode) => !!n.effects?.some((e) => e.type === "texture" && JSON.stringify(e).includes("stamp")) || (!!n.rotation && Math.abs(n.rotation) <= 12), how: 'texture="stamp 16 4" on a photo frame, a tilted Rect as washi tape (rotation="-6", fill with 70% alpha)' },
  brush: { name: "hand-drawn strokes", used: (n: DrawNode) => !!n.brush || !!n.pencil, how: 'brush="honky-tonk 3" on a Vector underline, op pencil for a doodle' },
  glass: { name: "glass", used: (n: DrawNode) => !!n.effects?.some((e) => e.type === "glass" || e.type === "bgblur"), how: 'glass="14" on a card over a picture' },
} satisfies Record<string, Feature>;

const RECIPES: Record<string, Feature[]> = {
  food: [F.photo, F.object, F.carousel, F.light],
  shopping: [F.photo, F.object, F.carousel],
  travel: [F.photo, F.carousel, F.glass],
  finance: [F.chart, F.glass],
  dashboard: [F.chart],
  health: [F.chart, F.object],
  game: [F.ring, F.light, F.particles, F.gradientText, F.ends],
  media: [F.photo, F.carousel, F.glass],
  social: [F.photo, F.stamp],
  diary: [F.paper, F.stamp, F.brush, F.photo, F.object],
  education: [F.object, F.chart],
};

/** The product's kind as a recipe key (a game is "other" in kanvas_referensi). */
function recipeKey(doc: DrawDoc): string | undefined {
  const words = `${doc.product ?? ""} ${doc.brief ? JSON.stringify(doc.brief) : ""}`.toLowerCase();
  if (/game|rpg|gim/.test(words)) return "game";
  if (/diary|jurnal|journal|scrapbook|catatan harian|memories|kenangan/.test(words)) return "diary";
  return doc.product && RECIPES[doc.product] ? doc.product : undefined;
}

export function recipeText(product?: string): string {
  const p = product?.toLowerCase();
  const list = p ? RECIPES[p] : undefined;
  if (!list) return `Recipes (kanvas_gaya with produk): ${Object.keys(RECIPES).join(", ")}.`;
  return [`# Features that suit ${p}`, ...list.map((f) => `- ${f.name}: ${f.how}`)].join("\n");
}

/** Features that suit the product and are not on this screen yet: an idea, never a fix. */
export function unusedFeatures(doc: DrawDoc, s: DrawNode): string[] {
  const key = recipeKey(doc);
  if (!key) return [];
  const list = RECIPES[key];
  const used = new Set<string>();
  walk([s], (n) => {
    for (const f of list) if (!used.has(f.name) && f.used(n)) used.add(f.name);
  });
  return list.filter((f) => !used.has(f.name)).map((f) => `${f.name} (${f.how})`);
}
