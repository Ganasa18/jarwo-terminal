// The Desain page's list of designs (mockups 03 and 04): search, which ones a
// blueprint uses, and a right-click menu to open, rename, duplicate, use in a
// Review UI or delete. Unused designs are cleaned up together. Deleting moves
// a design to the archive (.jarwo/arsip/designs), and the Arsip tab restores it.
import type { ArchivedDesign, DesignInfo } from "./api";
import { el } from "./dom";
import { ICONS, icon, popup } from "./draw-menus";
import { ago, designMark } from "./pipeline-ui";
import type { Store } from "./store";
import { pill } from "./view-kit";

export interface ManagerHooks {
  workspace: string;
  current: string;
  workspacePicker: HTMLElement;
  open(name: string): void;
  create(name: string): void;
  /** The list changed on disk: forget, rename or add a name. */
  changed(change: { removed?: string; renamed?: [string, string]; added?: string }): void;
  toast(text: string): void;
}

type Filter = "all" | "used" | "unused" | "archive";

const GLYPH = {
  open: "M4 4h16v16H4zM4 9h16",
  rename: "M4 20h4L19 9l-4-4L4 16z",
  copy: "M8 8h12v12H8zM4 16V4h12",
  use: "M4 6h16M4 12h10M4 18h6",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16h.01",
};

const meta = (d: DesignInfo) => [`${d.screens} layar`, d.modified_ms ? `diubah ${ago(d.modified_ms)}` : ""].filter(Boolean).join(" · ");

function btn(text: string, cls: string, run: () => void): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", run);
  return b;
}

/** A modal over the whole window; Escape or Batal closes it. */
function modal(title: string, lead: string, body: HTMLElement[], foot: (close: () => void) => HTMLElement[]): () => void {
  const scrim = el("div", "dmg-scrim");
  const box = el("div", "dmg-dialog");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", title);
  const head = el("div", "dmg-dialog-hd");
  head.append(el("h3", "", title), el("p", "", lead));
  const close = () => {
    scrim.remove();
    document.removeEventListener("keydown", esc, true);
  };
  const esc = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    close();
  };
  const ft = el("div", "dmg-dialog-ft");
  ft.append(...foot(close));
  box.append(head, ...body, ft);
  scrim.append(box);
  scrim.addEventListener("pointerdown", (e) => { e.stopPropagation(); if (e.target === scrim) close(); });
  scrim.addEventListener("keydown", (e) => e.stopPropagation());
  document.addEventListener("keydown", esc, true);
  document.body.append(scrim);
  (ft.querySelector<HTMLButtonElement>("button:last-child") ?? ft.querySelector("button"))?.focus();
  return close;
}

function archiveNote(): HTMLElement {
  const info = el("div", "dmg-info");
  info.append(icon(GLYPH.info), el("span", "", "Desain dipindah ke arsip .jarwo/arsip/designs, tidak langsung hilang. Kamu bisa memulihkannya dari tab Arsip di daftar desain."));
  return info;
}

export interface DesignManager {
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
  let filter: Filter = "all";
  let query = "";
  face.addEventListener("click", () => popup(host, (close) => build(close)));
  host.append(face);
  return {
    el: host,
    set(label, ws) {
      labelEl.textContent = label;
      wsEl.textContent = ws;
      workspaceName = ws;
    },
  };

