// What sits on a pane besides its terminal or chat: the bar of a session
// that ended, the lower pane's name line, and an empty group.
import type { Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { PanesCtx } from "./context";

/** Over a session that has ended: resume it in the same CLI, or remove it. */
export function endedBar(ctx: PanesCtx, session: Session): HTMLElement {
  const { store } = ctx;
  const bar = el("div", "ended-bar");
  const resume = el("button", "btn pri", "Lanjutkan");
  resume.type = "button";
  resume.title = "Buka lagi di CLI yang sama, dengan percakapan sebelumnya (resume)";
  resume.addEventListener("click", () => {
    const { cols, rows } = ctx.size();
    resume.disabled = true;
    void store.backend.resume(session.id, cols, rows).then(
      (s) => store.upsert(s),
      (e) => {
        resume.disabled = false;
        bar.querySelector(".err")?.remove();
        bar.append(el("span", "err", String(e)));
      },
    );
  });
  const forget = el("button", "btn ghost", "Hapus");
  forget.type = "button";
  forget.addEventListener("click", () => void store.backend.forget(session.id).then(() => store.removed(session.id)));
  bar.append(el("span", "", `${session.detail} · ${session.title}`), resume, forget);
  return bar;
}

/** The lower pane has no tab strip: its name and ✕ sit underneath. */
export function belowFoot(ctx: PanesCtx, session: Session): HTMLElement {
  const foot = el("div", "termfoot");
  const close = el("button", "x", "✕");
  close.type = "button";
  close.title = "Tutup pane bawah";
  close.addEventListener("click", () => ctx.store.closeTab(session.id));
  foot.append(badge(ctx.store.agent(session.agent), true), el("span", "", session.title), el("span", "hl", session.detail), close);
  return foot;
}

export function emptyPane(ctx: PanesCtx): HTMLElement {
  const box = el("div", "pane empty");
  const b = el("button", "btn");
  b.type = "button";
  b.append(icon(ICONS.plus), el("span", "", "Sesi baru"));
  b.addEventListener("click", () => ctx.newSession());
  box.append(el("p", "", "Tidak ada tab di sini."), b);
  return box;
}
