// Review UI in the Pipeline: the brief an agent designs from, then the screens
// it made (drawn small, as they are), which flows they cover, and where saved
// designs can be picked instead.
import type { DesignInfo } from "./api";
import { el } from "./dom";
import { toScreenPage } from "./draw-export";
import { fontsUsed, loadFonts } from "./draw-fonts";
import { pageOf, type DrawDoc, type DrawNode } from "./draw-model";
import { withoutReferences } from "./draw-refs";
import type { FlowOpened } from "./model";
import { platformLabel } from "./spec-platform";
import type { Store } from "./store";
import { pill, sessionField, sessionPicker } from "./view-kit";

export type GalleryFilter = "all" | "desk" | "phone";

export interface UiCtx {
  store: Store;
  workspace: string;
  blueprint: string;
  flow: FlowOpened;
  designs: DesignInfo[];
  doc: DrawDoc | null;
  busy: boolean;
  /** What the owner set in the brief, kept across redraws. */
  brief: { design: string; platform: string; session: string };
  filter: GalleryFilter;
  setFilter(f: GalleryFilter): void;
  button(text: string, run: () => void, primary?: boolean): HTMLButtonElement;
  field(label: string, input: HTMLElement): HTMLElement;
  makeDesign(design: string, session: string, platform: string): void;
  useDesign(design: string): void;
  openDesign(name: string): void;
  preview(doc: DrawDoc): void;
  refresh(): void;
}

const NS = "http://www.w3.org/2000/svg";
function glyph(paths: string): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths.split("|")) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

const PLATFORMS: [string, string, string, string][] = [
  ["web-responsive", "Responsif", "desktop + HP", "M2 5h14v10H2z|M6 19h6|M17 9h5v11h-5z"],
  ["web-desktop", "Web desktop", "layar 1440 px", "M3 5h18v11H3z|M8 20h8|M12 16v4"],
  ["desktop", "Aplikasi desktop", "jendela aplikasi", "M3 4h18v16H3z|M3 8h18"],
  ["mobile", "Mobile", "layar 390 px", "M7 2h10v20H7z|M11 18h2"],
];

export function ago(ms: number): string {
  if (!ms) return "";
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} menit lalu`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} jam lalu`;
  const d = Math.round(h / 24);
  return d === 1 ? "kemarin" : `${d} hari lalu`;
}

function panel(title: string, extra?: string | HTMLElement): { box: HTMLElement; body: HTMLElement } {
  const box = el("section", "pu-panel");
  const head = el("div", "pu-h");
  head.append(el("b", "", title));
  if (extra) head.append(typeof extra === "string" ? el("span", "pu-sub", extra) : extra);
  const body = el("div", "pu-b");
  box.append(head, body);
  return { box, body };
}

/** A design's small mark: its accent colour over a grid of cells. */
export function designMark(accent: string | null): HTMLElement {
  const mark = el("span", "pu-mark");
  for (let i = 0; i < 4; i++) mark.append(el("i"));
  if (accent) mark.style.setProperty("--mark", accent);
  return mark;
}

function designMeta(d: DesignInfo, blueprint: string): string {
  const use = d.used_by.length ? `dipakai ${d.used_by.filter((b) => b !== blueprint).length ? d.used_by.join(", ") : "blueprint ini"}` : "tidak dipakai";
  return [`${d.screens} layar`, d.modified_ms ? `diubah ${ago(d.modified_ms)}` : "", use].filter(Boolean).join(" · ");
}

// ── Before there are screens ─────────────────────────────────────────

