// kanvas_referensi and jev_putuskan, answered in the window (domains/design/agent/agent.ts asks).
// References come from, in order: what the owner marked in the design, the
// references/ folder of the project (read by domains/design/draw_tool.rs), the library on this
// PC by tag score (equal scores in a different order each time, a bold picture among them).
// When nothing fits there are no pictures: Jarwo's own "Kas" screens used to be sent as the
// quality bar and every design copied them (docs/buddy/ANALISA-VARIASI-DESAIN.md P1), so the
// bar is now said in words.
// Jev only picks one of the choices the agent gives, and only when the owner
// switched it on for the design; an unsure answer is said to be ignored.
import { palettesOf, withPalettes, type Palette } from "../references/ref-palette";
import type { Backend } from "@app/backend";
import type { DrawAnswer } from "./agent";
import type { DrawDoc } from "../model/document";
import { pictureOf } from "../render/picture";
import { BANK, BANK_PICTURES } from "../references/ref-bank";
import { type RefThumb, MAX_REFERENCES, TAGS, THRESHOLD, cleanTags, matches, pictureOnly, referenceNodes, score, tagsText, unknownTags, varied } from "../references/refs";

/** Under this, a Jev answer is a guess and is not used. */
const JEV_SURE = 0.6;
const MAX_CHOICES = 24;
const LIBRARY_PICKS = 4;
/** Passers looked at before the picks are varied. */
const POOL = 24;
const PICTURE_WIDTH = 900;
const BANK_LINKS = 5;

async function dataUrl(path: string): Promise<string> {
  const blob = await (await fetch(path)).blob();
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
}

const fmt = (n: number) => n.toFixed(2);
const THUMB = 240;

/** A small copy of a picture, for the brief on the canvas. */
async function thumbOf(url: string): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const k = Math.min(1, THUMB / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/webp", 0.75);
}

async function thumbsOf(images: string[], names: string[], palettes: (Palette | null)[]): Promise<RefThumb[]> {
  const out: RefThumb[] = [];
  for (let i = 0; i < images.length; i++) {
    const thumb = await thumbOf(images[i]).catch(() => "");
    if (thumb) out.push({ name: names[i], thumb, ...(palettes[i] ? { palette: palettes[i]! } : {}) });
  }
  return out;
}

const BRIEF = "\n\nWrite op brief in kanvas_tulis before the first screen: main = the ONE reference you follow strongly (its palette, its type character, its hero composition; never its whole layout, its content or its brand), from [{ref, take}] for one detail from each of the others, skip what you leave out, own one idea of this product's own. {\"op\":\"tokens\",\"from\":\"<reference name>\"} takes a reference's measured palette as the tokens. A note from the owner overrides your choice.";

