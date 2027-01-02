// kanvas_nilai: a measured review of one screen, beyond what lint calls broken:
// how many type sizes, spacing off the 4/8 grid, colours not from tokens, tap
// targets under 44, ragged left edges, groups no further apart than their own
// items, edges a few px off, and the contrast lint finds. Each line
// says what to fix, so an agent that has never seen the owner's taste still
// meets a bar. Numbers, not opinions. A design with a concept (domains/design/agent/concepts.ts) is also
// held to it: a bold concept needs a bold screen (domains/design/review/bold.ts).
import { resolved } from "../model/components";
import { hasBoxes, isStiff, layoutFaults, STIFF } from "../model/boxes";
import { freeBoxes, lintScreens, measured, overflowText } from "./lint";
import { walk, type DrawDoc, type DrawNode } from "../model/document";
import { FIBONACCI, onScale, scaleSizes } from "../model/scale";
import { consistency, usability, type UxLine } from "./ux";
import { slopLines } from "./slop";
import { boldLines, boldness } from "./bold";

const MAX_SIZES = 6;
/** A screen laid out in boxes sets one big word, a number and small print on purpose. */
const MAX_SIZES_LAID = 8;
const TAP = 44;
const SMALL_TAP = 36;
const MAX_EDGES = 5;
/** Between groups at least this many times the gap inside them (24 inside, 40-48 between). */
const GROUP_RATIO = 1.5;
/** Edges this close but not equal were meant to line up. */
const NEAR = 4;
/** Smaller than this is a detail (an icon, a dot): not checked for alignment. */
const NEAR_MIN = 24;
/** Reviews of one screen before the answer is to stop: polishing loops cost whole turns. */
const MAX_REVIEWS = 2;
/** FIX lines shown at once: a long list made agents rewrite whole screens. */
const MAX_FIXES = 5;
/** The headline at least this many times the most used text size: one thing stands out. */
const HIERARCHY = 1.8;
const MAX_FAMILIES = 2;
/** …and may have a poster face and a hand-written note beside its text face. */
const MAX_FAMILIES_LAID = 3;
/** Pictures, charts and drawings covering at least this share of the screen: something to look at. */
const VISUAL_SHARE = 0.08;
/** An element this big (share of the screen), or one running off its edge, breaks the grid. */
const OVERSIZED = 0.3;
/** Type this many times the body is an oversized element (a 40 headline over 13 body is not). */
const OVERSIZED_TYPE = 4;

/** `idea`: advice, shown but not counted (a settings list may rightly be plain). */
interface Line { ok: boolean; text: string; idea?: boolean }

/** <StatusBar/> (kit/kit.ts). */
const isStatusBar = (n: DrawNode) => /^status ?bar$/i.test(n.name);
const isColour = (c: string | undefined) => !!c && c !== "transparent" && c !== "none";

const reviews = new Map<string, { count: number; at: number }>();
const REVIEW_WINDOW_MS = 30 * 60 * 1000;

const rewrites = new Map<string, { count: number; at: number }>();
/** Whole rewrites of one screen before the next is refused: fix what was flagged instead. */
export const MAX_REWRITES = 2;

function bump(map: Map<string, { count: number; at: number }>, key: string, now: number): number {
  const was = map.get(key);
  const count = was && now - was.at < REVIEW_WINDOW_MS ? was.count + 1 : 1;
  map.set(key, { count, at: now });
  return count;
}

/** How many times this screen was reviewed lately; past MAX_REVIEWS the answer is to stop. */
export const reviewCount = (key: string, now = Date.now()) => bump(reviews, key, now);
/** How many times this screen was written again whole lately (a rewrite is counted when made). */
export const rewriteCount = (key: string, now = Date.now()) => bump(rewrites, key, now);