export function uiBrief(ctx: UiCtx): HTMLElement {
  const { box, body } = panel("Brief desain", "dikirim ke agen bersama PRD.md dan USER_FLOW.md");
  const name = el("input", "vin");
  name.value = ctx.brief.design;
  name.placeholder = ctx.blueprint;
  name.disabled = ctx.busy;
  name.addEventListener("input", () => { ctx.brief.design = name.value; });
  const agent = sessionPicker(ctx.store, ctx.workspace);
  if ([...agent.options].some((o) => o.value === ctx.brief.session && !o.disabled)) agent.value = ctx.brief.session;
  ctx.brief.session = agent.value;
  agent.disabled ||= ctx.busy;
  const top = el("div", "pu-row2");
  top.append(ctx.field("Nama desain", name), ctx.field("Sesi agen", sessionField(ctx.store, agent)));

  const send = ctx.button("Minta agen membuat desain", () => ctx.makeDesign(name.value.trim() || ctx.blueprint, agent.value, ctx.brief.platform), true);
  const ready = () => { send.disabled = ctx.busy || agent.disabled || !ctx.brief.platform; };
  agent.addEventListener("change", () => { ctx.brief.session = agent.value; ready(); });
  ready();

  const plats = el("div", "pu-plat");
  plats.setAttribute("role", "radiogroup");
  plats.setAttribute("aria-label", "Target platform");
  for (const [key, label, sub, icon] of PLATFORMS) {
    const tile = el("button", `pu-plat-tile${ctx.brief.platform === key ? " on" : ""}`);
    tile.type = "button";
    tile.disabled = ctx.busy;
    tile.setAttribute("role", "radio");
    tile.setAttribute("aria-checked", String(ctx.brief.platform === key));
    tile.append(glyph(icon), el("b", "", label), el("small", "", sub));
    tile.addEventListener("click", () => {
      ctx.brief.platform = key;
      for (const t of plats.children) {
        t.classList.toggle("on", t === tile);
        t.setAttribute("aria-checked", String(t === tile));
      }
      ready();
    });
    plats.append(tile);
  }
  const platField = el("div", "sp-field");
  platField.append(el("span", "", "Target platform"), plats);

  const flows = ctx.flow.flows ?? [];
  const needs = el("div", "sp-field");
  needs.append(el("span", "", "Alur yang perlu punya layar, dari USER_FLOW.md"));
  if (flows.length) {
    const list = el("div", "pu-need");
    for (const f of flows) {
      const row = el("div");
      row.append(el("span", "pu-code", f.code), el("span", "pu-need-name", f.name), el("span", "pu-tag", `${f.steps} langkah`));
      list.append(row);
    }
    needs.append(list);
  } else {
    needs.append(el("p", "sp-dim", "USER_FLOW.md belum punya judul \"## Alur 1 · Nama\". Agen tetap membaca seluruh dokumennya."));
  }

  const foot = el("div", "pu-foot");
  foot.append(el("p", "pu-hint", "Agen memuat skill desainnya bila ada (mis. ui-craft), lalu membangun layar di Kanvas. Kamu bisa melihatnya terbentuk langsung."));
  const acts = el("div", "pu-acts");
  if (ctx.designs.length) acts.append(pickExisting(ctx));
  acts.append(send);
  foot.append(acts);
  body.append(top, platField, needs, foot);
  return box;
}

/** "Pakai desain yang ada": the saved designs in a small menu. */
function pickExisting(ctx: UiCtx): HTMLElement {
  const wrap = el("div", "pu-menu-wrap");
  const open = ctx.button("Pakai desain yang ada ▾", () => {
    if (wrap.querySelector(".pu-menu")) return close();
    const menu = el("div", "pu-menu");
    menu.setAttribute("role", "menu");
    for (const d of ctx.designs) {
      const item = el("button", "pu-menu-item");
      item.type = "button";
      item.setAttribute("role", "menuitem");
      const text = el("span", "pu-menu-text");
      text.append(el("b", "no-i18n", d.name), el("small", "", designMeta(d, ctx.blueprint)));
      item.append(designMark(d.accent), text);
      item.addEventListener("click", () => { close(); ctx.useDesign(d.name); });
      menu.append(item);
    }
    wrap.append(menu);
    setTimeout(() => document.addEventListener("pointerdown", outside, true));
  });
  open.setAttribute("aria-haspopup", "menu");
  const outside = (e: Event) => { if (!wrap.contains(e.target as Node)) close(); };
  const close = () => {
    wrap.querySelector(".pu-menu")?.remove();
    document.removeEventListener("pointerdown", outside, true);
  };
  wrap.append(open);
  return wrap;
}

export function uiNext(ctx: UiCtx): HTMLElement {
  const { box, body } = panel("Setelah kamu kirim");
  const steps = (ctx.flow.flows ?? []).reduce((n, f) => n + f.steps, 0);
  const list = el("ol", "pu-steps");
  const items: [string, string][] = [
    ["Agen membaca blueprint", "PRD.md, USER_FLOW.md dan diagram alur."],
    ["Memilih konsep dan token", "Warna, font dan spasi mengikuti skill desain agen."],
    ["Membangun layar di Kanvas", steps ? `Untuk ${steps} langkah alur, dengan keadaan kosong dan error.` : "Satu layar per langkah alur, dengan keadaan kosong dan error."],
    ["Review UI dimulai di sini", "Begitu layar tersimpan, galerinya muncul di halaman ini."],
  ];
  for (const [i, [title, sub]] of items.entries()) {
    const li = el("li");
    const text = el("div");
    text.append(el("b", "", title), el("p", "", sub));
    li.append(el("span", "pu-k", String(i + 1)), text);
    list.append(li);
  }
  body.append(list, ctx.button("Periksa layar baru", ctx.refresh));
  return box;
}