/** `persist` saves the design; `owner` says the references are the owner's own for it. */
export async function referencesAnswer(backend: Backend, doc: DrawDoc, a: Record<string, unknown>, persist: (doc: DrawDoc, owner: boolean) => Promise<void>): Promise<DrawAnswer> {
  // Tags the agent proposes for library pictures that have none: kept as suggestions for the owner.
  if (Array.isArray(a.beri_tag) && a.beri_tag.length) {
    const lines: string[] = [];
    for (const t of a.beri_tag as Record<string, unknown>[]) {
      const id = String(t?.id ?? "");
      const tags = cleanTags(t);
      if (!id || !Object.keys(tags).length) continue;
      await backend.designRefUpdate(id, { suggested: tags });
      lines.push(`${id}: ${tagsText(tags)}`);
    }
    return { text: lines.length ? `Suggested, for the owner to confirm:\n${lines.join("\n")}` : `No tags saved. Use the lists: ${listsText()}.` };
  }

  const images: string[] = [];
  const names: string[] = [];
  const lines: string[] = [];
  const marked = referenceNodes(doc).slice(0, MAX_REFERENCES);
  for (const { node, screen } of marked) {
    const pic = pictureOnly(node) ?? (await pictureOf(doc, { ...node, x: 0, y: 0 }, PICTURE_WIDTH).catch(() => ""));
    if (!pic) continue;
    images.push(pic);
    names.push(node.name);
    lines.push(`${images.length}. ${node.name}${node === screen ? " (screen)" : ` (in ${screen.name})`}${node.refNote ? `\n   note from the owner: ${node.refNote}` : ""}`);
  }
  const folder = (Array.isArray(a.folder) ? a.folder : []) as { name: string; image: string }[];
  for (const f of folder) {
    if (images.length >= MAX_REFERENCES) break;
    images.push(f.image);
    names.push(`references/${f.name}`);
    lines.push(`${images.length}. references/${f.name}`);
  }
  const brief = doc.brief ? "" : BRIEF;
  if (images.length) {
    const counts = [marked.length ? `${Math.min(marked.length, images.length)} marked` : "", folder.length ? `${images.length - Math.min(marked.length, images.length)} from references/` : ""].filter(Boolean).join(", ");
    const palettes = await palettesOf(images);
    await persist({ ...doc, refsChecked: true, refThumbs: await thumbsOf(images, names, palettes), ...(!marked.length && !doc.brief ? { needsBrief: true } : {}) }, true);
    return { text: `${images.length} references from the owner (${counts}).\n\n${withPalettes(lines, palettes).join("\n")}\n\nSay what you take from each before designing. Follow them over your own taste, the first one strongly: the palettes are measured from the pictures, take them as tokens even if you cannot see the pictures.${brief}`, images };
  }

  // Nothing of the owner's for this design: the library, by tags.
  const raw = { product: a.produk, platform: a.platform, mood: a.mood };
  const wanted = cleanTags(raw);
  const odd = unknownTags(raw);
  const library = await backend.designRefs().catch(() => []);
  const untagged = library.filter((x) => !Object.keys(x.tags ?? {}).length && !Object.keys(x.suggested ?? {}).length);
  const jev = await backend.jevStatus().catch(() => null);
  const ask = !wanted.product ? `\n\nPass produk, platform and mood from the lists to pick from the owner's library: ${listsText(["product", "platform", "mood"])}.${jev?.has_key && jev.use_in_design ? " If the request is too vague to choose, ask jev_putuskan." : ""}` : "";
  const oddText = odd.length ? `\nNot on the lists, ignored: ${odd.join(", ")}.` : "";
  const tagHint = untagged.length ? `\n\n${untagged.length} library pictures need tags (${untagged.slice(0, 6).map((x) => x.id).join(", ")}): suggest them with beri_tag [{id, product, platform, mood, style, density, boldness, archetype}].` : "";
  const picks = wanted.product ? varied(matches(library, wanted, POOL), LIBRARY_PICKS, Math.random) : [];
  for (const p of picks) {
    const pic = await backend.designRefImage(p.id).catch(() => "");
    if (!pic) continue;
    images.push(pic);
    names.push(p.name);
    lines.push(`${images.length}. ${p.name}: ${fmt(p.score.total)} (${partsText(p.score.parts)}), the owner's library${p.note ? `\n   note from the owner: ${p.note}` : ""}`);
  }
  // Then the bank's own pictures (open licences), when the owner's library has too few.
  const shipped = wanted.product && images.length < LIBRARY_PICKS ? matches(BANK_PICTURES, wanted, LIBRARY_PICKS - images.length) : [];
  for (const b of shipped) {
    const pic = await dataUrl(`/${b.file}`).catch(() => "");
    if (!pic) continue;
    images.push(pic);
    names.push(b.name);
    lines.push(`${images.length}. ${b.name}: ${fmt(b.score.total)} (${partsText(b.score.parts)}), public example, ${b.license}`);
  }
  if (images.length) {
    const palettes = await palettesOf(images);
    await persist({ ...doc, refsChecked: true, refThumbs: await thumbsOf(images, names, palettes), ...(!doc.brief ? { needsBrief: true } : {}) }, false);
    const from = [picks.length ? "the owner's library" : "", shipped.length ? "the reference bank (open licences)" : ""].filter(Boolean).join(" and ");
    return { text: `${images.length} pictures match (${[...picks, ...shipped].map((p) => fmt(p.score.total)).join(", ")}; ${fmt(THRESHOLD)} needed), from ${from}, not marked for this design.\n\n${withPalettes(lines, palettes).join("\n")}${brief}${oddText}${tagHint}`, images };
  }

  // Links from the internet bank for the same product: the agent may look at them with its own web tool.
  const links = wanted.product ? BANK.filter((b) => !b.file).map((b) => ({ ...b, s: score(b.tags, wanted).total })).filter((b) => b.s >= THRESHOLD).sort((x, y) => y.s - x.s).slice(0, BANK_LINKS) : [];
  const linkText = links.length ? `\n\nPublic examples for this product (links only; open them with your web tool if you have one, take ideas, never copy): ${links.map((b) => `\n- ${b.name} by ${b.by}: ${b.url}`).join("")}` : "";
  // Nothing fits: no pictures at all. The bar is said in words; the concept cards give the direction.
  const why = !library.length ? "The owner's library is empty" : wanted.product ? `Nothing in the owner's library scored ${fmt(THRESHOLD)}` : "No product given to match the library";
  await persist({ ...doc, refsChecked: true }, false);
  return { text: `No reference pictures. ${why}. Go by the product and the concept cards. The bar to meet: a finished, high-fidelity screen a team could ship, one clear type scale, real content in the product's language, and detail (icons, meta text, charts or pictures).${linkText}${ask}${oddText}${tagHint}` };
}

