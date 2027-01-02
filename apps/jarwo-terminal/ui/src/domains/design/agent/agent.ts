// An agent's canvas tools, answered in the window (domains/design/draw_tool.rs asks): read a
// design, apply a batch, a screen's page for its picture, an export. The design
// open on the canvas is changed there, so the owner sees it; any other is read
// and written back. One request at a time, so two batches cannot overwrite
// each other.
import { motionsSummary } from "../model/motion/motion";
import { resolveAssets } from "../references/assets";
import { tidyText } from "../model/side-groups";
import { exampleText } from "./examples";
import { toPresentationPage, toPrototypePage, toScreenPage, toSinglePage, toReact, type ExportFile } from "../export/export";
import { MAX_REWRITES, SCREEN_MAX, SCREEN_NOTE, WRITE_MAX, review, reviewCount, reviewsSoFar, rewriteCount, rewritesSoFar, writeCount, writesSoFar } from "../review/review";
import { jevAnswer, referencesAnswer } from "./agent-refs";
import { dealInto } from "./agent-concept";
import { conceptLine } from "./concepts";
import { briefText, designScreens, isReferenceScreen, referenceNodes, withoutReferences } from "../references/refs";
import { directionsText } from "./styles";
import { namedStylesText } from "./named-styles";
import { toMarkup } from "../model/markup/markup";
import { emptyDoc, find, hasDark, normalize, pageOf, pascal, walk, type DrawDoc, type DrawNode } from "../model/document";
import { applyOps, opOf, type Applied, type Op } from "../model/ops";
import { innerNode, propValues, usage } from "../model/components";
import { fixedColours, growScreens, lintScreens, newOverflows, overflowText } from "../review/lint";
import { patternText, recipeText } from "./patterns";
import { boxLine, hasBoxes, isStiff, layoutFaults, STIFF, waitText } from "../model/boxes";
import { shownAt } from "../render/box-view";
import { getLang } from "@shared/i18n/index";
import type { Store } from "@app/state/store";

/** Screens measured after a component changed. */
const MAX_LINTED = 40;

export interface DrawRequest {
  id: number;
  root: string;
  session: string;
  tool: string;
  args: Record<string, unknown>;
  /** Nobody is there to approve a layout: a pipeline's design stage, or Dark factory. */
  alone?: boolean;
}

export interface DrawAnswer {
  error?: string;
  text?: string;
  /** kanvas_lihat: the screen as a page, for domains/design/draw_tool.rs to take a picture of. */
  html?: string;
  design?: string;
  screen?: string;
  width?: number;
  dark?: boolean;
  /** kanvas_referensi: pictures as they are (data URLs). */
  images?: string[];
  /** kanvas_ekspor presentasi: a page of screens in phone frames, to take a picture of and keep. */
  presentation?: string;
}

/** The design open on the canvas. */
interface OpenDesign {
  doc(root: string, name: string): DrawDoc | null;
  applied(root: string, name: string, a: Applied, session: string): void;
  /** A design changed that is not on the canvas. */
  saved(root: string, name: string, session?: string, doc?: DrawDoc): void;
  /** Every tool call on a design, before it runs: what the owner is told the agent is doing. */
  activity?(root: string, name: string, tool: string, session: string, args: Record<string, unknown>): void;
}

function designName(args: Record<string, unknown>): string {
  const name = String(args.desain ?? "").trim();
  if (!/^[\p{L}\p{N} _-]{1,80}$/u.test(name)) throw new Error(`invalid design name: "${name}" (letters, numbers, spaces, - and _)`);
  return name;
}

function screenIn(doc: DrawDoc, wanted: unknown): DrawNode {
  const key = String(wanted ?? "");
  const hit = doc.screens.find((s) => s.id === key || s.name === key);
  if (!hit) throw new Error(`screen "${key}" does not exist. There are: ${doc.screens.map((s) => s.name).join(", ") || "none yet"}`);
  return hit;
}