const writes = new Map<string, { count: number; at: number }>();
/** Writes to one design in a run: WRITE_MAX for setup plus SCREEN_MAX per screen, then it refuses.
 *  A cheap model spent 27 writes and 40 turns on one landing page fixing small things (2026-11-08). */
export const WRITE_MAX = 12;
/** Writes that touch one screen: past SCREEN_NOTE the answer says to finish it, at SCREEN_MAX that screen is done. */
export const SCREEN_NOTE = 4;
export const SCREEN_MAX = 6;
/** The owner asked for a change: the write budgets are for the agent's own loop, not for revisions (owner, 2026-11-11). */
export function ownerAsked(design: string): void {
  for (const map of [writes, rewrites]) for (const key of [...map.keys()]) if (key.split("|")[1] === design) map.delete(key);
}
/** Reviews of this screen so far, without counting one. */
export function reviewsSoFar(key: string, now = Date.now()): number {
  const was = reviews.get(key);
  return was && now - was.at < REVIEW_WINDOW_MS ? was.count : 0;
}
export const writeCount = (key: string, now = Date.now()) => bump(writes, key, now);
export function writesSoFar(key: string, now = Date.now()): number {
  const was = writes.get(key);
  return was && now - was.at < REVIEW_WINDOW_MS ? was.count : 0;
}
/** The same, without counting: whether one more would be over the limit. */
export function rewritesSoFar(key: string, now = Date.now()): number {
  const was = rewrites.get(key);
  return was && now - was.at < REVIEW_WINDOW_MS ? was.count : 0;
}

