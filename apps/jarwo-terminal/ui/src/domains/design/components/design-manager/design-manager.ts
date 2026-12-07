// The Desain page's list of designs (mockups 03 and 04): search, which ones a
// blueprint uses, and a right-click menu to open, rename, duplicate, use in a
// Review UI or delete. Unused designs are cleaned up together. Deleting moves
// a design to the archive (.jarwo/arsip/designs), and the Arsip tab restores it.
//
// State and calls: hooks/use-design-list.ts; the rows, menu and dialogs: parts/.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import type { DesignInfo } from "../../api";
import { useDesignList, type DesignFilter, type DesignListPrefs } from "../../hooks/use-design-list";
import { ICONS, icon, popup } from "../menus/menus";
import type { ListCtx, ManagerHooks } from "./context";
import { contextMenu } from "./parts/context-menu";
import { cleanup } from "./parts/delete-dialogs";
import { btn, GLYPH } from "./parts/dialog";
import { archivedRow, designRow, renameRow } from "./parts/rows";

interface DesignManager {
  el: HTMLElement;
  /** The face's text; the open list stays open. */
  set(label: string, workspaceName: string): void;
}

/** "design workspace ▾": opens the design list. Made once and kept: the Desain
 *  page redraws its toolbar often (saving, an agent's edits), and a list made
 *  inside a redrawn toolbar would vanish under the cursor. */
export function designManager(store: Store, hooks: () => ManagerHooks): DesignManager {
  const host = el("div", "dw-dd");
  const face = el("button", "dw-dd-face");
  face.type = "button";
  face.title = "Daftar desain dan workspace";
  face.dataset.nodrag = "";
  const labelEl = el("b");
  labelEl.dataset.noI18n = "";
  const wsEl = el("em");
  wsEl.dataset.noI18n = "";
  let workspaceName = "";
  face.append(labelEl, wsEl, icon(ICONS.caret));
  const prefs: DesignListPrefs = { filter: "all", query: "" };
  face.addEventListener("click", () => popup(host, (close) => openList(store, hooks(), prefs, workspaceName, close)));
  host.append(face);
  return {
    el: host,
    set(label, ws) {
      labelEl.textContent = label;
      wsEl.textContent = ws;
      workspaceName = ws;
    },
  };
}

/** One opened list: its head, search, tabs, rows and foot. */
function openList(store: Store, h: ManagerHooks, prefs: DesignListPrefs, workspaceName: string, close: () => void): HTMLElement {
  const list = useDesignList(store, h.workspace, prefs, { changed: h.changed, notify: h.toast });
  const pop = el("div", "dmg");
  pop.setAttribute("aria-label", "Daftar desain");
  let menu: HTMLElement | null = null;
  const ctx: ListCtx = {
    list, h, workspaceName, close, pop,
    openMenu(d: DesignInfo, row: HTMLElement, x: number, y: number) {
      ctx.closeMenu();
      row.classList.add("ctx");
      menu = contextMenu(ctx, d, x, y);
    },
    closeMenu() {
      menu?.remove();
      menu = null;
      pop.querySelectorAll(".dmg-row.ctx").forEach((r) => r.classList.remove("ctx"));
    },
  };

  const head = el("div", "dmg-hd");
  const count = el("span", "pill2 off", "…");
  const adding = el("div", "dmg-new");
  const input = el("input", "vin");
  input.placeholder = "Nama desain baru, lalu Enter";
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && input.value.trim()) {
      h.create(input.value);
      close();
    }
    if (e.key === "Escape") adding.hidden = true;
  });
  adding.append(input);
  adding.hidden = true;
  head.append(el("b", "", `Desain di ${workspaceName || "workspace"}`), count, el("span", "dmg-sp"), btn("+ Desain baru", "btn sm", () => { adding.hidden = !adding.hidden; if (!adding.hidden) input.focus(); }));
  const wsRow = el("label", "dmg-ws");
  wsRow.append(el("span", "", "Workspace"), h.workspacePicker);
  const search = el("div", "dmg-search");
  const find = el("input", "vin");
  find.placeholder = "Cari desain";
  find.value = prefs.query;
  find.addEventListener("input", () => list.setQuery(find.value));
  search.append(icon(GLYPH.search), find);
  const tabs = el("div", "dmg-tabs");
  const rows = el("div", "dmg-list");
  rows.setAttribute("role", "listbox");
  const foot = el("div", "dmg-ft");
  pop.append(head, adding, wsRow, search, tabs, rows, foot);
  // The list sits over the canvas: its clicks, keys and wheel are not the canvas's
  // (a right-click there would start a selection and redraw the toolbar under it).
  for (const type of ["pointerdown", "pointerup", "contextmenu", "keydown", "wheel", "dblclick"]) pop.addEventListener(type, (e) => e.stopPropagation());
  pop.addEventListener("pointerdown", (e) => { if (menu && !menu.contains(e.target as Node)) ctx.closeMenu(); });
  pop.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu) { e.stopPropagation(); ctx.closeMenu(); } });

  function draw(): void {
    ctx.closeMenu();
    const s = list.state.value;
    const used = list.used();
    const unused = list.unused();
    count.textContent = s.loaded ? String(s.designs.length) : "…";
    const seg = el("div", "dmg-seg");
    seg.setAttribute("role", "tablist");
    for (const [key, text, n] of [["all", "Semua", s.designs.length], ["used", "Dipakai", used.length], ["unused", "Tidak dipakai", unused.length], ["archive", "Arsip", s.archived.length]] as [DesignFilter, string, number][]) {
      const b = btn(`${text} ${n}`, prefs.filter === key ? "on" : "", () => list.setFilter(key));
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(prefs.filter === key));
      seg.append(b);
    }
    tabs.replaceChildren(seg);

    rows.replaceChildren();
    const q = prefs.query.trim();
    if (!s.loaded) rows.append(el("p", "dmg-empty", "Memuat desain…"));
    else if (prefs.filter === "archive") {
      const shown = list.shownArchived();
      if (!shown.length) rows.append(el("p", "dmg-empty", q ? "Tidak ada yang cocok di arsip." : "Arsip kosong."));
      for (const a of shown) rows.append(archivedRow(ctx, a));
    } else {
      const shown = list.shown(h.current);
      if (!shown.length) rows.append(el("p", "dmg-empty", q ? `Tidak ada desain yang cocok dengan "${q}".` : prefs.filter === "unused" ? "Semua desain dipakai blueprint." : "Belum ada desain di workspace ini."));
      for (const d of shown) rows.append(d.name === s.renaming ? renameRow(ctx, d) : designRow(ctx, d));
    }

    foot.replaceChildren();
    if (s.loaded && unused.length) {
      foot.append(el("span", "dmg-ft-t", `${unused.length} desain tidak dipakai blueprint mana pun`), btn("Bersihkan…", "btn sm dmg-danger", () => { close(); cleanup(ctx, unused); }));
    } else if (s.loaded) {
      foot.append(el("span", "dmg-ft-t", "Klik kanan desain untuk ganti nama, duplikat atau hapus."));
    }
  }

  list.state.subscribe(draw);
  void list.load();
  draw();
  return pop;
}
