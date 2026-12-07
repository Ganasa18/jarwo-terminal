// The interview in progress: what the agent took from the description, its
// question (or what it is doing), the answers so far — or the finished card.
import { el } from "@shared/helpers/dom";
import { ago } from "@shared/helpers/time";
import { button } from "@shared/ui/atoms/button/button";
import { STAGE_LABEL } from "../../../model/steps";
import type { SpecCtx } from "../context";
import { doneCard } from "./done-card";
import { questionCard } from "./question-card";

/** The pane, and how to refresh the agent's activity line without a redraw. */
export function progressPane(ctx: SpecCtx): { pane: HTMLElement; updateActivity: (() => void) | null } {
  const { store, hook } = ctx;
  const spec = ctx.s.spec!;
  const s = spec.state;
  const pane = el("div", "sp-pane");
  if (s.stage === "selesai") {
    pane.classList.add("mid");
    pane.append(doneCard(ctx, spec));
    return { pane, updateActivity: null };
  }
  if (s.roles.length || s.features.length) {
    const got = el("div", "sp-block");
    const chips = el("div", "sp-chips");
    for (const c of [...s.roles, ...s.features, ...(s.complexity ? [s.complexity] : [])]) chips.append(el("span", "sp-chip", c));
    got.append(el("div", "sp-t", "Dari deskripsimu"), chips);
    pane.append(got);
  }
  let updateActivity: (() => void) | null = null;
  const q = hook.question();
  if (q) pane.append(questionCard(ctx, q));
  else {
    const wait = el("div", "sp-block");
    const heading = el("div", "sp-t");
    const message = el("p", "sp-wait");
    const activity = el("p", "sp-dim sp-small");
    updateActivity = () => {
      const who = store.session(s.session);
      const running = Boolean(who?.alive);
      wait.classList.toggle("sp-agent-active", running);
      heading.textContent = running ? "Sesi agen aktif" : "Sesi agen tidak berjalan";
      message.textContent = running ? (s.stage === "menulis" ? "Agen sedang menulis dokumen blueprint." : `Menunggu pembaruan ${STAGE_LABEL[s.stage] ?? s.stage} dari agen. Pertanyaan berikutnya akan muncul di sini.`) : "Buka sesi agen untuk memeriksa atau melanjutkan pekerjaan blueprint.";
      const detail = who?.detail && !["ada output", "menunggu input", "no output", "tidak ada output"].includes(who.detail) ? ` · ${who.detail}` : "";
      activity.textContent = who ? `Aktivitas terminal terakhir ${ago(who.last_ms)}${detail}` : "Sesi penulis belum tersedia.";
    };
    updateActivity();
    wait.append(heading, message, activity);
    if (ctx.openSession && s.session) wait.append(button("Buka sesi agen", () => ctx.openSession!(s.session)));
    pane.append(wait);
  }
  if (s.answers.length) {
    const done = el("div", "sp-answers");
    done.append(el("div", "sp-t", `Sudah dijawab · ${s.answers.length}`));
    for (const a of s.answers.slice(-4).reverse()) {
      const row = el("div", "sp-answer");
      row.append(el("span", "q no-i18n", a.question), el("span", "a no-i18n", a.answer));
      done.append(row);
    }
    pane.append(done);
  }
  return { pane, updateActivity };
}