function partsText(parts: Partial<Record<string, number>>): string {
  return Object.entries(parts).map(([g, v]) => `${g} ${v}`).join(", ");
}

function listsText(groups = Object.keys(TAGS) as (keyof typeof TAGS)[]): string {
  return groups.map((g) => `${g}: ${TAGS[g].join(" | ")}`).join("; ");
}

export async function jevAnswer(backend: Backend, a: Record<string, unknown>): Promise<DrawAnswer> {
  const status = await backend.jevStatus();
  if (!status.has_key) throw new Error("Jev has no key on this PC (Setelan › Model & kunci). Decide yourself.");
  if (!status.use_in_design) throw new Error("Jev is off for design agents (the owner turns it on in Setelan › Model & kunci). Decide yourself.");
  const question = String(a.pertanyaan ?? "").trim();
  if (!question) throw new Error("pertanyaan is empty");
  const raw = a.pilihan;
  const choices: Record<string, string> = Array.isArray(raw)
    ? Object.fromEntries(raw.map((x) => [String(x).trim(), String(x).trim()]).filter(([k]) => k))
    : raw && typeof raw === "object" ? Object.fromEntries(Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k.trim(), String(v ?? k).trim() || k.trim()]).filter(([k]) => k)) : {};
  const names = Object.keys(choices);
  if (names.length < 2) throw new Error("pilihan needs at least 2 choices");
  if (names.length > MAX_CHOICES) throw new Error(`at most ${MAX_CHOICES} choices`);
  const r = await backend.jevDecide(question, choices, String(a.konteks ?? "").slice(0, 4000));
  if (!r || !names.includes(r.choice)) return { text: "Jev did not answer (off, out of budget, offline, or a choice not on the list). Decide yourself." };
  if (r.confidence < JEV_SURE) return { text: `Jev is unsure: ${r.choice} at ${fmt(r.confidence)} (under ${fmt(JEV_SURE)}). Ignored: decide yourself.` };
  return { text: `Jev: ${r.choice} (confidence ${fmt(r.confidence)}). Jev only picks from your choices; the design is still yours.` };
}