export function summary(doc: DrawDoc, name: string): string {
  const lines = [`Design "${name}": ${doc.screens.length} screens, ${doc.components?.length ?? 0} components.`, "", "Screens:"];
  for (const page of doc.pages?.length ? doc.pages : ["Page 1"]) {
    if ((doc.pages?.length ?? 0) > 1) lines.push(`Page ${page}:`);
    for (const s of doc.screens) if (pageOf(doc, s) === page) lines.push(`- ${s.name} (id ${s.id}) ${s.w}×${s.h}${intentLine(s)}`, ...[boxLine(s)].filter(Boolean));
  }
  if (doc.sections?.length) lines.push(`Sections: ${doc.sections.map((s) => s.name).join(", ")}`);
  const refs = referenceNodes(doc);
  if (refs.length) lines.push(`References the owner marked (read-only, see kanvas_referensi): ${refs.map((r) => r.node.name).join(", ")}`);
  if (doc.brief) lines.push("", "Brief:", briefText(doc.brief));
  if (doc.concept) lines.push("", conceptLine(doc.concept));
  // Copies and redundant components, so an agent tidies instead of adding a fifth button.
  const tidy = tidyText(doc, usage(doc));
  if (tidy) lines.push("", tidy);
  lines.push("", "Components (tag = name without spaces):");
  for (const c of doc.components ?? []) {
    const props = (c.props ?? []).map((p) => `${p.name}: ${p.type === "variant" ? Object.keys(p.variants ?? {}).join(" | ") : p.type} = ${JSON.stringify(propValues(c, { ...c.root, props: {} })[p.name])}`);
    lines.push(`- <${pascal(c.name)}> ${props.join("; ")}`);
  }
  const tokens = Object.entries(doc.tokens ?? {}).map(([k, v]) => `$${k} (${Object.values(v).join(" / ")})`);
  if (tokens.length) lines.push("", `Colours: ${tokens.join(", ")}`);
  const numbers = Object.entries(doc.numbers ?? {}).map(([k, v]) => `$${k} (${v.light ?? 0})`);
  if (numbers.length) lines.push(`Numbers: ${numbers.join(", ")}`);
  if (Object.keys(doc.styles ?? {}).length) lines.push(`Text styles: ${Object.keys(doc.styles!).join(", ")}`);
  if (doc.modes?.length) lines.push(`Extra modes: ${doc.modes.join(", ")}`);
  const motions = motionsSummary(doc);
  if (motions) lines.push("", motions);
  const open = (doc.comments ?? []).filter((c) => !c.done);
  if (open.length) {
    lines.push("", "Open comments (finish with op resolve):");
    for (const c of open) lines.push(`- id ${c.id}, screen ${doc.screens.find((s) => s.id === c.screen)?.name ?? c.screen}, ${c.author}: ${c.text}`);
  }
  return lines.join("\n");
}

/** A dark version cannot differ where colours are written out. */
function fixedNote(doc: DrawDoc, s: DrawNode): string {
  if (!hasDark(doc)) return "";
  const n = fixedColours(doc, s);
  return n ? `\n\n${n} colours on this screen are fixed hex and look the same in dark mode: use tokens ($name) for what should change.` : "";
}

