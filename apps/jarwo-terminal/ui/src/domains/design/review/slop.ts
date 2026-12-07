// The generic "AI look" a reviewer spots at once (docs/buddy/ANTI_AI_SLOP_DESIGN.md §2): purple-
// blue gradients by default, glass and glow on everything, the same big radius everywhere, every
// part in a card (cards in cards), emoji for icons, stock marketing words. And two honesty checks:
// status told by colour alone, and a palette that drifted from the reference the brief took it
// from. Counted on the layers; each line says what to do instead.
import { walk, type DrawDoc, type DrawNode } from "../model/document";
import { paletteOf, paletteText } from "../references/ref-palette";
import { thumbFor } from "../references/refs";

interface SlopLine { ok: boolean; text: string; idea?: boolean }

type Rgb = [number, number, number];

function hexRgb(c: string | undefined): Rgb | null {
  const m = /^#([0-9a-f]{6})/i.exec(c ?? "");
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function hsl([r, g, b]: Rgb): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const mx = Math.max(x, y, z), mn = Math.min(x, y, z), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === x ? ((y - z) / d) % 6 : mx === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/** A colour as written, a token taken at its light value. */
function colourOf(doc: DrawDoc, c: string | undefined): Rgb | null {
  if (!c) return null;
  if (c.startsWith("$")) {
    const t = doc.tokens?.[c.slice(1)];
    return hexRgb(t?.light ?? Object.values(t ?? {})[0]);
  }
  return hexRgb(c);
}

const EMOJI = /\p{Extended_Pictographic}/u;
const CLICHE = /\b(revolutioni[sz]e|seamless(ly)?|unlock (your|the)|empower(s|ing)?|next[- ]gen(eration)?|cutting[- ]edge|game[- ]changer|supercharge|effortless(ly)?|world[- ]class|elevate your|take .* to the next level|solusi (terbaik|terdepan)|revolusioner|tingkatkan produktivitas(mu)?|tanpa batas|generasi berikutnya)\b/i;
const SUCCESS = /^(selesai|berhasil|sukses|success|done|completed|aktif|active|online|up|healthy|sehat|normal|lunas|paid)$/i;
const FAIL = /^(gagal|failed|error|down|offline|dibatalkan|cancel(l)?ed|kritis|critical|ditolak|rejected)$/i;

export async function slopLines(doc: DrawDoc, s: DrawNode): Promise<SlopLine[]> {
  const out: SlopLine[] = [];
  let purpleBlue = 0, glass = 0, glow = 0, rounded = 0, bigRound = 0, depth = 0, floating = 0;
  const emoji: string[] = [], cliche: string[] = [], dots: string[] = [];
  const statusColours = { ok: new Set<string>(), bad: new Set<string>() };
  const cardDepth = (n: DrawNode, d: number): void => {
    const card = n !== s && n.type === "frame" && (!!n.fill || !!n.gradient) && (n.radius ?? 0) >= 8 && (n.children ?? []).some((c) => c.type === "text" || (c.children?.length ?? 0) > 0);
    const here = d + (card ? 1 : 0);
    depth = Math.max(depth, here);
    for (const c of n.children ?? []) cardDepth(c, here);
  };
  cardDepth(s, 0);
  walk([s], (n, parent) => {
    if (n.hidden) return;
    const stops = [...(n.gradient?.stops ?? []), ...(n.fills ?? []).flatMap((f) => f.gradient?.stops ?? [])].map((t) => colourOf(doc, t.color)).filter((c): c is Rgb => !!c).map(hsl).filter(([, sat, l]) => sat > 0.35 && l > 0.2 && l < 0.85);
    if (stops.some(([h]) => h >= 255 && h <= 300) && stops.some(([h]) => h >= 195 && h < 255)) purpleBlue++;
    if (n.effects?.some((e) => e.type === "glass" || e.type === "bgblur")) glass++;
    if (n.effects?.some((e) => e.type === "shadow" && e.blur >= 24 && (() => {
      const c = colourOf(doc, e.color);
      return !!c && hsl(c)[1] > 0.4;
    })())) glow++;
    if ((n.type === "frame" || n.type === "rect") && (n.radius ?? 0) > 0 && n !== s) {
      const pill = (n.radius ?? 0) >= Math.min(n.w, n.h) / 2 - 1;
      if (!pill) {
        rounded++;
        if ((n.radius ?? 0) >= 24) bigRound++;
      }
    }
    if (n.absolute && n.type !== "text" && !(n.children ?? []).some((c) => c.type === "text") && (n.animate?.kind === "float" || n.animate?.kind === "wiggle" || n.motion?.plays === "loop")) floating++;
    if (n.type === "text" && n.text) {
      if (EMOJI.test(n.text) && emoji.length < 3) emoji.push(n.text.slice(0, 24));
      const m = CLICHE.exec(n.text);
      if (m && cliche.length < 3) cliche.push(m[0]);
      // Status words: one colour for each meaning, across the screen.
      const word = n.text.trim();
      const tone = colourOf(doc, parent?.fill) ?? colourOf(doc, n.color);
      if (tone && SUCCESS.test(word)) statusColours.ok.add(tone.join(","));
      if (tone && FAIL.test(word)) statusColours.bad.add(tone.join(","));
    }
    // A coloured dot with no word beside it: status by colour alone.
    if (n.type === "ellipse" && n.w <= 14 && n.h <= 14 && parent && !/dot|indicator|dots|avatar/i.test(`${n.name} ${parent.name}`)) {
      const c = colourOf(doc, n.fill);
      const words = (parent.children ?? []).some((k) => k.type === "text" && (k.text ?? "").trim());
      if (c && hsl(c)[1] > 0.45 && !words && dots.length < 3) dots.push(parent.name);
    }
  });
  if (purpleBlue) out.push({ ok: purpleBlue < 2, idea: purpleBlue < 2, text: `Generic look: ${purpleBlue} purple-to-blue gradient${purpleBlue > 1 ? "s" : ""}; the default AI palette says nothing about this product. Colours from the product's identity and the concept's colour strategy` });
  if (glass >= 3) out.push({ ok: false, text: `Generic look: glass on ${glass} layers; glass where something sits over a picture, not on every card` });
  if (glow >= 3) out.push({ ok: false, text: `Generic look: ${glow} coloured glows; one glow for the one thing that matters, plain soft shadows elsewhere` });
  if (rounded >= 5 && bigRound / rounded >= 0.8) out.push({ ok: false, idea: true, text: `Generic look: ${bigRound} of ${rounded} shapes have radius 24 or more; a radius scale (e.g. 8 controls, 16 cards, 24 sheets) gives structure` });
  if (depth >= 3) out.push({ ok: false, text: `Generic look: cards inside cards inside cards (${depth} deep); use space, a divider or a heading to group inside a card instead of another box` });
  if (floating >= 4) out.push({ ok: false, idea: true, text: `Generic look: ${floating} decorations float in a loop; motion should say something (a state change, where something went), one loop per screen at most` });
  if (emoji.length) out.push({ ok: false, text: `Emoji as icons: ${emoji.map((e) => `"${e}"`).join(", ")}; use <Icon name="…"> so icons share one style and read the same everywhere` });
  if (cliche.length) out.push({ ok: false, idea: true, text: `Copy: stock marketing words (${cliche.join(", ")}); say what the product does for this person, plainly` });
  if (dots.length) out.push({ ok: false, idea: true, text: `Colour alone: a coloured dot with no word in ${dots.map((d) => `"${d}"`).join(", ")}; add the word (Online, Gagal…) for people who cannot tell the colours apart` });
  if (statusColours.ok.size > 1 || statusColours.bad.size > 1) out.push({ ok: false, text: `Status colours: the same meaning in ${Math.max(statusColours.ok.size, statusColours.bad.size)} different colours on this screen; one token each for success, warning, error and info` });
  // The palette the brief took from a reference, against the screen's colours.
  const taken = doc.brief?.from.find((f) => /palet|palette|warna|colou?r/i.test(f.take));
  const thumb = taken ? thumbFor(doc.refThumbs, taken.ref) : undefined;
  if (taken && thumb) {
    const read = await paletteOf(thumb.thumb);
    const accent = hexRgb(read?.accents[0]);
    const bg = hexRgb(read?.bg);
    const used: Rgb[] = [];
    walk([s], (n) => {
      for (const c of [n.fill, n.color, ...(n.gradient?.stops ?? []).map((t) => t.color)]) {
        const rgb = colourOf(doc, c);
        if (rgb) used.push(rgb);
      }
    });
    const vivid = used.map(hsl).filter(([, sat, l]) => sat > 0.35 && l > 0.2 && l < 0.85);
    const screenBg = colourOf(doc, s.fill);
    const accentKept = !accent || vivid.some(([h]) => hueGap(h, hsl(accent)[0]) <= 35);
    const bgKept = !bg || !screenBg || Math.abs(hsl(bg)[2] - hsl(screenBg)[2]) < 0.35;
    out.push({ ok: accentKept && bgKept, idea: true, text: accentKept && bgKept ? `Palette: follows "${taken.ref}" as the brief says` : `Palette: the brief takes the palette from "${taken.ref}" (${read ? paletteText(read).replace(/^palette read from the picture: /, "").split(";")[0] : "not readable"}), but this screen's ${accentKept ? "background" : "accents"} differ; use that palette as tokens, or change the brief` });
  }
  return out;
}
