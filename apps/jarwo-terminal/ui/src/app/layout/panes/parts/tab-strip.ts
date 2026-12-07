// A pane group's tab strip: a session's tab, Terminal | Chat, "File N" and
// "Pindah agen", and the split buttons.
import type { PaneGroup, Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { Split } from "../../../state/store";
import type { PanesCtx } from "./context";

export function sessionTab(ctx: PanesCtx, session: Session, on: boolean): HTMLElement {
  const t = el("div", `tab${on ? " on" : ""}`);
  t.title = `${session.title} · ${session.workspace}`;
  const close = el("button", "x", "✕");
  close.type = "button";
  close.title = session.alive ? "Tutup tab — sesi tetap jalan (lihat sidebar)" : "Tutup tab";
  close.addEventListener("click", (e) => {
    e.stopPropagation();
    ctx.store.closeTab(session.id);
  });
  t.append(badge(ctx.store.agent(session.agent), true), el("span", "l", session.title), close);
  t.addEventListener("click", () => {
    ctx.store.focus(session.id);
    ctx.focusTerminal();
  });
  return t;
}

/** "File N" (opens Kode) and "Pindah agen", for the session on top. */
export function sessionActions(ctx: PanesCtx, session: Session): HTMLElement {
  const box = el("span", "pane-acts");
  const count = ctx.changedCount(session.cwd);
  if (count) {
    const files = el("button", "pane-chip");
    files.type = "button";
    files.title = "File yang berubah — buka di Kode";
    files.append(el("span", "", "‹› File"), el("b", "", String(count)));
    files.addEventListener("click", () => ctx.actions.files(session));
    box.append(files);
  }
  if (session.alive && ctx.store.agent(session.agent)?.transcript) {
    const ho = el("button", "pane-chip ghost", "⇄ Pindah agen");
    ho.type = "button";
    ho.title = "Lanjutkan di agen lain (Ctrl+Shift+H)";
    ho.addEventListener("click", () => ctx.actions.handoff(session));
    box.append(ho);
  }
  return box;
}

/** Terminal | Chat for the session on top of this pane (Koma). */
export function modeSwitch(ctx: PanesCtx, id: string): HTMLElement {
  const seg = el("span", "seg");
  const chat = ctx.isChat(id);
  for (const [label, on, value] of [["Terminal", !chat, false], ["Chat", chat, true]] as const) {
    const b = el("button", on ? "on" : "", label);
    b.type = "button";
    b.setAttribute("aria-pressed", String(on));
    b.title = value ? "Percakapan dari transkrip CLI — CLI yang sama tetap jalan" : "Layar CLI apa adanya";
    if (!on) b.addEventListener("click", () => ctx.setMode(id, value));
    seg.append(b);
  }
  return seg;
}

/** Split this pane: the new session goes beside it or under it. */
export function splitButtons(ctx: PanesCtx, group: PaneGroup): HTMLElement {
  const box = el("span", "splits");
  const button = (split: Split, d: string, title: string) => {
    const b = el("button", "sp-btn");
    b.type = "button";
    b.disabled = !ctx.store.canSplit(split, group);
    b.title = b.disabled ? (split === "right" ? "Paling banyak 3 pane berdampingan" : "Pane ini sudah dibagi ke bawah") : title;
    b.append(icon(d));
    b.addEventListener("click", () => {
      if (group.active) ctx.store.focus(group.active);
      ctx.newSession(split);
    });
    box.append(b);
  };
  button("right", ICONS.splitRight, "Bagi ke kanan (Alt+Shift+=)");
  button("down", ICONS.splitDown, "Bagi ke bawah (Alt+Shift+-)");
  return box;
}

/** "+": a new session. */
export function plusTab(ctx: PanesCtx): HTMLElement {
  const plus = el("button", "tab plus", "+");
  plus.type = "button";
  plus.title = "Sesi baru (Ctrl T)";
  plus.addEventListener("click", () => ctx.newSession());
  return plus;
}
