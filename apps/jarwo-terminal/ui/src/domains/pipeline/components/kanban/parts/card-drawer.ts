// The picked card beside the board. In Review it is the owner's gate: the
// agent's report, what it touched, the criteria, approve (the cards waiting
// for it run) or send it back with what to change. Blocked: run it again with
// a note. Otherwise: its details and a move.
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import type { CardStatus, FlowCard } from "@shared/api/types";
import { waitReason } from "../../../model/wait-reason";
import { goesWith } from "../../../model/packages";
import { dependents, LANES, locked, type KanbanCtx } from "../context";
import { moveCard } from "./card";
import { metricBox, tokenBox } from "./metrics";
import { testBox } from "./test-box";
import { dropdown } from "./toolbar";

function list(title: string, items: string[], raw = false): HTMLElement {
  const box = el("div", "flow-stack");
  const entries = el("ul", "flow-notes");
  entries.append(...items.map((item) => el("li", raw ? "no-i18n" : "", item)));
  box.append(el("b", "", title), entries);
  return box;
}

function fact(label: string, value: string, tone = ""): HTMLElement {
  const box = el("div");
  box.append(el("small", "", label), el("b", tone, value));
  return box;
}

/** Why the card waits for the owner, and what to check. */
function whyBox(card: FlowCard): HTMLElement[] {
  const why = waitReason(card);
  if (!why) return [];
  const blocked = card.status === "terblokir";
  const box = el("div", `flow-why${blocked ? " err" : ""}`);
  box.append(el("b", "", blocked ? "Kenapa butuh kamu" : "Kenapa menunggu kamu"), el("p", "", why.what));
  if (why.file) {
    const file = el("code", "no-i18n");
    // A long path breaks after a slash, not inside a name.
    for (const part of why.file.split(/(?<=\/)/)) file.append(part, el("wbr"));
    box.append(file);
  }
  box.append(el("p", "", why.todo));
  return [box];
}

/** What to change, then send: to the card's agent (or a new session when it ended). */
function revision(ctx: KanbanCtx, card: FlowCard, label: string): HTMLElement[] {
  const { ui } = ctx;
  if (!ui.revising) return [];
  const note = el("textarea", "vin sp-desc");
  note.placeholder = "Apa yang perlu diubah?";
  note.setAttribute("aria-label", note.placeholder);
  note.value = ui.revision;
  note.addEventListener("input", () => { ui.revision = note.value; send.disabled = !note.value.trim(); });
  const send = ctx.button(label, () => void ctx.run(() => ctx.store.backend.flowCardRevise(ctx.root, ctx.name, card.id, ui.revision)).then((ok) => {
    if (ok) Object.assign(ui, { revising: false, revision: "" });
  }), true);
  send.disabled = !ui.revision.trim();
  window.setTimeout(() => note.focus());
  return [note, send];
}

function reviewGate(ctx: KanbanCtx, card: FlowCard): HTMLElement[] {
  const { ui, store } = ctx;
  const out: HTMLElement[] = [];
  const report = card.notes.filter((n) => !/^(Pemilik|Dijalankan) /.test(n)).at(-1);
  if (card.reviewer) out.push(el("p", "flow-lock-note", "AI reviewer sedang memeriksa. Kamu tetap bisa menyetujui atau meminta revisi sendiri."));
  if (report) {
    const said = el("div", "flow-stack");
    said.append(el("b", "", "Laporan terakhir"), el("p", "flow-report", report));
    out.push(said);
  }
  const facts = el("div", "flow-facts");
  const worker = card.session ? store.session(card.session) : undefined;
  if (worker) facts.append(fact("Agen", store.agent(worker.agent)?.name ?? worker.agent));
  if (ctx.orchestration?.branch_per_issue) facts.append(fact("Branch", `issue/${card.id}`));
  facts.append(fact("Revisi", `${card.revisions ?? 0} dari 2`), fact("Tes", ctx.orchestration?.tests_required ? "wajib, lihat laporan" : "tidak diwajibkan"));
  out.push(facts);
  if (card.criteria.length) out.push(list(`Kriteria penerimaan · ${card.criteria.length}`, card.criteria));
  const next = dependents(ctx, card).filter((c) => c.deps.every((d) => d === card.id || ctx.flow.pipeline.cards.some((x) => x.id === d && x.status === "selesai")));
  if (next.length) out.push(el("p", "sp-dim", `Setelah disetujui: ${next.map((c) => c.id).join(", ")} jalan otomatis.`));
  out.push(...revision(ctx, card, "Kirim revisi"));
  const actions = el("div", "flow-actions flow-gate");
  if (card.session && store.session(card.session)) actions.append(ctx.button("Buka sesi", () => ctx.openSession(card.session)));
  if (card.reviewer && store.session(card.reviewer)) actions.append(ctx.button("Buka sesi reviewer", () => ctx.openSession(card.reviewer!)));
  const last = goesWith(card, ctx.flow.pipeline.cards);
  if (last) {
    // Decided on the package's last card (domains/pipeline/chain.rs).
    out.push(el("p", "flow-lock-note", `Satu review untuk seluruh paket: putuskan di ${last.id}.`));
    if (actions.childElementCount) out.push(actions);
    return out;
  }
  if (!ui.revising) actions.append(ctx.button("Minta revisi", () => { ui.revising = true; ctx.redraw(); }));
  const approve = ctx.button("Setujui", () => moveCard(ctx, card, "selesai"), true);
  approve.classList.add("ok");
  actions.append(approve);
  out.push(actions);
  return out;
}

