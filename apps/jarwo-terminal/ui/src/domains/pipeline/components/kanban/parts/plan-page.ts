// "14 issue kecil menjadi 5 kartu": how the issues the generator just wrote are
// merged, before any of them starts. The owner may split a card, choose the
// size of all, or have the work divided again. It holds nothing up: once a
// card runs, the board takes its place (domains/pipeline/grouping.rs, plan).
import { DEFAULT_ORCHESTRATION } from "@domains/orchestration";
import { el } from "@shared/helpers/dom";
import { units, type Unit } from "../../../model/packages";
import type { KanbanCtx } from "../context";
import { link, tabs } from "./toolbar";

function row(ctx: KanbanCtx, u: Unit): HTMLElement {
  const { backend } = ctx.store;
  const { lead, cards } = u;
  const group = (action: "split" | "restore") => () => void ctx.run(() => backend.flowCardGroup(ctx.root, ctx.name, action, lead.id));
  const line = el("div", "flow-plan-row");
  const what = lead.decision ? (ctx.flow.alone ? el("span", "", "Agen memilih dulu, bisa kamu ganti") : el("span", "c-ask", "Berdiri sendiri karena butuh pilihanmu"))
    : el("span", "no-i18n", cards.length > 1 ? cards.map((c) => c.title).join(", ") : lead.id);
  line.append(el("b", "no-i18n", u.name), what, el("small", "", `${cards.length} issue`));
  if (cards.length > 1) line.append(link(ctx, "Pisahkan", group("split")));
  else if (lead.group === "sendiri" && lead.module) line.append(link(ctx, "Gabungkan lagi", group("restore")));
  return line;
}

export function planPage(ctx: KanbanCtx): HTMLElement {
  const { flow, store } = ctx;
  const ids = flow.plan ?? [];
  const cards = units(flow).filter((u) => u.cards.some((c) => ids.includes(c.id)));
  const issues = cards.flatMap((u) => u.cards);
  const page = el("div", "flow-plan");
  const head = el("header");
  const small = issues.every((c) => c.size === "kecil" || c.decision);
  const same = issues.length === cards.length;
  head.append(
    el("h2", "", same ? `${cards.length} kartu siap dikerjakan` : `${issues.length} issue${small ? " kecil" : ""} menjadi ${cards.length} kartu`),
    el("p", "sp-dim", same ? "Tiap issue menjadi satu kartu." : "Issue kecil di bagian yang sama digabung, supaya agen tidak mulai dari nol berkali-kali."),
  );
  const list = el("div");
  list.append(...cards.map((u) => row(ctx, u)));
  const size = el("div", "flow-plan-size");
  const max = ctx.orchestration?.package_max ?? DEFAULT_ORCHESTRATION.package_max;
  size.append(el("b", "", "Ukuran kartu"), tabs(ctx, "Ukuran kartu", [["m", "Sedang"], ["l", "Besar"]], max > 4 ? "l" : "m", (to) => {
    void ctx.run(async () => {
      ctx.setOrchestration(await store.backend.orchestrationSave(ctx.root, { ...DEFAULT_ORCHESTRATION, ...ctx.orchestration, package_max: to === "l" ? 6 : 4 }));
      return store.backend.flowOpen(ctx.root, ctx.name);
    });
  }), el("small", "", "Satu kartu adalah satu bagian yang bisa langsung dicoba."));
  const acts = el("div", "flow-actions");
  const use = ctx.button(`Pakai ${cards.length} kartu ini`, () => void ctx.run(() => store.backend.flowPlanAccept(ctx.root, ctx.name)), true);
  const again = ctx.button("Minta dibagi ulang", () => void ctx.run(() => store.backend.flowPlanAgain(ctx.root, ctx.name)));
  again.disabled ||= flow.issue_running;
  acts.append(use, again);
  page.append(head, list, size, acts);
  if (flow.issue_running) {
    const wait = el("p", "sp-dim", "Issue Generator sedang membagi ulang. Kartu ini diganti setelah jawabannya masuk.");
    const session = flow.pipeline.issue_session;
    page.append(wait);
    if (session && store.session(session)) page.append(link(ctx, "Buka sesi generator", () => ctx.openSession(session)));
  }
  return page;
}
