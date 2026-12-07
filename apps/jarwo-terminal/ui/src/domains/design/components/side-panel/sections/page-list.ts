// Pages split a big product: the list, a new page, rename, the right-click
// menu and a delete that waits for a yes (the page operations: pages.ts).
import { el } from "@shared/helpers/dom";
import { sideRow } from "@shared/ui/molecules/side-list/side-list";
import { pageOf } from "../../../model/document";
import type { SideCtx } from "../context";
import { foldHeading } from "./controls";
import { deletePage, duplicatePage, moveScreens, pageMenu, renamePage } from "./pages";

function pageActions(ctx: SideCtx, page: string, x: number, y: number): void {
  const c = ctx.canvas;
  pageMenu(c.doc, page, x, y, {
    rename: () => {
      ctx.ui.renamingPage = page;
      ctx.changed();
    },
    duplicate: () => {
      c.remember();
      const copy = duplicatePage(c.doc, page);
      c.commit();
      c.setPage(copy);
      ctx.changed();
    },
    move: (to) => {
      c.remember();
      if (!moveScreens(c.doc, page, to)) return c.dropRemembered();
      c.commit();
      c.setPage(to);
      ctx.changed();
    },
    remove: () => {
      ctx.ui.confirmPage = page;
      ctx.changed();
    },
  });
}

function pageRename(ctx: SideCtx, page: string): HTMLElement {
  const c = ctx.canvas;
  const input = el("input", "vin dws-page-new");
  input.value = page;
  input.setAttribute("aria-label", `Nama baru untuk page ${page}`);
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    ctx.ui.renamingPage = "";
    const name = input.value.trim();
    if (save && name && name !== page) {
      c.remember();
      if (renamePage(c.doc, page, name)) {
        if (c.page === page) c.page = name;
        c.commit();
      } else c.dropRemembered();
    }
    ctx.changed();
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
  setTimeout(() => { input.focus(); input.select(); });
  return input;
}

function pageConfirm(ctx: SideCtx, page: string, screens: number): HTMLElement {
  const c = ctx.canvas;
  const box = el("div", "dws-confirm");
  box.setAttribute("role", "alertdialog");
  const text = el("p", "", `Hapus page "${page}"?`);
  text.append(el("small", "", `${screens ? `${screens} layar di page ini ikut dihapus.` : "Page ini kosong."} Bisa dibatalkan dengan Ctrl+Z.`));
  const yes = el("button", "btn sm dmg-danger-solid", "Hapus page");
  yes.type = "button";
  yes.addEventListener("click", () => {
    ctx.ui.confirmPage = "";
    c.remember();
    deletePage(c.doc, page);
    if ((c.doc.pages ?? []).includes(page)) {
      // The last page stays: nothing was deleted.
      c.dropRemembered();
      return ctx.changed();
    }
    if (c.page === page) c.setPage(c.doc.pages?.[0] ?? "Page 1");
    c.commit();
    ctx.changed();
  });
  const no = el("button", "btn sm", "Batal");
  no.type = "button";
  no.addEventListener("click", () => {
    ctx.ui.confirmPage = "";
    ctx.changed();
  });
  box.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") no.click();
  });
  const acts = el("div", "dws-confirm-acts");
  acts.append(yes, no);
  box.append(text, acts);
  setTimeout(() => yes.focus());
  return box;
}

export function pageList(ctx: SideCtx): HTMLElement[] {
  const c = ctx.canvas;
  const ui = ctx.ui;
  const doc = c.doc;
  const list = doc.pages?.length ? doc.pages : ["Page 1"];
  const count = (p: string) => doc.screens.filter((s) => pageOf(doc, s) === p).length;
  const out: HTMLElement[] = [];
  const shut = ctx.folds.isFolded("pages");
  const add = el("button", "dwp-a", "+");
  add.type = "button";
  add.setAttribute("aria-label", "Add page");
  add.addEventListener("click", () => {
    ui.adding = true;
    ctx.changed();
    document.querySelector<HTMLInputElement>(".dws-page-new")?.focus();
  });
  const row = el("div", "dws-head");
  row.append(foldHeading(ctx, "pages", "Pages", shut ? `${list.length} · ${c.page}` : String(list.length), shut), add);
  out.push(row);
  for (const p of shut ? [] : list) {
    if (ui.renamingPage === p) {
      out.push(pageRename(ctx, p));
      continue;
    }
    const r = sideRow(p, String(count(p)), p === c.page, () => {
      c.setPage(p);
      ctx.changed();
    });
    r.querySelector(".l")?.setAttribute("data-no-i18n", "");
    r.title = "Klik kanan untuk ganti nama, duplikat, pindahkan layar atau hapus";
    r.classList.toggle("ctx", ui.confirmPage === p);
    r.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      pageActions(ctx, p, e.clientX, e.clientY);
    });
    r.addEventListener("keydown", (e) => {
      if (e.key === "F2") ui.renamingPage = p;
      else if (e.key === "Delete" && list.length > 1) ui.confirmPage = p;
      else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        const q = r.getBoundingClientRect();
        pageActions(ctx, p, q.left + 24, q.bottom);
      } else return;
      e.preventDefault();
      e.stopPropagation();
      ctx.changed();
    });
    out.push(r);
    if (ui.confirmPage === p) out.push(pageConfirm(ctx, p, count(p)));
  }
  if (ui.adding) {
    const input = el("input", "vin dws-page-new");
    input.placeholder = "Page name, Enter";
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape" || (e.key === "Enter" && !input.value.trim())) {
        ui.adding = false;
        return ctx.changed();
      }
      if (e.key !== "Enter") return;
      const name = input.value.trim();
      ui.adding = false;
      if (!list.includes(name)) {
        c.remember();
        doc.pages = [...list, name];
        c.commit();
      }
      c.setPage(name);
      ctx.changed();
    });
    out.push(input);
  }
  return out;
}
