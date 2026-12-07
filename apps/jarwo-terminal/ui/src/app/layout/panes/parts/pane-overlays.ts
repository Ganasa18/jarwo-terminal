// What sits on a pane besides its terminal or chat: the bar of a session
// that ended, the lower pane's name line (a session's or a Git pane's), and
// an empty group.
import { gitTabFolder, gitTabName } from "@domains/workspace";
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
  return foot(ctx, session.id, badge(ctx.store.agent(session.agent), true), session.title, session.detail);
}

/** A Git pane below: "Git · my-app" and its folder. */
export function gitFoot(ctx: PanesCtx, id: string): HTMLElement {
  const folder = gitTabFolder(id);
  return foot(ctx, id, icon(ICONS.git, "icon gi"), `Git · ${gitTabName(folder, ctx.store.state.workspaces)}`, folder);
}

function foot(ctx: PanesCtx, id: string, mark: Element, title: string, detail: string): HTMLElement {
  const bar = el("div", "termfoot");
  bar.dataset.sessionDrag = id;
  bar.title = "Seret untuk memindah pane ini";
  const close = el("button", "x", "✕");
  close.type = "button";
  close.title = "Tutup pane bawah";
  close.addEventListener("click", () => ctx.store.closeTab(id));
  bar.append(mark, el("span", "no-i18n", title), el("span", "hl no-i18n", detail), close);
  return bar;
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