function details(ctx: KanbanCtx, card: FlowCard): HTMLElement[] {
  const { ui } = ctx;
  // The description is the agent's words: never translated.
  const out: HTMLElement[] = [card.body ? el("p", "sp-dim no-i18n", card.body) : el("p", "sp-dim", "Deskripsi kosong"), el("p", "sp-dim", `Dependensi · ${card.deps.join(", ") || "Tidak ada"}`)];
  if (card.module) out.push(el("p", "sp-dim", `Modul · ${card.module}`));
  if (card.files?.length) out.push(list("File yang diubah", card.files, true));
  if (locked(card)) out.unshift(el("p", "flow-lock-note", "Terkunci · menunggu laporan agen. Menjeda antrean tetap membiarkan tugas ini selesai."));
  // Why it is tested in a VM, or went to Done without one (qa_flow.rs).
  const qaWhy = card.notes.filter((n) => /^(QA di VM|Tanpa VM QA): /.test(n)).at(-1);
  if (qaWhy && (card.status === "qa" || card.status === "selesai")) {
    const why = el("div", "flow-report flow-qa-why");
    why.append(el("b", "", card.status === "qa" ? (card.tester ? "Dites di VM" : "Antre QA") : "Selesai"), el("p", "no-i18n", qaWhy.replace(/^(QA di VM|Tanpa VM QA): /, "")));
    if (card.tester && ctx.store.session(card.tester)) why.append(ctx.button("Buka di QA", () => ctx.openQa(card.tester!, card.vm ?? "")));
    out.unshift(why);
  }
  if (card.criteria.length) out.push(list("Kriteria penerimaan", card.criteria));
  if (card.notes.length) out.push(list("Aktivitas tugas", card.notes));
  if (card.status === "terblokir") {
    out.push(...revision(ctx, card, "Jalankan lagi"));
    if (!ui.revising) out.push(ctx.button("Jalankan lagi dengan catatan", () => { ui.revising = true; ctx.redraw(); }, true));
  }
  const status = dropdown(LANES, card.status);
  status.setAttribute("aria-label", "Status");
  const move = ctx.button("Pindahkan tugas", () => moveCard(ctx, card, status.value as CardStatus));
  status.disabled ||= locked(card);
  move.disabled ||= locked(card);
  out.push(ctx.field("Status", status), move);
  if (card.session && ctx.store.session(card.session)) out.push(ctx.button("Buka sesi tugas", () => ctx.openSession(card.session)));
  return out;
}

export function cardDrawer(ctx: KanbanCtx, card: FlowCard): HTMLElement {
  const { ui } = ctx;
  const box = el("aside", "flow-board-aside flow-drawer");
  const head = el("div", "flow-line");
  const tag = el("div", "flow-line");
  tag.append(pill(card.priority, card.priority === "P0" || card.priority === "P1" ? "warn" : "off"), el("span", "flow-code", card.id));
  if (card.status === "review") tag.append(pill("review", "info"));
  const close = ctx.button("Tutup detail", () => {
    Object.assign(ui, { selected: "", revising: false, revision: "" });
    ctx.redraw();
  });
  close.classList.add("ghost");
  head.append(tag, close);
  const title = el("h3", "no-i18n", card.title);
  const reviewing = card.status === "review";
  box.append(head, title, ...whyBox(card), ...metricBox(ctx, card), ...testBox(ctx, card), ...tokenBox(ctx, card), ...(reviewing ? reviewGate(ctx, card) : details(ctx, card)));
  box.classList.add("flow-task-detail");
  return box;
}
