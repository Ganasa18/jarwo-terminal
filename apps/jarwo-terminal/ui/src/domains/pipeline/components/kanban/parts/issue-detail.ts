// One issue, in the card's drawer: what it asks for, what its agents wrote,
// its time, tests and tokens, and a move by hand. And the owner's gate: why a
// card waits, the last report, approve or send back with what to change.
import { el } from "@shared/helpers/dom";
import type { CardAsk } from "@shared/api/package-types";
import type { CardStatus, FlowCard } from "@shared/api/types";
import { versionName } from "../../../model/versions";
import { waitReason } from "../../../model/wait-reason";
import { dependents, LANES, locked, type KanbanCtx } from "../context";
import { moveCard } from "./card";
import { metricBox, tokenBox } from "./metrics";
import { testBox } from "./test-box";
import { dropdown } from "./toolbar";

function list(title: string, items: string[], raw = false): HTMLElement {
  const box = el("section");
  const entries = el("ul", "flow-notes");
  entries.append(...items.map((item) => el("li", raw ? "no-i18n" : "", item)));
  box.append(el("h4", "", title), entries);
  return box;
}

const ASKED = { owner: "Diminta kamu", reviewer: "Dari reviewer", qa: "Dari QA" };

/** What the work is judged by: the generator's criteria, and what revisions changed in them. */
function criteria(card: FlowCard): HTMLElement[] {
  const asked = card.asked ?? [];
  const line = (text: string, ask?: CardAsk): HTMLElement => {
    const item = el("li");
    item.append(el("span", "no-i18n", text));
    for (const i of ask?.replaces ?? []) if (card.criteria[i]) item.append(el("s", "sp-dim no-i18n", card.criteria[i]));
    if (ask) item.append(el("span", "flow-asked", `${ASKED[ask.by]} di revisi ${ask.round}`));
    return item;
  };
  const section = (title: string, lines: HTMLElement[]): HTMLElement => {
    const box = list(title, []);
    box.querySelector("ul")!.append(...lines);
    return box;
  };
  const own = card.criteria.filter((_, i) => !asked.some((a) => a.replaces?.includes(i))).map((text) => line(text));
  const mine = asked.filter((a) => a.by === "owner").map((a) => line(a.text, a));
  const found = asked.filter((a) => a.by !== "owner").map((a) => line(a.text, a));
  return [
    ...(own.length + mine.length ? [section("Kriteria penerimaan", [...own, ...mine])] : []),
    ...(found.length ? [section("Diperbaiki saat revisi", found)] : []),
  ];
}

/** Why the card waits for the owner, and what to check. */
export function whyBox(card: FlowCard): HTMLElement[] {
  const why = waitReason(card);
  if (!why) return [];
  const blocked = card.status === "terblokir";
  const box = el("section", `flow-why${blocked ? " err" : ""}`);
  box.append(el("h4", "", blocked ? "Kenapa butuh kamu" : "Kenapa menunggu kamu"), el("p", "", why.what));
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
export function revision(ctx: KanbanCtx, card: FlowCard, label: string): HTMLElement[] {
  const { ui } = ctx;
  if (!ui.revising) return [];
  const note = el("textarea", "vin sp-desc");
  note.placeholder = "Apa yang perlu diubah?";
  note.setAttribute("aria-label", note.placeholder);
  note.value = ui.revision;
  note.addEventListener("input", () => { ui.revision = note.value; send.disabled = !note.value.trim(); });
  const send = ctx.button(label, () => void ctx.run(() => ctx.store.backend.flowCardRevise(ctx.root, ctx.name, card.id, ui.revision, ui.from)).then((ok) => {
    if (ok) Object.assign(ui, { revising: false, revision: "", from: null });
  }), true);
  send.disabled = !ui.revision.trim();
  window.setTimeout(() => note.focus());
  return [...(ui.from == null ? [] : [el("p", "sp-dim", `Lanjut dari ${versionName(ui.from).toLowerCase()}`)]), note, send];
}

/** What the owner reads before they decide: the last report, and what goes on after it. */
export function reviewText(ctx: KanbanCtx, card: FlowCard): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (card.reviewer) out.push(el("p", "sp-dim", "AI reviewer sedang memeriksa. Kamu tetap bisa menyetujui atau meminta revisi sendiri."));
  const report = card.notes.filter((n) => !/^(Pemilik|Dijalankan) /.test(n)).at(-1);
  if (report) {
    const said = el("section");
    said.append(el("h4", "", "Laporan terakhir"), el("p", "flow-report", report));
    out.push(said);
  }
  const next = dependents(ctx, card).filter((c) => c.deps.every((d) => d === card.id || ctx.flow.pipeline.cards.some((x) => x.id === d && x.status === "selesai")));
  if (next.length) out.push(el("p", "sp-dim", `Setelah disetujui: ${next.map((c) => c.id).join(", ")} jalan otomatis.`));
  return out;
}

/** Why it is tested in a VM, or went to Done without one (qa_flow.rs). */
export function qaBox(ctx: KanbanCtx, card: FlowCard): HTMLElement[] {
  const why = card.notes.filter((n) => /^(QA di VM|Tanpa VM QA): /.test(n)).at(-1);
  if (!why || (card.status !== "qa" && card.status !== "selesai")) return [];
  const box = el("section", "flow-qa-why");
  box.append(el("h4", "", card.status === "qa" ? (card.tester ? "Dites di VM" : "Antre QA") : "Selesai"), el("p", "flow-report no-i18n", why.replace(/^(QA di VM|Tanpa VM QA): /, "")));
  if (card.tester && ctx.store.session(card.tester)) box.append(ctx.button("Buka di QA", () => ctx.openQa(card.tester!, card.vm ?? "")));
  return [box];
}

export function issueDetail(ctx: KanbanCtx, card: FlowCard): HTMLElement[] {
  // The description is the agent's words: never translated.
  const about = el("section");
  about.append(card.body ? el("p", "no-i18n", card.body) : el("p", "sp-dim", "Deskripsi kosong"));
  if (card.deps.length) about.append(el("p", "sp-dim", `Dependensi · ${card.deps.join(", ")}`));
  const out: HTMLElement[] = [about];
  out.push(...criteria(card));
  if (card.files?.length) out.push(list("File yang diubah", card.files, true));
  if (card.notes.length) out.push(list("Aktivitas tugas", card.notes));
  out.push(...metricBox(ctx, card), ...testBox(ctx, card), ...tokenBox(ctx, card));
  const status = dropdown(LANES, card.status);
  status.setAttribute("aria-label", "Status");
  status.dataset.i18nCtx = "papan";
  const move = ctx.button("Pindahkan tugas", () => moveCard(ctx, card, status.value as CardStatus));
  status.disabled ||= locked(card);
  move.disabled ||= locked(card);
  const row = el("div", "flow-move");
  row.append(ctx.field("Status", status), move);
  out.push(row);
  return out;
}
