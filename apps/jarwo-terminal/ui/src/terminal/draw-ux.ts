// The usability half of kanvas_nilai (docs/buddy/PERANCANGAN-UX.md §4): is the screen right for
// what it is for, not only neat. Each line names the rule behind it in a sentence, so the agent
// and the owner know why. Measured rules are FIX; reading paths, conventions and trust are IDEA.
import { colourOf, contrastOf, measured } from "./draw-lint";
import { walk, type DrawDoc, type DrawNode, type ScreenIntent } from "./draw-model";
import { PATTERNS, STATE_WORDS, guessType, unusedFeatures, type Pattern } from "./draw-patterns";
import { isAction, unitsOf, viewportOf, type Unit } from "./draw-ux-weight";

export interface UxLine { ok: boolean; text: string; idea?: boolean; rule: string }

const GENERIC = /^(ok|oke|submit|kirim|klik di sini|click here|go|yes|ya|lanjut|next|continue|button|tombol)$/i;
const TRUST = /aman|secure|garansi|guarantee|refund|terenkripsi|encrypt|dijamin|privasi|privacy|ssl|terpercaya|trusted/i;
const lower = (t: string) => t.toLowerCase().trim();

/** Where a phrase of the intent is on the screen, and how strongly that place pulls: a label
 *  ("Total bayar") counts with the value beside it (the big "Rp 80.400" in the same group). */
function findUnit(units: Unit[], phrase: string): { u: Unit; weight: number } | undefined {
  const p = lower(phrase);
  const hits = units.filter((u) => (u.text && (lower(u.text).includes(p) || (u.text.length >= 4 && p.includes(lower(u.text))))) || lower(u.n.name).includes(p));
  let best: { u: Unit; weight: number } | undefined;
  for (const u of hits) {
    const group = u.kind === "text" ? u.e.parentElement : null;
    const weight = Math.max(u.weight, ...(group ? units.filter((v) => v.kind !== "block" && group.contains(v.e) && v.e !== group).map((v) => v.weight) : []));
    if (!best || weight > best.weight) best = { u, weight };
  }
  return best;
}

const intentOfScreen = (s: DrawNode): ScreenIntent => s.intent ?? { type: guessType(s.name), guessed: true };