  function build(close: () => void): HTMLElement {
    const h = hooks();
    const ws = h.workspace;
    let designs: DesignInfo[] = [];
    let archived: ArchivedDesign[] = [];
    let loaded = false;
    let renaming = "";
    let menu: HTMLElement | null = null;

    const pop = el("div", "dmg");
    pop.setAttribute("aria-label", "Daftar desain");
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
    find.value = query;
    find.addEventListener("input", () => { query = find.value; draw(); });
    search.append(icon(GLYPH.search), find);
    const tabs = el("div", "dmg-tabs");
    const list = el("div", "dmg-list");
    list.setAttribute("role", "listbox");
    const foot = el("div", "dmg-ft");
    pop.append(head, adding, wsRow, search, tabs, list, foot);
    // The list sits over the canvas: its clicks, keys and wheel are not the canvas's
    // (a right-click there would start a selection and redraw the toolbar under it).
    for (const type of ["pointerdown", "pointerup", "contextmenu", "keydown", "wheel", "dblclick"]) pop.addEventListener(type, (e) => e.stopPropagation());
    pop.addEventListener("pointerdown", (e) => { if (menu && !menu.contains(e.target as Node)) closeMenu(); });
    pop.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu) { e.stopPropagation(); closeMenu(); } });

    const load = async () => {
      [designs, archived] = await Promise.all([
        store.backend.designOverview(ws).catch(() => designs),
        store.backend.designArchived(ws).catch(() => archived),
      ]);
      loaded = true;
      draw();
    };
    void load();
    draw();
    return pop;

    function draw(): void {
      closeMenu();
      const used = designs.filter((d) => d.used_by.length);
      const unused = designs.filter((d) => !d.used_by.length);
      count.textContent = loaded ? String(designs.length) : "…";
      tabs.replaceChildren();
      const seg = el("div", "dmg-seg");
      seg.setAttribute("role", "tablist");
      for (const [key, text, n] of [["all", "Semua", designs.length], ["used", "Dipakai", used.length], ["unused", "Tidak dipakai", unused.length], ["archive", "Arsip", archived.length]] as const) {
        const b = btn(`${text} ${n}`, filter === key ? "on" : "", () => { filter = key; draw(); });
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", String(filter === key));
        seg.append(b);
      }
      tabs.append(seg);

      list.replaceChildren();
      const q = query.trim().toLowerCase();
      if (!loaded) list.append(el("p", "dmg-empty", "Memuat desain…"));
      else if (filter === "archive") {
        const shown = archived.filter((a) => !q || a.name.toLowerCase().includes(q)).sort((a, b) => b.archived_ms - a.archived_ms);
        if (!shown.length) list.append(el("p", "dmg-empty", q ? "Tidak ada yang cocok di arsip." : "Arsip kosong."));
        for (const a of shown) list.append(archivedRow(a));
      } else {
        const pool = filter === "used" ? used : filter === "unused" ? unused : designs;
        const shown = pool.filter((d) => !q || d.name.toLowerCase().includes(q)).sort((a, b) => Number(b.name === h.current) - Number(a.name === h.current) || b.modified_ms - a.modified_ms);
        if (!shown.length) list.append(el("p", "dmg-empty", q ? `Tidak ada desain yang cocok dengan "${query.trim()}".` : filter === "unused" ? "Semua desain dipakai blueprint." : "Belum ada desain di workspace ini."));
        for (const d of shown) list.append(d.name === renaming ? renameRow(d) : row(d));
      }

      foot.replaceChildren();
      if (loaded && unused.length) {
        foot.append(el("span", "dmg-ft-t", `${unused.length} desain tidak dipakai blueprint mana pun`), btn("Bersihkan…", "btn sm dmg-danger", () => { close(); cleanup(unused); }));
      } else if (loaded) {
        foot.append(el("span", "dmg-ft-t", "Klik kanan desain untuk ganti nama, duplikat atau hapus."));
      }
    }

    function row(d: DesignInfo): HTMLElement {
      const r = el("button", `dmg-row${d.name === h.current ? " on" : ""}`);
      r.type = "button";
      r.setAttribute("role", "option");
      r.setAttribute("aria-selected", String(d.name === h.current));
      const text = el("span", "dmg-text");
      text.append(el("b", "", d.name), el("small", "", meta(d)));
      r.title = `${d.name} · ${meta(d)}${d.used_by.length ? ` · dipakai ${d.used_by.join(", ")}` : ""}\nKlik kanan untuk pilihan lain`;
      const status = d.used_by.length ? pill(d.used_by.length > 1 ? `${d.used_by[0]} +${d.used_by.length - 1}` : d.used_by[0], "ok") : pill("tidak dipakai", "off");
      status.title = d.used_by.length ? `Review UI ${d.used_by.join(", ")}` : "Tidak dipakai blueprint mana pun";
      r.append(designMark(d.accent), text, status);
      r.addEventListener("click", () => { h.open(d.name); close(); });
      r.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        openMenu(d, r, e.clientX, e.clientY);
      });
      r.addEventListener("keydown", (e) => {
        if (e.key === "F2") { e.preventDefault(); renaming = d.name; draw(); }
        else if (e.key === "Delete") { e.preventDefault(); close(); askDelete(d); }
        else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          const q = r.getBoundingClientRect();
          openMenu(d, r, q.left + 40, q.bottom);
        }
      });
      return r;
    }

    function renameRow(d: DesignInfo): HTMLElement {
      const r = el("div", "dmg-row on dmg-renaming");
      const field = el("input", "vin");
      field.value = d.name;
      field.setAttribute("aria-label", `Nama baru untuk ${d.name}`);
      const save = async () => {
        const to = field.value.trim();
        renaming = "";
        if (!to || to === d.name) return draw();
        try {
          await store.backend.designRename(ws, d.name, to);
          h.changed({ renamed: [d.name, to] });
          h.toast(`"${d.name}" diganti nama jadi "${to}"`);
          await load();
        } catch (e) {
          h.toast(String(e));
          draw();
        }
      };
      field.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); void save(); }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); renaming = ""; draw(); }
      });
      field.addEventListener("blur", () => { if (renaming === d.name) void save(); });
      r.append(designMark(d.accent), field);
      setTimeout(() => { field.focus(); field.select(); });
      return r;
    }

    function archivedRow(a: ArchivedDesign): HTMLElement {
      const r = el("div", "dmg-row dmg-archived");
      const text = el("span", "dmg-text");
      text.append(el("b", "", a.name), el("small", "", `diarsipkan ${ago(a.archived_ms)}`));
      r.title = a.name;
      const restore = btn("Pulihkan", "btn sm", async () => {
        try {
          const name = await store.backend.designRestore(ws, a.id);
          h.changed({ added: name });
          h.toast(`"${name}" dipulihkan`);
          await load();
        } catch (e) {
          h.toast(String(e));
        }
      });
      r.append(designMark(null), text, restore);
      return r;
    }

    function closeMenu(): void {
      menu?.remove();
      menu = null;
      pop.querySelectorAll(".dmg-row.ctx").forEach((r) => r.classList.remove("ctx"));
    }

    function openMenu(d: DesignInfo, r: HTMLElement, x: number, y: number): void {
      closeMenu();
      r.classList.add("ctx");
      const m = el("div", "dmg-ctx");
      m.setAttribute("role", "menu");
      menu = m;
      const item = (glyph: string, text: string, key: string, run: () => void, danger = false) => {
        const b = el("button", `dmg-it${danger ? " danger" : ""}`);
        b.type = "button";
        b.setAttribute("role", "menuitem");
        b.append(icon(glyph), el("span", "", text));
        if (key) b.append(el("em", "", key));
        b.addEventListener("click", run);
        return b;
      };
      const fill = () => {
        m.replaceChildren(
          el("div", "dmg-cap", d.name),
          item(GLYPH.open, "Buka", "Enter", () => { h.open(d.name); close(); }),
          item(GLYPH.rename, "Ganti nama", "F2", () => { renaming = d.name; draw(); }),
          item(GLYPH.copy, "Duplikat", "", () => void duplicate(d)),
          item(GLYPH.use, "Pakai di Review UI", "", () => void useIn(d)),
          el("hr"),
          item(GLYPH.trash, "Hapus desain…", "Del", () => { close(); askDelete(d); }, true),
        );
      };
      fill();
      const useIn = async (des: DesignInfo) => {
        const blueprints = await store.backend.specList(ws).catch(() => []);
        if (!blueprints.length) { h.toast("Belum ada blueprint di workspace ini"); closeMenu(); return; }
        const link = async (bp: string) => {
          try {
            await store.backend.flowLinkDesign(ws, bp, des.name);
            h.toast(`"${des.name}" dipakai di Review UI ${bp}`);
            await load();
          } catch (e) {
            h.toast(String(e));
            closeMenu();
          }
        };
        if (blueprints.length === 1) return link(blueprints[0].name);
        m.replaceChildren(el("div", "dmg-cap", "Pakai di Review UI blueprint…"), ...blueprints.map((bp) => item(GLYPH.use, bp.name, des.used_by.includes(bp.name) ? "dipakai" : "", () => void link(bp.name))));
        place();
      };
      const duplicate = async (des: DesignInfo) => {
        try {
          const copy = await store.backend.designDuplicate(ws, des.name);
          h.changed({ added: copy });
          h.toast(`Disalin sebagai "${copy}"`);
          await load();
        } catch (e) {
          h.toast(String(e));
          closeMenu();
        }
      };
      pop.append(m);
      const place = () => {
        const w = m.offsetWidth, hgt = m.offsetHeight;
        m.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
        m.style.top = `${Math.max(8, Math.min(y, innerHeight - hgt - 8))}px`;
      };
      place();
      m.querySelector<HTMLButtonElement>("button")?.focus();
    }

    function askDelete(d: DesignInfo): void {
      const lead = d.used_by.length
        ? `Desain ini dipakai Review UI ${d.used_by.join(", ")}. Blueprint itu perlu desain lain sebelum review UI bisa dilanjutkan.`
        : "Desain ini tidak dipakai blueprint mana pun.";
      const item = el("div", "dmg-check");
      const text = el("span", "dmg-text");
      text.append(el("b", "", d.name), el("small", "", meta(d)));
      item.append(designMark(d.accent), text);
      modal(`Hapus desain "${d.name}"?`, lead, [item, archiveNote()], (closeDialog) => [
        btn("Batal", "btn", closeDialog),
        btn("Hapus desain", "btn dmg-danger-solid", async () => {
          closeDialog();
          try {
            await store.backend.designDocRemove(ws, d.name);
            h.changed({ removed: d.name });
            h.toast(`"${d.name}" dipindah ke arsip`);
          } catch (e) {
            h.toast(String(e));
          }
        }),
      ]);
    }

    function cleanup(unused: DesignInfo[]): void {
      const picked = new Set(unused.map((d) => d.name));
      const rows = el("div", "dmg-checks");
      let go: HTMLButtonElement;
      let closeDialog = () => {};
      const sync = () => {
        go.textContent = `Hapus ${picked.size} desain`;
        go.disabled = !picked.size;
      };
      for (const d of unused) {
        const r = el("label", "dmg-check");
        const box = el("input");
        box.type = "checkbox";
        box.checked = true;
        box.addEventListener("change", () => { if (box.checked) picked.add(d.name); else picked.delete(d.name); sync(); });
        const text = el("span", "dmg-text");
        text.append(el("b", "", d.name), el("small", "", meta(d)));
        r.title = d.name;
        r.append(box, designMark(d.accent), text, btn("Lihat", "btn sm ghost", () => { closeDialog(); h.open(d.name); }));
        rows.append(r);
      }
      closeDialog = modal(`Bersihkan ${unused.length} desain yang tidak dipakai?`, `Desain ini tidak terhubung ke blueprint mana pun di ${workspaceName || "workspace ini"}. Hapus centang yang masih mau kamu simpan.`, [rows, archiveNote()], (closeIt) => {
        go = btn("", "btn dmg-danger-solid", async () => {
          const names = [...picked];
          closeIt();
          let done = 0;
          for (const n of names) {
            try {
              await store.backend.designDocRemove(ws, n);
              h.changed({ removed: n });
              done++;
            } catch (e) {
              h.toast(String(e));
            }
          }
          if (done) h.toast(`${done} desain dipindah ke arsip`);
        });
        sync();
        return [btn("Batal", "btn", closeIt), go];
      });
    }
  }
}
