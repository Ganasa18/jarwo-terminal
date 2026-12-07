// Snap Layouts and Snap Assist, as on Windows 11: resting on the split button
// (or holding Shift while dragging a tab) shows the layouts; the side picked
// gets the session, and every other side waits with the open sessions to pick
// from, a new session, or "Biarkan kosong".
import type { Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import { PRESETS, sideName, type LayoutName } from "../../../state/layout";
import type { PanesCtx } from "./context";

/** The tiles' order in the picker: how each preset's sides sit on a 2×2 or 3-wide grid. */
const TILES: LayoutName[] = ["c2", "c64", "c3", "r2", "l12", "g4"];
const AREAS: Record<LayoutName, string[]> = {
  c2: ["1 / 1 / 3 / 2", "1 / 2 / 3 / 3"],
  c64: ["1 / 1 / 3 / 2", "1 / 2 / 3 / 3"],
  c3: ["1 / 1 / 3 / 2", "1 / 2 / 3 / 3", "1 / 3 / 3 / 4"],
  r2: ["1 / 1 / 2 / 2", "2 / 1 / 3 / 2"],
  l12: ["1 / 1 / 3 / 2", "1 / 2 / 2 / 3", "2 / 2 / 3 / 3"],
  g4: ["1 / 1 / 2 / 2", "1 / 2 / 2 / 3", "2 / 1 / 3 / 2", "2 / 2 / 3 / 3"],
};

/** The six layouts; each side is a [data-layout][data-zone] the pointer can pick. */
export function layoutPicker(title: string, pick: ((name: LayoutName, zone: number) => void) | null): HTMLElement {
  const box = el("div", "snap-fly");
  const head = el("div", "h");
  head.append(el("b", "", "Tata letak"), el("small", "", `pilih tempat untuk ${title}`));
  const grid = el("div", "lays");
  for (const name of TILES) {
    const tile = el("div", `lay ${name}`);
    tile.style.gridTemplateColumns = PRESETS[name].cols.map((c) => `${c.size}fr`).join(" ");
    PRESETS[name].zones.forEach((_, zone) => {
      const side = el("i");
      side.dataset.layout = name;
      side.dataset.zone = String(zone);
      side.style.gridArea = AREAS[name][zone];
      if (pick) side.addEventListener("click", () => pick(name, zone));
      tile.append(side);
    });
    grid.append(tile);
  }
  box.append(head, grid, el("p", "note", "Sisi yang kosong menawarkan sesi yang sedang terbuka. Tahan Shift saat menyeret tab untuk pilihan ini juga."));
  return box;
}

/** Resting on a split button marked [data-layouts-for] opens the picker under
 *  it; leaving both closes it. Delegated: the tab strips are redrawn often. */
export function layoutHover(pick: (id: string, name: LayoutName, zone: number) => void, title: (id: string) => string): void {
  let open: HTMLElement | null = null;
  let timer = 0;
  const shut = () => {
    open?.remove();
    open = null;
  };
  const over = (n: EventTarget | null) => (n instanceof Element ? n.closest("[data-layouts-for], .snap-fly:not(.dragging)") : null);
  document.addEventListener("mouseover", (e) => {
    const at = over(e.target);
    if (!at) return;
    clearTimeout(timer);
    if (open || !at.matches("[data-layouts-for]")) return;
    const id = (at as HTMLElement).dataset.layoutsFor!;
    timer = window.setTimeout(() => {
      const button = document.querySelector<HTMLElement>(`[data-layouts-for="${CSS.escape(id)}"]`);
      if (!button || document.body.classList.contains("session-dragging")) return;
      open = layoutPicker(title(id), (name, zone) => {
        shut();
        pick(id, name, zone);
      });
      open.classList.add("floating");
      document.body.append(open);
      const r = button.getBoundingClientRect();
      const left = Math.min(window.innerWidth - open.offsetWidth - 8, Math.max(8, r.right - open.offsetWidth + 40));
      Object.assign(open.style, { left: `${left}px`, top: `${r.bottom + 6}px` });
    }, 380);
  });
  document.addEventListener("mouseout", (e) => {
    if (!over(e.target) || over(e.relatedTarget)) return;
    clearTimeout(timer);
    timer = window.setTimeout(shut, 220);
  });
  document.addEventListener("pointerdown", (e) => {
    if (open && !open.contains(e.target as Node)) {
      clearTimeout(timer);
      shut();
    }
  });
}

/** Sessions to offer a waiting side: the ones not on screen, running first. */
function offered(ctx: PanesCtx): Session[] {
  const shown = new Set(ctx.store.state.groups.flatMap((g) => [g.active, g.below ?? ""]));
  const list = ctx.store.state.sessions.filter((s) => !shown.has(s.id));
  return [...list.filter((s) => s.alive), ...list.filter((s) => !s.alive)].slice(0, 6);
}

/** A side waiting for a session (Snap Assist). */
export function assistPane(ctx: PanesCtx, group: number, below: boolean): HTMLElement {
  const { store } = ctx;
  const groups = store.state.groups;
  const box = el("div", "assist");
  box.dataset.below = below ? "1" : "";
  const waiting = groups.reduce((n, g) => n + (g.slot ? 1 : 0) + (g.belowSlot ? 1 : 0), 0);
  const head = el("div", "h");
  head.append(icon("M4 4h16v16H4z|M12 4v16|M4 12h16"), el("b", "", `Pilih sesi untuk sisi ${sideName(groups, group, below)}`), el("small", "", `${waiting} sisi kosong`));
  const picks = el("div", "picks");
  for (const s of offered(ctx)) {
    const card = el("button", "assist-pick");
    card.type = "button";
    card.dataset.sessionDrag = s.id;
    const top = el("span", "top");
    top.append(badge(store.agent(s.agent), true), el("b", "no-i18n", s.title));
    card.append(top, el("span", "w no-i18n", [s.workspace, s.branch].filter(Boolean).join(" · ")), el("span", `d ${s.alive ? s.state : "ended"}`, s.alive ? s.detail || s.state : "selesai"));
    card.addEventListener("click", () => {
      store.fillSlot(group, below, s.id);
      ctx.focusTerminal();
    });
    picks.append(card);
  }
  if (!picks.childElementCount) picks.append(el("p", "none", "Tidak ada sesi lain yang terbuka."));
  const acts = el("div", "acts");
  const fresh = el("button", "btn sm");
  fresh.type = "button";
  fresh.append(icon(ICONS.plus), el("span", "", "Sesi baru di sini"));
  fresh.addEventListener("click", () => {
    store.targetSlot(group, below);
    ctx.newSession();
  });
  const leave = el("button", "btn sm ghost", "Biarkan kosong");
  leave.type = "button";
  leave.title = "Esc: semua sisi kosong dilipat";
  leave.addEventListener("click", () => store.leaveSlot(group, below));
  acts.append(fresh, leave);
  box.append(head, picks, acts);
  return box;
}