export async function usability(doc: DrawDoc, s: DrawNode): Promise<UxLine[]> {
  const intent = intentOfScreen(s);
  const pattern: Pattern | undefined = PATTERNS[intent.type];
  const phone = s.w < 600;
  const vp = viewportOf(s);
  const lines: UxLine[] = [];
  const found = await measured(doc, s, (page, pairs) => {
    const units = unitsOf(s, page, pairs);
    // Fields: what takes input, and whether a label sits above it.
    const fields = pairs.filter((p) => p.n.role === "input" || /^(field|input|kolom)\b/i.test(p.n.name)).map((p) => {
      const r = p.e.getBoundingClientRect(), root = page.getBoundingClientRect();
      const top = r.top - root.top, left = r.left - root.left;
      const labelled = pairs.some((q) => q.n.type === "text" && !p.e.contains(q.e) && (() => {
        const t = q.e.getBoundingClientRect();
        return t.bottom - root.top <= top + 2 && top - (t.bottom - root.top) <= 12 && Math.abs(t.left - root.left - left) <= 16;
      })());
      return { n: p.n, top, bottom: top + r.height, h: r.height, labelled };
    });
    // Paragraphs: lines, characters per line, size, leading.
    const paragraphs = pairs.filter((p) => p.n.type === "text" && (p.n.text ?? "").length >= 60).map((p) => {
      const st = getComputedStyle(p.e);
      const size = parseFloat(st.fontSize) || 16;
      const lh = parseFloat(st.lineHeight) || size * 1.35;
      const rows = Math.max(1, Math.round(p.e.getBoundingClientRect().height / lh));
      return { n: p.n, size, lead: lh / size, rows, perLine: Math.round((p.n.text ?? "").length / rows) };
    });
    // Groups of look-alike cards in a row or grid: how many are painted differently.
    const highlights: string[] = [];
    for (const p of pairs) {
      const kids = (p.n.children ?? []).filter((c) => !c.hidden && !c.absolute);
      if (!p.n.layout || kids.length < 3) continue;
      const els = [...p.e.children].filter((c): c is HTMLElement => c instanceof HTMLElement).slice(0, kids.length);
      const sizes = els.map((c) => c.getBoundingClientRect());
      if (sizes.length < 3 || sizes.some((r) => Math.abs(r.width - sizes[0].width) > sizes[0].width * 0.15 || r.height < 40)) continue;
      const fills = els.map((c) => colourOf(getComputedStyle(c).backgroundColor));
      const common = fills.map((f) => (f ? f.slice(0, 3).join(",") : "none"));
      const mode = [...new Set(common)].sort((a, b) => common.filter((x) => x === b).length - common.filter((x) => x === a).length)[0];
      const base = fills[common.indexOf(mode)];
      const odd = fills.filter((f, i) => common[i] !== mode && f && base && contrastOf(f, base) > 1.5).length;
      if (odd >= 2) highlights.push(`${p.n.name} (${odd} of ${els.length})`);
    }
    return { units, fields, paragraphs, highlights };
  });
  const { units } = found;
  const actions = units.filter((u) => u.kind === "action" && u.n.role !== "nav");
  const add = (ok: boolean, rule: string, text: string, idea = false) => lines.push({ ok, rule, text, idea });

  // G1: one main action, the strongest thing that can be pressed.
  const marked = actions.filter((u) => u.n.role === "primary");
  const named = intent.primary ? actions.find((u) => lower(u.text).includes(lower(intent.primary!))) : undefined;
  const filled = actions.filter((u) => u.fill);
  const primary = marked[0] ?? named ?? (pattern?.primary !== "none" ? filled[0] : undefined);
  const guessed = !marked.length && !named;
  if (pattern?.primary === "none") add(true, "Main action", "Main action: none needed on this kind of screen");
  else if (!primary) add(false, "Main action", `Main action: nothing on this screen looks pressable and important. Every screen of this kind (${pattern?.label ?? intent.type}) needs one clear next step: a <Button kind="primary"> or role="primary" on it`);
  else if (marked.length > 1) add(false, "Main action", `Main action: ${marked.length} layers have role="primary" (${marked.map((u) => `"${u.text || u.n.name}"`).join(", ")}). One per screen, so people do not hesitate: make the others secondary (outline or text)`);
  else {
    const rival = actions.find((u) => u !== primary && u.weight > primary.weight * 1.05);
    const block = units.find((u) => (u.kind === "block") && !u.e.contains(primary.e) && u.y < vp && u.weight > primary.weight * 1.15);
    const shape = primary.fill && (() => {
      const back = colourOf(getComputedStyle(primary.e.parentElement ?? primary.e).backgroundColor);
      return back && back[3] > 0.6 ? contrastOf(primary.fill!, back) : null;
    })();
    const who = `"${primary.text || primary.n.name}"${guessed ? " (taken as the main action: mark it role=\"primary\" or name it in op intent)" : ""}`;
    if (rival) add(false, "Main action", `Main action: ${who} pulls the eye less than "${rival.text || rival.n.name}". The main action must stand out most, or people miss it: give it the accent fill and more size, make the other quieter (outline, text, or smaller)`);
    else if (shape && shape < 3) add(false, "Main action", `Main action: ${who}: its shape is only ${Math.round(shape * 10) / 10}:1 against what is behind it (3:1 at least): a darker or brighter fill so the button reads as a button`);
    else if (block) add(!pattern?.strict, "Main action", `Main action: ${who} competes with "${block.text || block.n.name}", which pulls the eye more. Calm that block (lighter fill, less colour) or put the action inside it`, !pattern?.strict);
    else add(true, "Main action", `Main action: ${who} is the strongest thing that can be pressed`);
  }

  // G2: where the main action sits.
  if (primary && pattern && pattern.primary !== "none" && pattern.primary !== "any") {
    const pinned = (primary.n.absolute || !s.layout) && Math.abs(primary.y + primary.h - s.h) < 140;
    const inStickyBar = !!primary.e.closest("[data-name]") && pinned;
    let ok = true, why = "";
    if (pattern.primary === "bottom" && phone) {
      ok = pinned || inStickyBar || (primary.y >= vp * 0.6 && primary.y + primary.h <= vp);
      why = "on a phone it belongs at the thumb: stuck to the bottom of the screen (<StickyAction>) or in the lower third of the first view";
    } else if (pattern.primary === "fold" || (pattern.primary === "bottom" && !phone)) {
      ok = primary.y < vp - primary.h;
      why = `people decide in the first view: put it above ${vp}px, near what it acts on`;
    } else if (pattern.primary === "after-form") {
      const last = Math.max(0, ...found.fields.map((f) => f.bottom));
      ok = !found.fields.length || primary.y >= last - 2;
      why = "a form is filled top to bottom: the button comes after the last field";
    }
    add(ok, "Placement", ok ? `Placement: the main action sits where this kind of screen expects it` : `Placement: "${primary.text || primary.n.name}" is at y ${Math.round(primary.y)}; ${why}`);
  }

  // G3: what must be seen first, in order.
  const prio = (intent.priority ?? []).filter(Boolean);
  if (prio.length >= 2) {
    // Rank by pull: how many parts of the screen pull the eye more.
    const rank = (h: { weight: number }) => units.filter((u) => u.weight > h.weight + 1e-6).length + 1;
    const hits = prio.map((p) => ({ p, u: findUnit(units, p) }));
    const missing = hits.filter((h) => !h.u).map((h) => h.p);
    let wrong = "";
    for (let i = 0; i < hits.length && !wrong; i++) for (let j = i + 1; j < hits.length && !wrong; j++) {
      const a = hits[i].u, b = hits[j].u;
      if (a && b && rank(a) > rank(b) + 1) wrong = `"${hits[i].p}" comes first in the intent but pulls the eye less (#${rank(a)}) than "${hits[j].p}" (#${rank(b)}). What people came for must be the most visible: bigger, bolder, higher or in the accent`;
    }
    add(!wrong, "Priority", wrong ? `Priority: ${wrong}` : `Priority: ${hits.filter((h) => h.u).map((h) => `${h.p} #${rank(h.u!)}`).join(", ")} in the intended order`);
    if (missing.length) add(false, "Priority", `Priority: not on the screen: ${missing.map((m) => `"${m}"`).join(", ")} (the intent says people look for it; show it, or change the intent)`, true);
  } else add(false, "Priority", `Priority: the screen does not say what must be seen first; give op intent priority (e.g. ["Total bayar", "Daftar item"]) so the order can be checked${intent.guessed ? `; its kind was guessed as ${intent.type}` : ""}`, true);

  // G4: reading order: what the action acts on comes before it.
  const first = prio[0] ? findUnit(units, prio[0])?.u : undefined;
  if (primary && first && first !== primary && first.y > primary.y + primary.h && !(primary.n.absolute && Math.abs(primary.y + primary.h - s.h) < 140)) add(false, "Reading order", `Reading order: people read top left to right, then down; "${prio[0]}" comes after the action "${primary.text}". Put it above or beside the action`, true);

  // G5: how many choices look equal.
  if (primary?.fill) {
    const twins = actions.filter((u) => u !== primary && u.fill && contrastOf(u.fill, primary.fill!) < 1.2 && u.w * u.h > primary.w * primary.h * 0.35);
    add(twins.length === 0, "Choices", twins.length ? `Choices: ${twins.length + 1} buttons look like the main action (${[primary, ...twins].slice(0, 4).map((u) => `"${u.text || u.n.name}"`).join(", ")}). The more equal choices, the slower the decision: one filled, the rest outline or text` : "Choices: one filled button, the rest quieter");
  }
  const topNav = actions.filter((u) => u.y < 100 && u.h < 64 && !phone);
  if (topNav.length > 7) add(false, "Choices", `Choices: ${topNav.length} links in the top bar; 7 at most, group the rest under a menu`);

  // G6: targets far enough apart, a destructive action away from the main one.
  const close: string[] = [];
  for (let i = 0; i < actions.length; i++) for (let j = i + 1; j < actions.length; j++) {
    const a = actions[i], b = actions[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y), overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const gap = overlapY > Math.min(a.h, b.h) * 0.5 ? Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w) : overlapX > Math.min(a.w, b.w) * 0.5 ? Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h) : Infinity;
    if (gap >= 0 && gap < 6) close.push(`"${a.text || a.n.name}" / "${b.text || b.n.name}" ${Math.round(gap)}px`);
    if (gap < 16 && ((a === primary && b.n.role === "destructive") || (b === primary && a.n.role === "destructive"))) close.push(`the destructive "${(a.n.role === "destructive" ? a : b).text}" right beside the main action`);
  }
  add(!close.length, "Targets", close.length ? `Targets: too close to press without a slip: ${close.slice(0, 3).join(", ")} (8px apart at least; a destructive action away from the main one)` : "Targets: far enough apart");

  // G7: what can be pressed looks pressable; what looks pressable does something.
  const flat = actions.filter((u) => u.n.type === "text" && !u.n.hover && !u.n.underline && u.n.color === units.find((x) => x.kind === "text" && x.n.type === "text" && !isAction(x.n))?.n.color);
  if (flat.length) add(false, "Affordance", `Affordance: ${flat.slice(0, 3).map((u) => `"${u.text}"`).join(", ")} can be pressed but look like plain text: the accent colour, an underline, a chevron or a button shape`);
  const fake: string[] = [];
  walk([s], (n) => {
    if (fake.length >= 3 || isAction(n) || n.role) return;
    const words = (n.children ?? []).filter((c) => c.type === "text");
    if (n.type === "frame" && n.fill && (n.radius ?? 0) > 0 && n.h >= 32 && n.h <= 64 && words.length === 1 && (words[0].text ?? "").split(/\s+/).length <= 3 && (n.children ?? []).length <= 2) fake.push(words[0].text ?? n.name);
  });
  if (fake.length) add(false, "Affordance", `Affordance: ${fake.map((t) => `"${t}"`).join(", ")} look like buttons but do nothing in the prototype: give them link="Screen" (and hover/press), or make them look like a label`, true);

  // G9: the states this kind of screen needs.
  if (pattern?.states.length && !intent.state) {
    const states = doc.screens.filter((o) => o !== s && (o.intent?.state || o.name.startsWith(`${s.name} `) || o.name.startsWith(`${s.name}·`)));
    const have = (st: string) => states.some((o) => (o.intent?.state && STATE_WORDS[st]?.test(o.intent.state)) || STATE_WORDS[st]?.test(o.name.slice(s.name.length)));
    const missing = pattern.states.filter((st) => !have(st));
    add(!missing.length, "States", missing.length ? `States: a ${pattern.label.toLowerCase()} also needs ${missing.join(", ")}; people meet these every day and a blank or frozen screen loses them. {op:"states",screen:"${s.name}",make:${JSON.stringify(missing)}} makes copies to finish` : `States: ${pattern.states.join(", ")} are there`, !pattern.strict);
  }

  // G10: the main action leads somewhere; no link to a screen that is not there.
  const names = new Set(doc.screens.map((o) => o.name));
  const dead: string[] = [];
  walk([s], (n) => {
    if (n.link && n.link !== "back" && !names.has(n.link)) dead.push(`${n.name} → ${n.link}`);
  });
  if (dead.length) add(false, "Flow", `Flow: links to screens that do not exist: ${dead.slice(0, 4).join(", ")}`);
  else if (primary && !primary.n.link && pattern?.primary !== "none") add(false, "Flow", `Flow: the main action "${primary.text || primary.n.name}" leads nowhere in the prototype; link="<next screen>" shows the path`, true);

  // G11: fields have labels and room.
  for (const f of found.fields.slice(0, 6)) {
    if (!f.labelled) {
      add(false, "Forms", `Forms: "${f.n.name}" has no label above it; a placeholder disappears when people type: <Field label="…">`);
      break;
    }
  }

  // G12: button words.
  const vague = actions.filter((u) => GENERIC.test(u.text));
  const long = actions.filter((u) => u.fill && u.text.split(/\s+/).length > 4);
  if (vague.length) add(false, "Labels", `Labels: ${vague.map((u) => `"${u.text}"`).join(", ")} does not say what happens; a verb and its object: "Bayar sekarang", "Simpan catatan"`);
  if (long.length) add(false, "Labels", `Labels: ${long.slice(0, 2).map((u) => `"${u.text}"`).join(", ")} is long for a button; 1–3 words, the details beside it`, true);

  // G14: text that is comfortable to read.
  const wide = found.paragraphs.filter((p) => p.rows > 1 && p.perLine > 90);
  const tiny = found.paragraphs.filter((p) => p.size < (phone ? 14 : 15) && p.rows > 1);
  const tight = found.paragraphs.filter((p) => p.rows > 1 && p.lead < 1.3);
  const read: string[] = [];
  if (wide.length) read.push(`lines of ${wide[0].perLine} characters in "${wide[0].n.name}" (45–75 reads best: a narrower column)`);
  if (tiny.length) read.push(`paragraphs at ${tiny[0].size}px ("${tiny[0].n.name}"; ${phone ? 14 : 15}px at least)`);
  if (tight.length) read.push(`tight leading ${Math.round(tight[0].lead * 100) / 100} in "${tight[0].n.name}" (1.4–1.7 for paragraphs)`);
  if (found.paragraphs.length) add(!read.length, "Readability", read.length ? `Readability: ${read.join("; ")}` : "Readability: paragraphs at a comfortable size, width and leading");

  // G16: in a set of look-alike cards, one stands out.
  if (found.highlights.length) add(false, "Highlight", `Highlight: ${found.highlights.join(", ")} stand out; when several are highlighted none is. Mark one (the recommended plan, the current item)`);

  // G17, G15: trust near money, the way back where people expect it (ideas).
  if (intent.type === "checkout" && !units.some((u) => TRUST.test(u.text))) add(false, "Trust", "Trust: nothing near paying says it is safe; one line (secure payment, refund, who receives the money) lowers the doubt before people pay", true);
  if (phone) {
    let back: DrawNode | null = null;
    walk([s], (n) => {
      if (!back && /arrow-left|chevron-left|^back$|kembali/i.test(n.name)) back = n;
    });
    const at = back ? units.find((u) => u.n === back || u.e.contains(found.units.find((x) => x.n === back)?.e ?? null)) : undefined;
    if (at && (at.x > s.w * 0.3 || at.y > 140)) add(false, "Convention", `Convention: the way back is at x ${Math.round(at.x)}, y ${Math.round(at.y)}; on a phone people look for it at the top left`, true);
  }

  // Features that suit the product and are not used here (an idea for richer screens).
  const unused = unusedFeatures(doc, s);
  if (unused.length) add(false, "Features", `Features that suit this product, not on this screen yet: ${unused.slice(0, 3).join("; ")}`, true);
  return lines;
}