export async function review(doc: DrawDoc, s: DrawNode, round = 1): Promise<string> {
  if (round > MAX_REVIEWS) return `# Review of ${s.name}: already reviewed ${MAX_REVIEWS} times\nStop here. Do not change this screen again unless the owner asks: report what you made and what is still open, in a few lines.`;
  const lines: Line[] = [];
  const tree = resolved(doc, s) as DrawNode;
  // Spacing on the grid, and colours from tokens: from the document.
  const spacing: number[] = [];
  let colours = 0;
  let tokens = 0;
  const fixed = new Map<string, number>();
  walk([{ ...tree, children: tree.children?.filter((c) => !isStatusBar(c)) }], (n) => {
    if (n.layout) spacing.push(n.layout.gap, ...n.layout.pad);
    for (const c of [n.fill, n.stroke, n.color]) {
      if (!isColour(c)) continue;
      colours++;
      if (c!.startsWith("$")) tokens++;
      else fixed.set(c!, (fixed.get(c!) ?? 0) + 1);
    }
  });
  // Under 4 is the inside of a small part (an icon, a battery): not layout spacing.
  const used = spacing.filter((v) => v >= 4);
  // A golden design spaces on Fibonacci numbers; the rest on the 4/8 grid.
  const fits = (v: number) => (doc.scale ? FIBONACCI.includes(v) || v % 4 === 0 : v % 4 === 0);
  const off = [...new Set(used.filter((v) => !fits(v)))];
  const onGrid = used.length ? Math.round((100 * used.filter(fits).length) / used.length) : 100;
  const grid = doc.scale ? "Fibonacci (or the 4/8 grid)" : "the 4/8 grid";
  const use = doc.scale ? "use 5, 8, 13, 21, 34, 55" : "use 4, 8, 12, 16, 20, 24, 32";
  lines.push({ ok: onGrid >= 90, text: `Spacing on ${grid}: ${onGrid}%${off.length ? ` (off: ${off.slice(0, 8).join(", ")}; ${use})` : ""}` });
  // Grouping: the space between groups says what belongs together, so it must be clearly bigger than inside them.
  const loose: string[] = [];
  walk([tree], (n) => {
    if (!n.layout || n.layout.dir === "grid") return;
    const groups = (n.children ?? []).filter((c) => !c.hidden && !c.absolute && c.layout && c.layout.dir !== "grid" && (c.children?.length ?? 0) > 1);
    if (groups.length < 2) return;
    const inner = Math.max(...groups.map((g) => g.layout!.gap));
    // Only when groups sit as close as their own items or closer; gap 0 is a list (rows with dividers or padding).
    if (inner >= 4 && n.layout.gap > 0 && n.layout.gap <= inner) loose.push(`${n.name} ${n.layout.gap} between, ${inner} inside`);
  });
  lines.push({ ok: !loose.length, text: loose.length ? `Grouping: groups as close as their own items: ${loose.slice(0, 4).join("; ")} (between groups about ${GROUP_RATIO}× inside or more, e.g. 24 inside and 40 or 48 between)` : "Grouping: groups stand apart from their items" });
  const share = colours ? Math.round((100 * tokens) / colours) : 100;
  const worst = [...fixed.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, k]) => `${c}×${k}`);
  lines.push({ ok: share >= 80, text: `Colours from tokens: ${share}%${worst.length ? ` (fixed: ${worst.join(", ")}; make the ones that should change in dark mode tokens)` : ""}` });

  // Type sizes, tap targets and left edges: from the screen as it lays out.
  const laid = await measured(doc, s, (page, pairs) => {
    const root = page.getBoundingClientRect();
    const sizes = new Map<number, number>();
    const edges = new Map<number, number>();
    const small: string[] = [];
    const near = new Set<string>();
    const boxes = new Map<Element, { name: string; r: DOMRect; placed: boolean }[]>();
    const visualSeen = new Set<Element>();
    const chars = new Map<number, number>();
    const weights = new Set<number>();
    const families = new Set<string>();
    let visual = 0;
    let bold = false;
    const screenArea = root.width * root.height;
    // A box that may leave the grid is off on purpose: not held to the edges of the others.
    const loose = freeBoxes(pairs);
    // The phone's own bar is not part of the design's type.
    const bars = pairs.filter((p) => isStatusBar(p.n)).map((p) => p.e);
    for (const { n, e } of pairs) {
      if (n.hidden || bars.some((b) => b.contains(e))) continue;
      const r = e.getBoundingClientRect();
      if (n.type === "text" && n.text?.trim()) {
        const st = getComputedStyle(e);
        weights.add(Math.round(Number(st.fontWeight) / 100) * 100);
        const fs = Math.round(parseFloat(st.fontSize));
        chars.set(fs, (chars.get(fs) ?? 0) + n.text.trim().length);
        families.add(st.fontFamily.split(",")[0].replace(/["']/g, "").trim());
      }
      // Something to look at: a picture, an art stand-in, a chart or drawing, a shader.
      const looks = !!(n.image || n.art || n.fills?.some((f) => f.kind === "image" || (f.kind === "pattern" && f.source)) || n.effects?.some((f) => f.type === "shader") || n.type === "vector" || (n.type === "frame" && !n.layout && (n.children?.length ?? 0) > 2 && n.children!.every((c) => c.type !== "text")));
      if (looks && !pairs.some((q) => q.e !== e && q.e.contains(e) && visualSeen.has(q.e))) {
        visualSeen.add(e);
        const area = Math.max(0, Math.min(r.right, root.right) - Math.max(r.left, root.left)) * Math.max(0, Math.min(r.bottom, root.bottom) - Math.max(r.top, root.top));
        visual += area;
        // Oversized, cropped off the screen, or breaking out of its own card.
        const up = e.parentElement?.getBoundingClientRect();
        const out = (b: { left: number; right: number; top: number; bottom: number }) => r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1;
        if (area / screenArea >= OVERSIZED || out(root) || (up && e.parentElement !== page && out(up))) bold = true;
      }
      // Siblings, unrotated (a tilted card is off on purpose), not text runs.
      // Parts big enough to line up (not the icons inside a status bar), unrotated (a tilted card
      // is off on purpose), not text runs. In an auto layout the layout places them: only their widths tell.
      if (!n.rotation && !loose(e) && n.type !== "text" && n.type !== "vector" && e.parentElement && r.width >= NEAR_MIN && r.height >= NEAR_MIN) {
        const list = boxes.get(e.parentElement) ?? [];
        list.push({ name: n.name, r, placed: !getComputedStyle(e.parentElement).display.includes("flex") && getComputedStyle(e.parentElement).display !== "grid" || getComputedStyle(e).position === "absolute" });
        boxes.set(e.parentElement, list);
      }
      if (n.type === "text" && n.text?.trim()) {
        const st = getComputedStyle(e);
        const size = Math.round(parseFloat(st.fontSize));
        sizes.set(size, (sizes.get(size) ?? 0) + 1);
        // Text that starts a line on the left of the screen: centred or right-hand text has its own reasons.
        const up = e.parentElement ? getComputedStyle(e.parentElement) : null;
        const left = Math.round(r.left - root.left);
        const leftAligned = (st.textAlign === "left" || st.textAlign === "start") && up?.alignItems !== "center" && up?.justifyContent !== "center";
        if (leftAligned && !loose(e) && left < root.width * 0.4) edges.set(left, (edges.get(left) ?? 0) + 1);
      }
      // Something that looks pressable: a filled or outlined shape holding a label or an icon.
      const kids = n.children ?? [];
      const looksPressable = n.type === "frame" && (n.fill || n.stroke) && kids.length > 0 && kids.length <= 3 && kids.every((k) => k.type === "text" || k.type === "vector");
      if (looksPressable && r.height < SMALL_TAP && r.width < 240) small.push(`${n.name} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    for (const list of boxes.values()) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i].r, b = list[j].r;
        const placed = list[i].placed && list[j].placed;
        const pairsOf: [string, number, number][] = placed ? [["left", a.left, b.left], ["right", a.right, b.right], ["top", a.top, b.top], ["width", a.width, b.width]] : [["width", a.width, b.width]];
        for (const [edge, x, y] of pairsOf) {
          const d = Math.abs(x - y);
          if (d >= 1 && d <= NEAR) near.add(`${list[i].name} / ${list[j].name} (${edge} ${Math.round(d)}px)`);
        }
      }
    }
    // Ragged right: in a stack that reaches across, a big part that stops far short of the right
    // margin (a run app's cards ended 120px early while its header spread, 2026-11-08).
    const ragged: string[] = [];
    // The screen itself is the stack most often: it is the page, not one of the pairs.
    for (const { n, e } of [{ n: tree as DrawNode, e: page }, ...pairs]) {
      if (!n.layout || n.layout.dir === "row" || n.hidden) continue;
      const kids = pairs.filter((q) => q.e.parentElement === e && !q.n.hidden && !q.n.absolute && q.n.type !== "text").map((q) => ({ n: q.n, r: q.e.getBoundingClientRect() }));
      if (kids.length < 2) continue;
      const box = e.getBoundingClientRect();
      const st = getComputedStyle(e);
      const inner = box.right - parseFloat(st.paddingRight);
      const reach = Math.max(...kids.map((k) => k.r.right));
      if (inner - reach > 2) continue;
      for (const k of kids) {
        const short = inner - k.r.right;
        if (k.r.width > box.width * 0.4 && short > Math.max(24, box.width * 0.12) && k.n.sizeW !== "fill") ragged.push(`${k.n.name} ends ${Math.round(short)}px short`);
      }
    }
    return { sizes, edges, small, near: [...near], weights: [...weights], families: [...families], visual: screenArea ? visual / screenArea : 0, bold, chars, ragged: [...new Set(ragged)] };
  });
  const [maxSizes, maxFamilies] = hasBoxes(s) ? [MAX_SIZES_LAID, MAX_FAMILIES_LAID] : [MAX_SIZES, MAX_FAMILIES];
  const sizeList = [...laid.sizes.keys()].sort((a, b) => b - a);
  if (doc.scale) {
    const offScale = sizeList.filter((v) => !onScale(doc, v));
    lines.push({ ok: !offScale.length, text: offScale.length ? `Type on the golden scale: off ${offScale.join(", ")}; use ${scaleSizes(doc.scale).join(", ")} (text styles meta, body, subtitle, title, headline, display)` : `Type on the golden scale (${scaleSizes(doc.scale).join(", ")})` });
  }
  lines.push({ ok: sizeList.length <= maxSizes, text: `Type sizes: ${sizeList.length} (${sizeList.join(", ")})${sizeList.length > maxSizes ? `; keep ${maxSizes} or fewer: display, title, body, label, meta` : ""}` });
  // The six notes on boring designs (owner 2026-11-07): hierarchy, contrast and type are measured;
  // a visual and a broken pattern are ideas, shown but not counted.
  const texts = [...laid.sizes.values()].reduce((a, b) => a + b, 0);
  if (texts >= 3) {
    // The body is the size most of the letters are set in (two big title lines are not the body).
    // Among reading sizes (18 and under): a short screen's big title is not its body.
    const reading = [...laid.chars.entries()].filter(([size]) => size <= 18);
    const body = (reading.length ? reading : [...laid.chars.entries()]).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    const top = sizeList[0];
    const ratio = Math.round((top / body) * 10) / 10;
    lines.push({ ok: ratio >= HIERARCHY, text: ratio >= HIERARCHY ? `Hierarchy: headline ${top} is ${ratio}× the body ${body}` : `Hierarchy: the biggest text ${top} is only ${ratio}× the body ${body}; make the one thing that matters at least ${HIERARCHY}× (a headline, a key number), the rest smaller` });
    const heavy = laid.weights.some((w) => w >= 600), light = laid.weights.some((w) => w <= 500);
    lines.push({ ok: heavy && light, text: heavy && light ? `Contrast in weight: ${laid.weights.sort().join(", ")}` : `Contrast in weight: every text is ${laid.weights.join("/")}; pair a bold headline (600-800) with regular body text (400)` });
  }
  lines.push({ ok: laid.families.length <= maxFamilies, text: `Typefaces: ${laid.families.length} (${laid.families.join(", ")})${laid.families.length > maxFamilies ? `; one strong typeface (${maxFamilies} at most), varied by weight, size and letter spacing` : ""}` });
  const seen = Math.round(laid.visual * 100);
  lines.push({ ok: laid.visual >= VISUAL_SHARE, idea: true, text: laid.visual >= VISUAL_SHARE ? `Visual: ${seen}% of the screen is picture, chart or graphic` : `Visual: only text and boxes (${seen}%); give people something to look at: src="photo:<words>" for a real photo, <CategoryTile object="pizza" label="Pizza"/> for categories, src="object:<thing>" for a 3D object (empty states, promos), a chart, or a graphic` });
  // Type set far above the body is an oversized element too.
  const bigType = texts >= 2 && sizeList[0] >= OVERSIZED_TYPE * ([...laid.chars.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? sizeList[0]);
  lines.push({ ok: laid.bold || bigType, idea: true, text: laid.bold || bigType ? "Pattern: an oversized, cropped or breakout element breaks the grid" : "Pattern: everything sits inside the grid at a modest size; one oversized element, an unexpected crop off the edge or an asymmetric layout keeps it from feeling predictable" });
  if (hasBoxes(s)) {
    const faults = [...layoutFaults(s), ...(isStiff(s) ? [STIFF] : [])];
    lines.push({ ok: !faults.length, text: faults.length ? `Boxes: ${faults.slice(0, 3).join("; ")}` : "Boxes: tidy where they should be, free only where marked" });
  }
  const edgeList = [...laid.edges.keys()].sort((a, b) => a - b);
  lines.push({ ok: edgeList.length <= MAX_EDGES, text: `Left edges of text on the left half: ${edgeList.length} (at x ${edgeList.slice(0, 10).join(", ")})${edgeList.length > MAX_EDGES ? `; line text up on ${MAX_EDGES} or fewer` : ""}` });
  lines.push({ ok: !laid.ragged.length, text: laid.ragged.length ? `Ragged right: ${laid.ragged.slice(0, 4).join("; ")} of where the rest reaches (give it w="fill")` : "Widths: parts reach the same right edge" });
  lines.push({ ok: !laid.near.length, text: laid.near.length ? `Almost aligned: ${laid.near.slice(0, 5).join(", ")} (line them up exactly or set them clearly apart; equal widths for parts side by side)` : "Alignment: no edges a few px off" });
  lines.push({ ok: !laid.small.length, text: laid.small.length ? `Tap targets under ${TAP}px tall: ${laid.small.slice(0, 6).join(", ")} (make buttons at least ${TAP} tall, or give them a bigger hit area)` : `Tap targets: none under ${SMALL_TAP}px` });
  const looks = (await lintScreens(doc, [s])).filter((o) => o.kind === "contrast" || o.kind === "hidden" || o.kind === "edge" || o.kind === "broken" || o.kind === "touching" || o.kind === "cut" || o.kind === "overlap" || !o.kind);
  lines.push({ ok: !looks.length, text: looks.length ? `Lint: ${looks.length} problems${overflowText(looks)}` : "Lint: no overflow, overlap or contrast problems" });
  // The concept the design picked comes first in Look: a bold concept carried out timidly is a FIX
  // that must not wait behind spacing notes (domains/design/review/bold.ts).
  lines.unshift(...boldLines(doc.concept, await boldness(doc, s), s));
  // The generic AI look and honesty checks (docs/buddy/ANTI_AI_SLOP_DESIGN.md) belong to Look.
  lines.push(...(await slopLines(doc, s)));
  // Use (is it right for what it is for) before Look (is it neat): docs/buddy/PERANCANGAN-UX.md.
  const usage: UxLine[] = [...(await usability(doc, s)), ...consistency(doc)];
  const usePassed = usage.filter((l) => !l.idea && l.ok).length, useCounted = usage.filter((l) => !l.idea).length;
  const lookPassed = lines.filter((l) => !l.idea && l.ok).length, lookCounted = lines.filter((l) => !l.idea).length;
  const counted = [...usage, ...lines].filter((l) => !l.idea);
  const passed = counted.filter((l) => l.ok).length;
  // The five fixes that matter most are shown: use first, then look; the rest wait for the next round.
  let fixes = 0;
  const show = (l: { ok: boolean; idea?: boolean; text: string }) => {
    if (l.ok || l.idea) return `${l.ok ? "PASS" : "IDEA"} ${l.text}`;
    return ++fixes <= MAX_FIXES ? `FIX  ${l.text}` : null;
  };
  const useText = usage.map(show).filter(Boolean);
  const lookText = lines.map(show).filter(Boolean);
  const held = fixes > MAX_FIXES ? `\n(${fixes - MAX_FIXES} more FIX lines after these are fixed.)` : "";
  // Polishing past this was most of a 20-minute turn (2026-11-06): one more round at most.
  const next = round >= MAX_REVIEWS ? "\nLast review for this screen: fix only an overflow or contrast problem if there is one, then stop and report to the owner." : passed >= counted.length - 1 ? "\nGood enough to show: fix a FIX line only if it is quick, then stop polishing and report to the owner." : "\nFix the FIX lines in one batch, review once more, then report.";
  return `# Review of ${s.name}: ${passed}/${counted.length} pass (use ${usePassed}/${useCounted}, look ${lookPassed}/${lookCounted})\n## Use: is it right for what the screen is for\n${useText.join("\n")}\n## Look\n${lookText.join("\n")}${held}${next}`;
}
