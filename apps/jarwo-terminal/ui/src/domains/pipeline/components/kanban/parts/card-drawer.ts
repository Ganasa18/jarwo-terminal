// The picked card, over the right of the page: how far it is, the issues in it,
// who works on it, what runs once at its end and why it is one card. When it
// waits for the owner: why, the report, approve or send back. An issue opens
// in the same place (parts/issue-detail.ts).
import { el } from "@shared/helpers/dom";
import type { FlowCard } from "@shared/api/types";
import { cardMetric, spoken } from "../../../model/metrics";
import { mergeable, note, people, runOf, sharedFiles, unitOf, worked, type Role, type Unit } from "../../../model/packages";
import { movedBecause } from "../../../model/stuck";
import { modelName } from "../../../model/model-name";
import { bestVersion, useVersion, versionName } from "../../../model/versions";
import { DRAWER, type KanbanCtx } from "../context";
import { mark, moveCard, noteLine } from "./card";
import { issueDetail, qaBox, reviewText, revision, whyBox } from "./issue-detail";
import { link } from "./toolbar";
import { choosing, diffPage, useIt, versionList } from "./versions";
import { modelLine, runName } from "./who";

const FILES = 8;

function section(title: string, ...body: HTMLElement[]): HTMLElement {
  const box = el("section");
  box.append(el("h4", "", title), ...body);
  return box;
}

/** "Sedang dikerjakan, 2 dari 4" and a segment per issue. */
function progress(ctx: KanbanCtx, u: Unit): HTMLElement[] {
  const { lead, cards } = u;
  const waits = note(ctx.flow, u);
  const said = u.status === "dikerjakan" && lead.session ? ["Sedang dikerjakan", "c-busy"]
    : u.status === "review" && lead.reviewer ? ["AI sedang memeriksa", "c-rev"]
    : choosing(u) ? ["Kamu yang memutuskan", "c-ask"]
    : u.status === "qa" && lead.tester ? ["Dites di VM", "c-rev"]
    : u.status === "selesai" ? ["Selesai", "c-ok"]
    : waits ? null : ["Siap dikerjakan", ""];
  const line = el("div", `flow-state ${said?.[1] ?? ""}`);
  if (said) line.append(el("span", "", said[0]));
  if (said && cards.length > 1 && u.status === "dikerjakan") line.append(", ", el("span", "", `${cards.indexOf(lead) + 1} dari ${cards.length}`));
  const out: HTMLElement[] = [];
  if (said) out.push(line);
  // What it waits for in full is in whyBox.
  if (waits && !choosing(u)) out.push(noteLine({ ...waits, why: whyBox(lead).length ? undefined : waits.why }));
  if (cards.length > 1) {
    const bar = el("div", "flow-parts");
    for (const card of cards) bar.append(el("i", worked(card) ? "ok" : card === lead && card.session ? "on" : ""));
    out.push(bar);
  }
  return out;
}

/** The issues in the card: who did each and how long it took; one not begun can be taken out. */
function inside(ctx: KanbanCtx, u: Unit): HTMLElement {
  const { store, ui } = ctx;
  const list = el("div", "flow-inside");
  for (const card of u.cards) {
    const on = card === u.lead && u.status === "dikerjakan" && Boolean(card.session);
    const row = el("div", on ? "on" : "");
    const open = ctx.button("", () => { ui.issue = card.id; ctx.redraw(); });
    open.classList.add("flow-inside-open");
    const run = runOf(card, "worker", (id) => store.session(id));
    const code = run ? `${card.id}, ${runName(store, run)}${run.effort ? ` ${run.effort}` : ""}` : card.id;
    open.append(el("span", "no-i18n", card.title), el("code", "no-i18n", code));
    row.append(mark(card), open);
    const spent = cardMetric(card, ctx.flow.issue_metrics).ms?.work ?? 0;
    if (on) row.append(el("small", "", "sekarang"));
    else if (card.status === "backlog" && !card.work_attempts) row.append(link(ctx, "Keluarkan", () => void ctx.run(() => store.backend.flowCardGroup(ctx.root, ctx.name, "alone", card.id))));
    else if (spent && worked(card)) row.append(el("small", "", spoken(spent)));
    list.append(row);
  }
  return section("Isi kartu", list);
}

const ROLES: Record<Role, string> = { worker: "Dikerjakan", review: "Direview", qa: "QA" };

function models(ctx: KanbanCtx, u: Unit): HTMLElement[] {
  const { store } = ctx;
  const runs = people(ctx.flow, u, (id) => store.session(id));
  if (!runs.length) return [];
  const table = el("div", "flow-models");
  table.dataset.i18nCtx = "model";
  for (const run of runs) table.append(el("small", "", ROLES[run.role]), modelLine(store, run));
  const out = section("Model", table);
  const last = runs.filter((r) => r.after && r.from).sort((a, b) => b.at - a.at)[0];
  if (last) {
    const from = store.agent(last.from)?.name ?? modelName(last.from);
    const line = el("small", "flow-moved");
    line.append(el("span", "", "Pindah dari"), " ", el("span", "no-i18n", from), " ", el("span", "", movedBecause(last.after)));
    out.append(line);
  }
  return [out];
}

/** Tests, review and QA run once, after the last issue. */
function once(ctx: KanbanCtx): HTMLElement {
  const o = ctx.orchestration;
  const review = o?.after_done === "ai" ? "review AI" : o?.after_done === "review" ? "review kamu" : "";
  const steps = [review, o?.qa.enabled ? "QA" : ""].filter(Boolean);
  const text = !steps.length ? "Tes lengkap" : steps.length === 1 ? `Tes lengkap, lalu ${steps[0]}` : `Tes lengkap, ${steps[0]}, lalu ${steps[1]}`;
  return section("Sekali saja, setelah issue terakhir", el("p", "", text));
}