/** G8, G18: across the design, the main buttons look alike and navigation stays in its place. */
export function consistency(doc: DrawDoc): UxLine[] {
  const out: UxLine[] = [];
  const looks = new Map<string, string[]>();
  for (const s of doc.screens) walk([s], (n) => {
    if (n.role !== "primary") return;
    const key = `${n.fill ?? n.gradient?.stops?.[0]?.color ?? "none"} r${n.radius ?? 0} h${Math.round(n.h / 4) * 4}`;
    looks.set(key, [...(looks.get(key) ?? []), s.name]);
  });
  if (looks.size > 1) out.push({ ok: false, rule: "Consistency", text: `Consistency: the main buttons look different across screens (${[...looks.entries()].map(([k, v]) => `${k} on ${v.slice(0, 2).join(", ")}`).join("; ")}); one look for one role, so people learn it once: one Button component` });
  const navs = new Map<number, string[]>();
  for (const s of doc.screens) {
    if (s.w >= 600 || s.intent?.state) continue;
    for (const c of s.children ?? []) if (c.role === "nav") navs.set(c.y + c.h >= s.h - 4 ? 1 : 0, [...(navs.get(c.y + c.h >= s.h - 4 ? 1 : 0) ?? []), s.name]);
  }
  if (navs.size > 1) out.push({ ok: false, rule: "Consistency", text: `Consistency: the navigation sits at the bottom on ${navs.get(1)!.slice(0, 3).join(", ")} but elsewhere on ${navs.get(0)!.slice(0, 3).join(", ")}; keep it in one place` });
  return out;
}