export function uiSaved(ctx: UiCtx): HTMLElement {
  const { box, body } = panel("Desain tersimpan", `${ctx.designs.length} di workspace`);
  if (!ctx.designs.length) {
    body.append(el("p", "sp-dim", "Belum ada desain di workspace ini."));
    return box;
  }
  const list = el("div", "pu-saved");
  for (const d of [...ctx.designs].sort((a, b) => b.modified_ms - a.modified_ms).slice(0, 6)) {
    const row = el("div");
    const text = el("span", "pu-saved-text");
    text.append(el("b", "no-i18n", d.name), el("small", "", designMeta(d, ctx.blueprint)));
    text.title = `${d.name} · ${designMeta(d, ctx.blueprint)}`;
    const use = ctx.button("Pakai", () => ctx.useDesign(d.name));
    use.classList.add("sm");
    row.append(designMark(d.accent), text, use);
    list.append(row);
  }
  body.append(list);
  return box;
}

// ── With screens ─────────────────────────────────────────────────────

const isPhone = (s: DrawNode) => s.w < 600;

/** The flows a screen is for: its name, intent or the section it sits in names one. */
function flowsOf(doc: DrawDoc, s: DrawNode, flows: NonNullable<FlowOpened["flows"]>): string[] {
  const sections = (doc.sections ?? []).filter((sec) => (sec.page ?? pageOf(doc, s)) === pageOf(doc, s) && s.x >= sec.x && s.y >= sec.y && s.x < sec.x + sec.w && s.y < sec.y + sec.h);
  const text = [s.name, s.intent?.goal ?? "", s.intent?.type ?? "", ...sections.map((sec) => sec.name)].join(" ").toLowerCase();
  return flows.filter((f) => new RegExp(`\\b${f.code.toLowerCase()}\\b`).test(text) || (f.name.length > 2 && text.includes(f.name.toLowerCase()))).map((f) => f.code);
}

function screensOf(doc: DrawDoc | null): DrawNode[] {
  return doc ? withoutReferences(doc).screens : [];
}

export function uiBanner(ctx: UiCtx): HTMLElement {
  const screens = screensOf(ctx.doc);
  const flows = ctx.flow.flows ?? [];
  const covered = ctx.doc ? flows.filter((f) => screens.some((s) => flowsOf(ctx.doc!, s, [f]).length)).length : 0;
  const info = ctx.designs.find((d) => d.name.toLowerCase() === ctx.flow.design.toLowerCase());
  const platform = ctx.flow.platform ?? ctx.flow.pipeline.ui.platform ?? "";
  const banner = el("div", "pu-banner");
  const big = el("div", "pu-big", String(ctx.doc ? screens.length : info?.screens ?? 0));
  big.append(el("small", "", "layar"));
  const text = el("div", "pu-banner-text");
  const parts = [platform ? platformLabel(platform) : "", info?.modified_ms ? `diubah ${ago(info.modified_ms)}` : "", flows.length && ctx.doc ? `${covered} dari ${flows.length} alur punya layar` : ""].filter(Boolean);
  text.append(el("h3", "", `${ctx.flow.design} siap direview`), el("p", "", parts.join(" · ")));
  text.title = `${ctx.flow.design} · ${parts.join(" · ")}`;
  const acts = el("div", "pu-acts");
  const preview = ctx.button("Pratinjau di browser", () => { if (ctx.doc) ctx.preview(ctx.doc); });
  preview.disabled ||= !ctx.doc;
  acts.append(preview, ctx.button("Buka di Kanvas", () => ctx.openDesign(ctx.flow.design), true));
  banner.append(big, text, acts);
  return banner;
}

