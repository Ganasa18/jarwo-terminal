// The "⋯" menu of a pane's tab strip: what used to crowd the strip. For the
// session on top: Terminal | Chat, Git, its changed files, the worktree
// review, handing it to another agent; for every pane: the splits (resting
// on "Bagi ke kanan" offers Snap Layouts) and "Satukan".
import { isGitTab, isWorktree } from "@domains/workspace";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { Split } from "../../../state/store";
import type { PanesCtx } from "./context";

let open: { menu: HTMLElement; button: HTMLElement } | null = null;

function close(): void {
  open?.menu.remove();
  open?.button.classList.remove("on");
  open = null;
}

document.addEventListener("pointerdown", (e) => {
  const at = e.target as HTMLElement;
  if (!open || open.menu.contains(at) || open.button.contains(at)) return;
  // A layout picked from the flyout of "Bagi ke kanan": the menu goes once it is chosen.
  if (at.closest(".snap-fly")) setTimeout(close, 0);
  else close();
});
document.addEventListener("keydown", (e) => open && e.key === "Escape" && close(), true);
window.addEventListener("blur", close);

function item(path: string, text: string, run: () => void, extra: { count?: number; key?: string; disabled?: string } = {}): HTMLElement {
  const b = el("button", "pm-item");
  b.type = "button";
  b.setAttribute("role", "menuitem");
  b.append(icon(path), el("span", "t", text), el("span", "fill"));
  if (extra.count) b.append(el("b", "pm-count no-i18n", String(extra.count)));
  if (extra.key) b.append(el("kbd", "", extra.key));
  if (extra.disabled) {
    b.disabled = true;
    b.title = extra.disabled;
  }
  b.addEventListener("click", () => {
    close();
    run();
  });
  return b;
}

export function openPaneMenu(ctx: PanesCtx, index: number, button: HTMLElement): void {
  if (open?.button === button) return close();
  close();
  const { store } = ctx;
  const group = store.state.groups[index];
  if (!group) return;
  const session = store.session(group.active);
  const menu = el("div", "pane-menu");
  menu.setAttribute("role", "menu");

  if (session && store.agent(session.agent)?.transcript) {
    const seg = el("div", "pm-seg");
    const chat = ctx.isChat(session.id);
    for (const [label, path, on, value] of [["Terminal", "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", !chat, false], ["Chat", "M4 5h16v11H9l-5 4z", chat, true]] as const) {
      const b = el("button", on ? "on" : "");
      b.type = "button";
      b.setAttribute("aria-pressed", String(on));
      b.title = value ? "Percakapan dari transkrip CLI — CLI yang sama tetap jalan" : "Layar CLI apa adanya";
      b.append(icon(path), el("span", "", label));
      b.addEventListener("click", () => {
        close();
        if (!on) ctx.setMode(session.id, value);
      });
      seg.append(b);
    }
    menu.append(seg, el("div", "pm-sep"));
  }

  if (session) {
    const count = ctx.changedCount(session.cwd);
    menu.append(item(ICONS.git, "Buka Git", () => store.openGit(session.cwd), { count, key: "Ctrl Shift G" }));
    if (count) menu.append(item("M8 6l-6 6 6 6|M16 6l6 6-6 6", "File berubah di Kode", () => ctx.actions.files(session), { count }));
    if (session.alive) menu.append(item("M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8", "Lampirkan file…", () => ctx.attachFiles(session)));
    if (isWorktree(session.cwd)) menu.append(item("M6 3v12|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9", "Tinjau worktree", () => ctx.actions.review(session)));
    if (session.alive && store.agent(session.agent)?.transcript) menu.append(item("M4 8h13l-3-3|M20 16H7l3 3", "Pindah agen", () => ctx.actions.handoff(session), { key: "Ctrl Shift H" }));
    menu.append(el("div", "pm-sep"));
  }

  const split = (s: Split, path: string, text: string, key: string, full: string) => {
    const b = item(path, text, () => {
      if (group.active) store.focus(group.active);
      ctx.newSession(s);
    }, { key, disabled: store.canSplit(s, group) ? undefined : full });
    // Resting on "Bagi ke kanan" offers the layouts (parts/snap-layouts.ts).
    if (s === "right" && group.active && !b.hasAttribute("disabled") && !isGitTab(group.active)) b.dataset.layoutsFor = group.active;
    return b;
  };
  menu.append(
    split("right", ICONS.splitRight, "Bagi ke kanan", "Alt Shift =", "Paling banyak 3 pane berdampingan"),
    split("down", ICONS.splitDown, "Bagi ke bawah", "Alt Shift -", "Pane ini sudah dibagi ke bawah"),
  );
  if (store.isSplit()) {
    menu.append(item("M4 5h16v14H4z", "Satukan jadi satu layar", () => {
      store.unsplit();
      ctx.focusTerminal();
    }, { key: "Alt Shift 0" }));
  }

  document.body.append(menu);
  const r = button.getBoundingClientRect();
  menu.style.top = `${r.bottom + 4}px`;
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - menu.offsetWidth - 8, r.right - menu.offsetWidth))}px`;
  button.classList.add("on");
  open = { menu, button };
}
