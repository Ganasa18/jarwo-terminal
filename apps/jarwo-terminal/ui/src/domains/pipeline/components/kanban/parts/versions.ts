// The card's versions in its drawer: which one is used and why, what a version
// changed, and the end result of a finished card with what stayed open. The
// choice is made in Review; a finished card only tells what was used.
import { parseDiff } from "@domains/workspace";
import { el } from "@shared/helpers/dom";
import type { FlowCard } from "@shared/api/types";
import type { Unit } from "../../../model/packages";
import { bestVersion, metText, openOf, several, useVersion, versionName, versioned, type Open } from "../../../model/versions";
import type { KanbanCtx } from "../context";
import { link } from "./toolbar";

/** Lines of a diff that are drawn at once. */
const LINES = 3000;

function section(title: string, ...body: HTMLElement[]): HTMLElement {
  const box = el("section");
  box.append(el("h4", "", title), ...body);
  return box;
}

const gate = (card: FlowCard) => card.status === "review" || card.status === "terblokir";

/** The owner decides on this card, among versions. */
export const choosing = (u: Unit): boolean => u.status === "review" && !u.lead.reviewer && !u.lead.ai_waiting && several(u.lead);

/** The version in use, or the one to use; -1 while the work or its review still goes on. */
function marked(u: Unit, card: FlowCard): number {
  if (card.used == null && !card.settled && (u.status === "dikerjakan" || card.reviewer || card.ai_waiting)) return -1;
  return bestVersion(card);
}

export const useIt = (ctx: KanbanCtx, card: FlowCard, i: number) => () =>
  void ctx.run(() => ctx.store.backend.flowCardUse(ctx.root, ctx.name, card.id, i));

async function readDiff(ctx: KanbanCtx, card: FlowCard, i: number): Promise<void> {
  const { ui } = ctx;
  const shown = { id: card.id, version: i, text: "", cut: false, error: "", loading: true };
  ui.diff = shown;
  ctx.redraw();
  try {
    Object.assign(shown, await ctx.store.backend.flowVersionDiff(ctx.root, ctx.name, card.id, i));
  } catch (e) {
    shown.error = String(e instanceof Error ? e.message : e);
  }
  shown.loading = false;
  if (ui.diff === shown) ctx.redraw();
}

function versionRow(ctx: KanbanCtx, card: FlowCard, i: number, best: number): HTMLElement {
  const { ui } = ctx;
  const v = card.versions![i];
  const open = ui.version === i;
  const row = el("div", `flow-version${i === best ? " used" : open ? " open" : ""}`);
  const head = ctx.button("", () => { ui.version = open ? -1 : i; ctx.redraw(); });
  head.setAttribute("aria-expanded", String(open));
  const said = v.tests === "failed" ? "Tes gagal" : metText(v);
  const tag = i !== best ? "" : card.used != null ? "dipakai" : card.settled ? "dipilih" : card.pick == null ? "paling lengkap" : "saran reviewer";
  const count = el("small");
  if (said) count.append(el("span", "", said));
  if (said && tag) count.append(", ");
  if (tag) count.append(el("span", "", tag));
  head.append(el("i", "no-i18n", i === best ? "✓" : ""), el("b", "", versionName(i)), count);
  const about = v.open.length ? v.open.join(" ") : v.text;
  if (about) head.append(el("p", "no-i18n", about));
  row.append(head);
  if (open) {
    const acts = el("div", "flow-version-acts");
    if (gate(card) && v.tests !== "failed") acts.append(ctx.button(useVersion(i), useIt(ctx, card, i)));
    acts.append(link(ctx, "Lihat perubahan", () => void readDiff(ctx, card, i)));
    if (gate(card)) acts.append(link(ctx, "Minta revisi dari sini", () => { Object.assign(ui, { revising: true, from: i }); ctx.redraw(); }));
    row.append(acts);
  }
  return row;
}