export function bindDrawAgent(store: Store, open: OpenDesign): void {
  const backend = store.backend;
  const load = async (root: string, name: string): Promise<DrawDoc | null> => {
    const live = open.doc(root, name);
    if (live) return live;
    const list = await backend.designs(root);
    return list.some((d) => d.name === name) ? normalize(await backend.designDocLoad(root, name)) : null;
  };

  /** A design changed without layers: on the canvas when it is open there, else in its file. */
  const put = async (r: DrawRequest, name: string, doc: DrawDoc) => {
    if (open.doc(r.root, name)) open.applied(r.root, name, { doc, screens: [], fresh: [], changed: [], notes: [] }, r.session);
    else {
      await backend.designDocSave(r.root, name, doc);
      open.saved(r.root, name, r.session, doc);
    }
  };

  const answer = async (r: DrawRequest): Promise<DrawAnswer> => {
    const a = r.args ?? {};
    // Shown before anything runs, also for calls that name no design (a style).
    open.activity?.(r.root, typeof a.desain === "string" ? a.desain.trim() : "", r.tool, r.session, a);
    if (r.tool === "kanvas_gaya") {
      // pola: how a kind of screen is laid out; produk: which features suit the product.
      // konsep: three concept cards for a design, apart from each other and from the last designs here.
      if (a.konsep !== undefined) {
        const name = designName(a);
        const doc: DrawDoc = structuredClone((await load(r.root, name)) ?? emptyDoc());
        const text = await dealInto(backend, r.root, name, doc, { pola: a.konsep ? String(a.konsep) : undefined, platform: a.platform, force: true, dark: a.gelap });
        await put(r, name, doc);
        return { text };
      }
      if (a.contoh !== undefined) return { text: exampleText(a.contoh ? String(a.contoh) : undefined) };
      if (a.pola !== undefined) return { text: patternText(a.pola ? String(a.pola) : undefined, a.arketipe ? String(a.arketipe) : undefined) };
      if (a.gaya !== undefined) return { text: namedStylesText(a.gaya ? String(a.gaya) : undefined, a.produk ? String(a.produk) : undefined) };
      if (a.produk !== undefined) return { text: recipeText(a.produk ? String(a.produk) : undefined) };
      return { text: directionsText(a.arah ? String(a.arah) : undefined) };
    }
    if (r.tool === "kanvas_baca" && !a.desain) {
      const list = await backend.designs(r.root);
      return { text: list.length ? `Designs: ${list.map((d) => d.name).join(", ")}` : "No designs yet. Create one with kanvas_tulis." };
    }
    const name = designName(a);
    const existing = await load(r.root, name);
    switch (r.tool) {
      case "kanvas_baca": {
        if (!existing) throw new Error(`design "${name}" does not exist yet`);
        if (!a.layar) return { text: summary(existing, name) };
        const depth = Number.isFinite(Number(a.kedalaman)) && a.kedalaman !== undefined ? Number(a.kedalaman) : 12;
        const wanted = String(a.layar);
        const hit = (wanted.includes("/") ? innerNode(existing, wanted) : find(existing, wanted)?.node) ?? screenIn(existing, a.layar);
        return { text: toMarkup(existing, hit, depth) };
      }
      case "kanvas_tulis": {
        if (!Array.isArray(a.ops) || !a.ops.length) throw new Error("ops is empty");
        // The first screen of a design waits for kanvas_referensi: agents skipped it and designed with no reference (2026-11-06).
        const base = existing ?? emptyDoc();
        const isNew = (wanted?: string) => !base.screens.some((x) => x.name === wanted || x.id === wanted);
        const drawn = (a.ops as Op[]).some((o) => opOf(o) === "screen" && isNew(o.name));
        const newScreen = drawn || (a.ops as Op[]).some((o) => opOf(o) === "layout" && isNew(o.screen ?? o.name));
        // A screen written again whole, again and again, is a polishing loop: past MAX_REWRITES
        // the agent fixes the flagged layers by id instead (2026-11-07 bench: Struk 3 times).
        const again = (a.ops as Op[]).filter((o) => opOf(o) === "screen" && base.screens.some((x) => x.name === o.name)).map((o) => o.name as string);
        // Each screen has its own budget (SCREEN_MAX); the design's cap is only a safety net: setup plus every screen's budget.
        const cap = WRITE_MAX + SCREEN_MAX * designScreens(base).length;
        if (writesSoFar(`${r.root}|${name}`) >= cap) throw new Error(`"${name}" has had ${cap} writes in this run: stop changing it and report what you made and what is still open; nothing was changed`);
        const over = again.find((n) => rewritesSoFar(`${r.root}|${name}|${n}`) >= MAX_REWRITES);
        if (over) throw new Error(`"${over}" was already written again whole ${MAX_REWRITES} times: change only the flagged layers with set or replace by id (kanvas_baca with layar gives the ids), or stop and report; nothing was changed`);
        // After a review, fixing the top by rewriting the whole screen changed parts that were already right (owner, 2026-11-10).
        const reviewed = again.find((n) => reviewsSoFar(`${r.root}|${name}|${base.screens.find((x) => x.name === n)?.id}`) > 0);
        if (reviewed) throw new Error(`"${reviewed}" was already reviewed: fix only the flagged layers with set or replace by id (kanvas_baca with layar gives the ids), so the parts that pass stay as they are; nothing was changed`);
        if (newScreen && !designScreens(base).length && !base.refsChecked && !base.brief) throw new Error("call kanvas_referensi first for this new design (with produk, platform, mood), then write op brief if it gives pictures; nothing was changed");
        // Objects and photos named in the markup, fetched first (domains/design/references/assets.ts).
        const credits = await resolveAssets(backend, a.ops as unknown[]);
        const applied = applyOps(existing ?? emptyDoc(), a.ops as Op[], r.alone === true);
        // A new design's first screen also waits for a concept (picked in this batch or before):
        // without one every design fell back on the same light, neutral recipe (2026-11-10).
        if (newScreen && !designScreens(base).length && base.conceptOffer && !applied.doc.concept) throw new Error(`pick a concept first: {"op":"concept","pick":"${base.conceptOffer.suggested}","why":"…"} from the cards kanvas_referensi gave (${base.conceptOffer.cards.map((c) => `${c.card} ${c.name}`).join("; ")}); kanvas_gaya with desain and konsep deals others; nothing was changed`);
        // A design that started from a concept is laid out first: content written at once falls into
        // one column of cards (owner, 2027-01-02). A design that already has screens without boxes goes on as it is.
        if (drawn && applied.doc.concept && designScreens(base).every(hasBoxes)) throw new Error('lay the screen out first: {"op":"layout","screen":"<name>","w":390,"h":844,"intent":{…},"boxes":[{"name":"Total","x":24,"y":104,"w":342,"h":120,"kind":"number","rank":1},{"name":"Cup","x":170,"y":250,"w":280,"h":300,"kind":"picture","free":"tilt overlap edge","rotate":-8}, …]}, then content with op fill (after the owner approved the boxes); nothing was changed');
        // A screen that used its budget is done: the others keep theirs (owner, 2026-11-10).
        const screenKey = (id: string) => `${r.root}|${name}|screen|${id}`;
        const spent = applied.screens.find((id) => writesSoFar(screenKey(id)) >= SCREEN_MAX);
        if (spent) throw new Error(`"${applied.doc.screens.find((s) => s.id === spent)?.name}" has had ${SCREEN_MAX} writes in this run: it is done; stop changing it, go on with the other screens or report; nothing was changed`);
        // Content past a screen's bottom makes it taller (it scrolls) before anything is saved.
        applied.notes.push(...(await growScreens(applied.doc, applied.screens.map((id) => applied.doc.screens.find((s) => s.id === id)).filter((s): s is DrawNode => !!s && !hasBoxes(s)))));
        for (const n of again) rewriteCount(`${r.root}|${name}|${n}`);
        writeCount(`${r.root}|${name}`);
        const lastWrites = applied.screens.filter((id) => writeCount(screenKey(id)) >= SCREEN_NOTE).map((id) => applied.doc.screens.find((s) => s.id === id)?.name);
        if (open.doc(r.root, name)) open.applied(r.root, name, applied, r.session);
        else {
          await backend.designDocSave(r.root, name, applied.doc);
          open.saved(r.root, name, r.session, applied.doc);
        }
        const made = applied.screens.map((id) => applied.doc.screens.find((s) => s.id === id)).filter((s): s is DrawNode => !!s);
        // A changed component or token shows wherever it is used: a new colour can break contrast on another screen.
        const changedComponent = (a.ops as Op[]).some((o) => o.op === "component" || o.op === "tokens");
        const measured = changedComponent ? applied.doc.screens.slice(0, MAX_LINTED) : made;
        // Only what this batch caused: an old problem elsewhere is no reason to go there.
        const before = existing ? await lintScreens(existing, measured.map((s) => existing.screens.find((o) => o.id === s.id)).filter((s): s is DrawNode => !!s)) : [];
        const overflow = overflowText(newOverflows(before, await lintScreens(applied.doc, measured)));
        return { text: [`Saved: ${applied.fresh.length} new layers, ${applied.changed.length} changed.`, credits.length ? `Photo credits (put them where the owner can see them, e.g. a footer or an about page): ${credits.join("; ")}.` : "", made.length ? `Screens: ${made.map((s) => `${s.name} (${s.id})`).join(", ")}.` : "", ...applied.notes, made.some((s) => !s.waiting) ? "Check only these with kanvas_lihat." : "", lastWrites.length ? `${lastWrites.join(", ")}: near ${SCREEN_MAX} writes; finish it in one batch, run kanvas_nilai once, then move on.` : ""].filter(Boolean).join(" ") + overflow };
      }
      case "kanvas_lihat": {
        if (!existing) throw new Error(`design "${name}" does not exist yet`);
        const s = screenIn(existing, a.layar);
        // Dark only when the design has a dark mode: otherwise the picture would show light values anyway.
        const dark = a.tema === "gelap" && hasDark(existing);
        // The file beside the picture must exist for the page server.
        await backend.designDocSave(r.root, name, existing);
        return { text: `# ${s.name} ${s.w}×${s.h}\n\n${toMarkup(existing, s, 3)}${overflowText(await lintScreens(existing, [s]))}${fixedNote(existing, s)}`, html: toScreenPage(existing, shownAt(dark ? { ...s, mode: "dark" } : s, "result", getLang())), design: name, screen: s.name, width: Math.round(s.w), dark };
      }
      case "kanvas_nilai": {
        if (!existing) throw new Error(`design "${name}" does not exist yet`);
        const s = screenIn(existing, a.layar);
        if (isReferenceScreen(existing, s)) throw new Error(`"${s.name}" is a reference the owner marked, not part of the design`);
        if (s.waiting) return { text: [`# Boxes of ${s.name}`, boxLine(s), ...layoutFaults(s).map((f) => `FIX  ${f}`), ...(isStiff(s) ? [`FIX  ${STIFF}`] : []), waitText(s)].join("\n") };
        return { text: await review(existing, s, reviewCount(`${r.root}|${name}|${s.id}`)) };
      }
      case "kanvas_referensi": {
        // A new design may start here: references then come from outside it.
        // A new design is made here, so its brief rule and reference pictures are kept from the start.
        // With no screens yet it also deals the concept cards, so a small model gets them without another call.
        let cards = "";
        const got = await referencesAnswer(backend, existing ?? emptyDoc(), a, async (doc, owner) => {
          if (a.produk) doc.product = String(a.produk).toLowerCase();
          // Cards need the product: without it there is no telling a habit from a surprise.
          if (doc.product) cards = await dealInto(backend, r.root, name, doc, { pola: a.pola, platform: a.platform, owner, dark: a.gelap });
          await put(r, name, doc);
        });
        return cards && got.text ? { ...got, text: `${got.text}\n\n${cards}` } : got;
      }
      case "jev_putuskan":
        return jevAnswer(backend, a);
      case "kanvas_ekspor": {
        if (!existing) throw new Error(`design "${name}" does not exist yet`);
        if (a.format === "presentasi") {
          const wanted = Array.isArray(a.layar) && a.layar.length ? (a.layar as unknown[]).map((x) => screenIn(existing, x)) : designScreens(existing).slice(0, 4);
          if (!wanted.length) throw new Error("no screens to present");
          await backend.designDocSave(r.root, name, existing);
          const dark = a.tema === "gelap" && hasDark(existing);
          const page = toPresentationPage(withoutReferences(existing), wanted.slice(0, 6), dark, typeof a.latar === "string" && /^#[0-9a-f]{3,8}$/i.test(a.latar) ? a.latar : dark ? "#c9d1c3" : "#e7e2d8");
          return { text: `Presentation of ${wanted.map((x) => x.name).join(", ")}${dark ? " (dark)" : ""}.`, presentation: page.html, design: name, width: page.width, dark };
        }
        if (a.format === "prototype") {
          const clean = withoutReferences(existing);
          const done = await backend.designWriteExport(r.root, "", `${name}-prototype`, [{ path: `${name}-prototype.html`, content: toPrototypePage(clean, name) }]);
          const names = new Set(clean.screens.map((x) => x.name));
          const broken: string[] = [];
          walk(clean.screens, (n) => {
            if (n.link && n.link !== "back" && !names.has(n.link)) broken.push(`${n.name} → ${n.link}`);
          });
          return { text: `Prototype in ${done.dir}: open ${name}-prototype.html; the first screen shows, taps on link="…" layers go to their screen.${broken.length ? ` Links to no screen: ${broken.slice(0, 8).join(", ")}.` : ""}` };
        }
        const react = a.format === "react";
        const clean = withoutReferences(existing);
        const files: ExportFile[] = react ? toReact(clean) : [{ path: `${name}.html`, content: toSinglePage(clean, name) }];
        const done = await backend.designWriteExport(r.root, "", `${name}-${react ? "react" : "html"}`, files);
        return { text: `${done.files} files in ${done.dir}:\n${files.slice(0, 60).map((f) => f.path).join("\n")}` };
      }
      default:
        throw new Error(`unknown tool: ${r.tool}`);
    }
  };

  let queue: Promise<unknown> = Promise.resolve();
  backend.onDrawRequest((r) => {
    queue = queue.then(async () => {
      let reply: DrawAnswer;
      try {
        reply = await answer(r);
      } catch (e) {
        // The agent gets the message; the stack goes to the console for whoever debugs it.
        console.warn(`canvas tool ${r.tool} failed`, e instanceof Error ? e.stack : e);
        reply = { error: e instanceof Error ? e.message : String(e) };
      }
      await backend.drawReply(r.id, reply).catch(() => undefined);
    });
  });
}

/** A screen's intent in the list: what it is for, its main action, what is seen first. */
function intentLine(s: DrawNode): string {
  const i = s.intent;
  if (!i) return "";
  if (i.guessed) return ` · ${i.type} (guessed from the name: say what it is for with op intent: user, goal, primary, priority)`;
  return ` · ${i.type}${i.state ? ` (${i.state})` : ""}${i.goal ? `: ${i.goal}` : ""}${i.primary ? `; main action "${i.primary}"` : ""}${i.priority?.length ? `; first: ${i.priority.join(" → ")}` : ""}`;
}
