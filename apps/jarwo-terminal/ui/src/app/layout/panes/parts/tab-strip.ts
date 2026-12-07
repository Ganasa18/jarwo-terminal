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
import type { TabItem } from "./tab-motion";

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

export function sessionTab(ctx: PanesCtx, session: Session): TabItem {
  const { id, title, workspace, branch, alive } = session;
  const agent = ctx.store.agent(session.agent);
  return {
    key: id,
    revision: JSON.stringify([title, workspace, branch, alive, agent?.short, agent?.color]),
    create: () => {
      const t = el("div", "tab");
      t.dataset.sessionDrag = id;
      t.title = [title, workspace, branch].filter(Boolean).join(" · ");
      t.append(badge(agent, true), el("span", "l", title));
      t.append(closeButton(alive ? "Tutup tab — sesi tetap jalan (lihat sidebar)" : "Tutup tab", () => ctx.store.closeTab(id)));
      t.addEventListener("click", () => {
        ctx.store.focus(id);
        ctx.focusTerminal();
      });
      return t;
    },
  };
}

/** A Git pane's tab: "Git · my-app" and how many files changed. */
export function gitTab(ctx: PanesCtx, id: string): TabItem {
  const folder = gitTabFolder(id);
  const name = gitTabName(folder, ctx.store.state.workspaces);
  const count = ctx.changedCount(folder);
  return {
    key: id,
    revision: JSON.stringify([name, count]),
    create: () => {
      const t = el("div", "tab git");
      t.dataset.sessionDrag = id;
      t.title = `Git · ${folder}`;
      t.append(icon(ICONS.git, "icon gi"), el("span", "l no-i18n", `Git · ${name}`));
      if (count) t.append(el("b", "cnt no-i18n", String(count)));
      t.append(closeButton("Tutup Git", () => ctx.store.closeTab(id)));
      t.addEventListener("click", () => ctx.store.focus(id));
      return t;
    },
  };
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