/** The results so far, the one used, and why. */
export function versionList(ctx: KanbanCtx, u: Unit): HTMLElement[] {
  const card = versioned(u);
  const list = card.versions ?? [];
  if (u.status === "selesai") return endResult(ctx, u, card);
  if (!list.length || (list.length < 2 && u.status !== "dikerjakan")) return [];
  const best = marked(u, card);
  const rows = el("div", "flow-versions");
  rows.append(...list.map((_, i) => versionRow(ctx, card, i, best)));
  const box = section("Versi", rows);
  box.dataset.i18nCtx = "versi";
  const out = [box];
  if (best >= 0 && card.pick_why) out.push(section("Alasan reviewer", el("p", "no-i18n", card.pick_why)));
  if (card.settled && best >= 0) {
    out.push(section("Setelah ini", el("p", "", `${versionName(best)} digabung${ctx.orchestration?.qa.enabled ? ", lalu dites QA" : " dan kartu masuk Selesai"}.`)));
  }
  return out;
}

function endResult(ctx: KanbanCtx, u: Unit, card: FlowCard): HTMLElement[] {
  const out: HTMLElement[] = [];
  const v = card.used == null ? undefined : card.versions?.[card.used];
  if (v && several(card)) {
    const line = el("p");
    line.append(el("span", "", versionName(card.used!)));
    const met = metText(v);
    if (met) line.append(", ", el("span", "", met));
    line.append(". ");
    if (v.tests === "passed") line.append(el("span", "", "Semua tes lulus."));
    out.push(section("Hasil akhir", line));
    if (card.pick_why && card.used === card.pick) out.push(section("Alasan reviewer", el("p", "no-i18n", card.pick_why)));
  }
  const open = openOf(u);
  if (open.length) out.push(section("Yang masih kurang", ...open.map((x) => leftLine(ctx, x))));
  return out;
}

export const makeTask = (ctx: KanbanCtx, x: Open) => () =>
  void ctx.run(() => ctx.store.backend.flowLeft(ctx.root, ctx.name, "task", x.id, x.at));

function leftLine(ctx: KanbanCtx, x: Open): HTMLElement {
  const box = el("div", "flow-left");
  box.append(el("p", "", x.text), x.task ? el("small", "sp-dim", "Sudah dijadikan tugas") : link(ctx, "Jadikan tugas", makeTask(ctx, x)));
  return box;
}

/** What a version changed, file by file, in the drawer. */
export function diffPage(ctx: KanbanCtx): HTMLElement[] {
  const d = ctx.ui.diff!;
  if (d.loading) return [el("p", "sp-dim", "Memuat perubahan…")];
  if (d.error) return [el("p", "c-err", d.error)];
  const files = d.text.split(/^(?=diff --git )/m).filter((f) => f.startsWith("diff --git "));
  if (!files.length) return [el("p", "sp-dim", "Versi ini tidak mengubah file.")];
  const out: HTMLElement[] = [];
  let room = LINES;
  for (const text of files) {
    if (room <= 0) break;
    const file = parseDiff(text);
    const path = /^(?:\+\+\+ b|--- a)\/(.+)$/m.exec(text.replace(/^--- \/dev\/null$/m, ""))?.[1] ?? /^diff --git a\/(.+) b\//.exec(text)?.[1] ?? "";
    const name = /^\+\+\+ b\/(.+)$/m.exec(text)?.[1] ?? path;
    const box = el("section", "flow-diff");
    const head = el("h4", "no-i18n");
    head.append(el("code", "", name.trim()), el("span", "c-ok", `+${file.add}`), el("span", "c-err", `−${file.del}`));
    const body = el("div", "no-i18n");
    let last = 0;
    for (const l of file.lines.slice(0, room)) {
      const at = l.new || l.old;
      if (l.kind === "same" && last && at > last + 1) body.append(el("div", "gap", "⋯"));
      body.append(el("div", l.kind, `${l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "} ${l.text}`));
      if (l.new) last = l.new;
    }
    room -= file.lines.length;
    box.append(head, body);
    if (file.note) box.append(el("p", "sp-dim", "File ini bukan teks."));
    out.push(box);
  }
  if (room <= 0 || d.cut) out.push(el("p", "sp-dim", "Perubahannya terlalu panjang, sisanya tidak ditampilkan. Buka di halaman Git."));
  return out;
}
