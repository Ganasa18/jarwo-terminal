// A pane group's tab strip, kept clean: the tabs (a session's or a Git
// pane's), "+", and "⋯" — everything else is in that menu (parts/pane-menu.ts).
// A tab can be dragged to split (parts/drag.ts).
import { gitTabFolder, gitTabName } from "@domains/workspace";
import type { Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { PanesCtx } from "./context";
import { openPaneMenu } from "./pane-menu";

function closeButton(title: string, close: () => void): HTMLElement {
  const x = el("button", "x", "✕");
  x.type = "button";
  x.title = title;
  x.addEventListener("click", (e) => {
    e.stopPropagation();
    close();
  });
  return x;
}

export function sessionTab(ctx: PanesCtx, session: Session, on: boolean): HTMLElement {
  const t = el("div", `tab${on ? " on" : ""}`);
  t.dataset.sessionDrag = session.id;
  t.title = [session.title, session.workspace, session.branch].filter(Boolean).join(" · ");
  t.append(badge(ctx.store.agent(session.agent), true), el("span", "l", session.title));
  t.append(closeButton(session.alive ? "Tutup tab — sesi tetap jalan (lihat sidebar)" : "Tutup tab", () => ctx.store.closeTab(session.id)));
  t.addEventListener("click", () => {
    ctx.store.focus(session.id);
    ctx.focusTerminal();
  });
  return t;
}

/** A Git pane's tab: "Git · my-app" and how many files changed. */
export function gitTab(ctx: PanesCtx, id: string, on: boolean): HTMLElement {
  const folder = gitTabFolder(id);
  const t = el("div", `tab git${on ? " on" : ""}`);
  t.dataset.sessionDrag = id;
  t.title = `Git · ${folder}`;
  t.append(icon(ICONS.git, "icon gi"), el("span", "l no-i18n", `Git · ${gitTabName(folder, ctx.store.state.workspaces)}`));
  const count = ctx.changedCount(folder);
  if (count) t.append(el("b", "cnt no-i18n", String(count)));
  t.append(closeButton("Tutup Git", () => ctx.store.closeTab(id)));
  t.addEventListener("click", () => ctx.store.focus(id));
  return t;
}

/** "+": a new session. */
export function plusTab(ctx: PanesCtx): HTMLElement {
  const plus = el("button", "tab plus");
  plus.type = "button";
  plus.title = "Sesi baru (Ctrl T)";
  plus.append(icon(ICONS.plus));
  plus.addEventListener("click", () => ctx.newSession());
  return plus;
}

/** "⋯": this pane's actions (Terminal | Chat, Git, files, splits). */
export function moreButton(ctx: PanesCtx, group: number): HTMLElement {
  const more = el("button", "pane-more");
  more.type = "button";
  more.title = "Aksi pane ini";
  more.setAttribute("aria-haspopup", "menu");
  more.append(icon("M5 12h.01|M12 12h.01|M19 12h.01"));
  more.addEventListener("click", (e) => {
    e.stopPropagation();
    openPaneMenu(ctx, group, more);
  });
  return more;
}