function files(u: Unit): HTMLElement[] {
  const shared = sharedFiles(u.cards);
  const all = shared.length ? shared : [...new Set(u.cards.flatMap((c) => c.files ?? []))];
  if (!all.length) return [];
  const box = section(shared.length ? "Digabung karena mengubah file yang sama" : "File yang diubah");
  for (const file of all.slice(0, FILES)) box.append(el("code", "flow-path no-i18n", file));
  if (all.length > FILES) box.append(el("small", "", `${all.length - FILES} file lagi`));
  return [box];
}

/** Which card to merge it with. */
function mergeList(ctx: KanbanCtx, u: Unit, others: Unit[]): HTMLElement {
  const list = el("div", "flow-merge-with");
  for (const other of others) {
    const pick = ctx.button("", () => {
      ctx.ui.merging = false;
      void ctx.run(() => ctx.store.backend.flowCardGroup(ctx.root, ctx.name, "merge", u.lead.id, other.lead.id));
    });
    pick.append(el("span", "no-i18n", other.name), other.cards.length > 1 ? el("small", "", `${other.cards.length} issue`) : el("small", "no-i18n", other.lead.id));
    list.append(pick);
  }
  return section("Gabungkan dengan", list);
}

function foot(ctx: KanbanCtx, u: Unit): HTMLElement {
  const { ui, store } = ctx;
  const { lead } = u;
  const row = el("div", "flow-drawer-foot");
  const session = [lead.session, lead.tester, lead.reviewer].find((id) => id && store.session(id));
  const gate = u.status === "review" || u.status === "terblokir";
  const best = choosing(u) ? bestVersion(lead) : -1;
  if (best >= 0 && !ui.revising) row.append(ctx.button(useVersion(best), useIt(ctx, lead, best), true));
  else if (u.status === "review" && !ui.revising) {
    row.append(ctx.button("Setujui", () => moveCard(ctx, lead, "selesai"), true), ctx.button("Minta revisi", () => { ui.revising = true; ctx.redraw(); }));
  }
  if (u.status === "terblokir" && !ui.revising) row.append(ctx.button("Jalankan lagi dengan catatan", () => { ui.revising = true; ctx.redraw(); }, true));
  if (session) row.append(gate ? link(ctx, "Buka sesi agen", () => ctx.openSession(session)) : ctx.button("Buka sesi agen", () => ctx.openSession(session), true));
  if (u.status === "review" && lead.reviewer && lead.reviewer !== session && store.session(lead.reviewer)) row.append(link(ctx, "Buka sesi reviewer", () => ctx.openSession(lead.reviewer!)));
  if (lead.group === "sendiri" && lead.status === "backlog" && lead.module) row.append(link(ctx, "Gabungkan lagi", () => void ctx.run(() => store.backend.flowCardGroup(ctx.root, ctx.name, "restore", lead.id))));
  if (mergeable(ctx.flow, u).length) row.append(link(ctx, "Gabungkan dengan kartu lain", () => { ui.merging = !ui.merging; ctx.redraw(); }));
  return row;
}

export function cardDrawer(ctx: KanbanCtx, card: FlowCard): HTMLElement {
  const { ui, flow } = ctx;
  const u = unitOf(flow, card.id)!;
  const { lead } = u;
  const many = u.cards.length > 1;
  const issue = many ? u.cards.find((c) => c.id === ui.issue) : undefined;
  const box = el("aside", "flow-drawer");
  const top = el("header", "flow-drawer-h");
  const line = el("div");
  const close = link(ctx, "×", () => { Object.assign(ui, { selected: "", ...DRAWER }); ctx.redraw(); });
  close.classList.add("flow-close", "no-i18n");
  close.setAttribute("aria-label", "Tutup detail");
  line.append(el("h3", "no-i18n", issue?.title ?? u.name), close);
  box.append(top);
  if (issue) {
    const back = link(ctx, "", () => { ui.issue = ""; ctx.redraw(); });
    back.append("‹ ", el("span", "no-i18n", u.name));
    top.append(back, line, el("small", "no-i18n", issue.id));
    box.append(...issueDetail(ctx, issue));
    return box;
  }
  if (ui.diff) {
    const back = link(ctx, "", () => { ui.diff = null; ctx.redraw(); });
    back.append("‹ ", el("span", "no-i18n", u.name));
    line.replaceChildren(el("h3", "", versionName(ui.diff.version)), close);
    top.append(back, line);
    box.classList.add("wide");
    box.append(...diffPage(ctx));
    return box;
  }
  top.append(line);
  if (!many) top.append(el("small", "no-i18n", lead.id));
  top.append(...progress(ctx, u));
  box.append(...whyBox(lead), ...versionList(ctx, u));
  if (u.status === "review") box.append(...reviewText(ctx, lead));
  box.append(...revision(ctx, lead, u.status === "review" ? "Kirim revisi" : "Jalankan lagi"), ...qaBox(ctx, lead));
  if (many) box.append(inside(ctx, u));
  box.append(...models(ctx, u));
  if (many && u.status !== "selesai") box.append(once(ctx));
  if (many) box.append(...files(u));
  const others = ui.merging ? mergeable(flow, u) : [];
  if (others.length) box.append(mergeList(ctx, u, others));
  if (!many) box.append(...issueDetail(ctx, lead));
  const actions = foot(ctx, u);
  if (actions.childElementCount) box.append(actions);
  return box;
}