export function uiGallery(ctx: UiCtx): HTMLElement {
  const screens = screensOf(ctx.doc);
  const phones = screens.filter(isPhone).length;
  const seg = el("div", "pu-seg");
  seg.setAttribute("role", "tablist");
  for (const [key, label, n] of [["all", "Semua", screens.length], ["desk", "Desktop", screens.length - phones], ["phone", "HP", phones]] as const) {
    const b = el("button", ctx.filter === key ? "on" : "", `${label} ${n}`);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(ctx.filter === key));
    b.addEventListener("click", () => ctx.setFilter(key));
    seg.append(b);
  }
  const { box, body } = panel("Layar", seg);
  if (!ctx.doc) {
    body.append(el("p", "sp-dim", "Memuat layar…"));
    return box;
  }
  const doc = ctx.doc;
  loadFonts(fontsUsed(doc));
  const shown = screens.filter((s) => ctx.filter === "all" || (ctx.filter === "phone") === isPhone(s));
  if (!shown.length) {
    body.append(el("p", "sp-dim", ctx.filter === "phone" ? "Belum ada layar HP." : "Belum ada layar desktop."));
    return box;
  }
  const gal = el("div", "pu-gal");
  const flows = ctx.flow.flows ?? [];
  for (const s of shown) {
    const card = el("button", "pu-card");
    card.type = "button";
    card.title = `Buka ${s.name} di Kanvas`;
    card.addEventListener("click", () => ctx.openDesign(ctx.flow.design));
    const th = el("div", "pu-th");
    th.append(thumb(doc, s));
    const meta = el("div", "pu-meta");
    const row = el("div", "pu-meta-row");
    row.append(el("span", "", `${Math.round(s.w)} × ${Math.round(s.h)}`));
    for (const code of flowsOf(doc, s, flows)) row.append(el("span", "pu-tag", code));
    const notes = (doc.comments ?? []).filter((c) => c.screen === s.id && !c.done).length;
    if (notes) row.append(pill(`${notes} catatan`, "warn"));
    const state = s.intent?.state;
    if (state) row.append(pill(state, state === "error" ? "warn" : "off"));
    const title = el("b", "no-i18n", s.name);
    title.title = s.name;
    meta.append(title, row);
    card.append(th, meta);
    gal.append(card);
  }
  body.append(gal);
  return box;
}

const BOX_W = 196;
const BOX_H = 116;

/** A screen drawn small: its own page, in a shadow root so its styles stay in it. */
function thumb(doc: DrawDoc, s: DrawNode): HTMLElement {
  const scale = Math.min(BOX_W / s.w, BOX_H / s.h);
  const frame = el("div", `pu-shot${isPhone(s) ? " phone" : ""}`);
  frame.style.width = `${Math.round(s.w * scale)}px`;
  frame.style.height = `${Math.round(s.h * scale)}px`;
  const host = el("div", "pu-shot-in");
  host.style.width = `${s.w}px`;
  host.style.height = `${s.h}px`;
  host.style.transform = `scale(${scale})`;
  const root = host.attachShadow({ mode: "open" });
  const page = new DOMParser().parseFromString(toScreenPage(doc, s), "text/html");
  page.querySelectorAll("script").forEach((n) => n.remove());
  for (const node of page.body.querySelectorAll("*")) {
    for (const a of [...node.attributes]) if (a.name.startsWith("on")) node.removeAttribute(a.name);
  }
  const style = document.createElement("style");
  style.textContent = [...page.querySelectorAll("style")].map((n) => n.textContent ?? "").join("\n")
    .replace(/:root/g, ":host")
    .replace("html,body{margin:0}body{", ".pu-page{margin:0;overflow:hidden;");
  const body = document.createElement("div");
  body.className = "pu-page";
  body.append(...[...page.body.childNodes].map((n) => document.importNode(n, true)));
  root.append(style, body);
  frame.append(host);
  return frame;
}

export function uiCoverage(ctx: UiCtx): HTMLElement {
  const { box, body } = panel("Cakupan alur");
  const screens = screensOf(ctx.doc);
  const list = el("div", "pu-cov");
  for (const f of ctx.flow.flows ?? []) {
    const n = ctx.doc ? screens.filter((s) => flowsOf(ctx.doc!, s, [f]).length).length : 0;
    const row = el("div");
    const text = el("span", "pu-cov-text");
    text.append(el("b", "", `${f.code} · ${f.name}`));
    if (!n) text.append(el("p", "", "Belum ada layar yang nama, tujuan atau section-nya menyebut alur ini."));
    row.append(el("span", `pu-ic ${n ? "ok" : "warn"}`, n ? "✓" : "!"), text, el("span", "pu-tag", String(n)));
    list.append(row);
  }
  body.append(list);
  return box;
}
