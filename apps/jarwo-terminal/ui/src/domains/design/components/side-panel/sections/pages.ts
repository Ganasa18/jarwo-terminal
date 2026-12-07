// Pages of a design (mockups 05 and 06): rename, duplicate, move a page's
// screens to another, delete. The doc changes here; the caller remembers it
// first, so Ctrl+Z takes it back. The right-click menu for a page row is here too.
import { el } from "@shared/helpers/dom";
import { icon } from "../../menus/menus";
import { newId, pageOf, walk, type DrawDoc, type DrawNode } from "../../../model/document";

const pagesOf = (doc: DrawDoc) => (doc.pages?.length ? doc.pages : ["Page 1"]);
const onPage = (doc: DrawDoc, page: string) => doc.screens.filter((s) => pageOf(doc, s) === page);
/** Where sections and guides without a page live: the first page. */
const sameDefault = (doc: DrawDoc, own: string | undefined, page: string) => (own ?? pagesOf(doc)[0]) === page;

export function uniquePage(doc: DrawDoc, base: string): string {
  const taken = new Set(pagesOf(doc).map((p) => p.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
}

/** False when the new name is empty or another page has it. */
export function renamePage(doc: DrawDoc, from: string, to: string): boolean {
  const name = to.trim();
  const pages = pagesOf(doc);
  if (!name || name === from || !pages.includes(from)) return false;
  if (pages.some((p) => p !== from && p.toLowerCase() === name.toLowerCase())) return false;
  for (const s of onPage(doc, from)) s.page = name;
  for (const sec of doc.sections ?? []) if (sameDefault(doc, sec.page, from)) sec.page = name;
  for (const g of doc.guides ?? []) if (sameDefault(doc, g.page, from)) g.page = name;
  doc.pages = pages.map((p) => (p === from ? name : p));
  return true;
}

/** A copy of the page beside it, every screen with new ids and its own name. */
export function duplicatePage(doc: DrawDoc, page: string): string {
  const pages = pagesOf(doc);
  const name = uniquePage(doc, `${page} salinan`);
  const names = new Set(doc.screens.map((s) => s.name.toLowerCase()));
  const uniqueScreen = (base: string) => {
    let n = `${base} salinan`;
    for (let i = 2; names.has(n.toLowerCase()); i++) n = `${base} salinan ${i}`;
    names.add(n.toLowerCase());
    return n;
  };
  const ids = new Map<string, string>();
  for (const s of onPage(doc, page)) {
    const copy: DrawNode = JSON.parse(JSON.stringify(s));
    walk([copy], (n) => {
      const id = newId();
      ids.set(n.id, id);
      n.id = id;
    });
    copy.page = name;
    copy.name = uniqueScreen(s.name);
    doc.screens.push(copy);
  }
  for (const sec of [...(doc.sections ?? [])]) {
    if (sameDefault(doc, sec.page, page)) doc.sections!.push({ ...sec, id: newId(), page: name });
  }
  // A link to another screen of the page goes to its copy.
  for (const s of doc.screens.filter((x) => x.page === name)) walk([s], (n) => { if (n.link && ids.has(n.link)) n.link = ids.get(n.link); });
  const at = pages.indexOf(page);
  doc.pages = [...pages.slice(0, at + 1), name, ...pages.slice(at + 1)];
  return name;
}

/** Moves every screen of `from` (and its sections) to `to`, right of what is there. */
export function moveScreens(doc: DrawDoc, from: string, to: string): number {
  if (from === to || !pagesOf(doc).includes(to)) return 0;
  const moving = onPage(doc, from);
  if (!moving.length) return 0;
  const there = onPage(doc, to);
  const right = there.length ? Math.max(...there.map((s) => s.x + s.w)) + 200 : 0;
  const left = Math.min(...moving.map((s) => s.x));
  const dx = there.length ? right - left : 0;
  for (const s of moving) {
    s.page = to;
    s.x += dx;
  }
  for (const sec of doc.sections ?? []) {
    if (!sameDefault(doc, sec.page, from)) continue;
    sec.page = to;
    sec.x += dx;
  }
  return moving.length;
}

/** Deletes the page and its screens; the last page stays. */
export function deletePage(doc: DrawDoc, page: string): number {
  const pages = pagesOf(doc);
  if (pages.length < 2 || !pages.includes(page)) return 0;
  const first = pages[0];
  const gone = onPage(doc, page);
  const ids = new Set(gone.map((s) => s.id));
  // Screens and sections on the first page say nothing; keep them there when it goes.
  const rest = pages.filter((p) => p !== page);
  if (page === first) {
    for (const s of doc.screens) if (!s.page) s.page = first;
    for (const sec of doc.sections ?? []) if (!sec.page) sec.page = first;
    for (const g of doc.guides ?? []) if (!g.page) g.page = first;
  }
  doc.screens = doc.screens.filter((s) => !ids.has(s.id));
  doc.sections = (doc.sections ?? []).filter((sec) => sec.page !== page);
  doc.guides = (doc.guides ?? []).filter((g) => g.page !== page);
  doc.comments = (doc.comments ?? []).filter((c) => !ids.has(c.screen));
  doc.pages = rest;
  return gone.length;
}

const GLYPH = {
  rename: "M4 20h4L19 9l-4-4L4 16z",
  copy: "M8 8h12v12H8zM4 16V4h12",
  move: "M5 12h14M13 6l6 6-6 6",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
};

interface PageMenuActions {
  rename(): void;
  duplicate(): void;
  move(to: string): void;
  remove(): void;
}

/** The right-click menu of a page row, at the pointer; closes on a click elsewhere or Escape. */
export function pageMenu(doc: DrawDoc, page: string, x: number, y: number, act: PageMenuActions): void {
  document.querySelector(".dmg-ctx.page-ctx")?.remove();
  const m = el("div", "dmg-ctx page-ctx");
  m.setAttribute("role", "menu");
  const close = () => {
    m.remove();
    document.removeEventListener("pointerdown", away, true);
    document.removeEventListener("keydown", esc, true);
  };
  const away = (e: Event) => { if (!m.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  const item = (glyph: string, text: string, key: string, run: () => void, cls = "", disabled = false) => {
    const b = el("button", `dmg-it${cls ? ` ${cls}` : ""}`);
    b.type = "button";
    b.disabled = disabled;
    b.setAttribute("role", "menuitem");
    b.append(icon(glyph), el("span", "", text));
    if (key) b.append(el("em", "", key));
    b.addEventListener("click", () => { close(); run(); });
    return b;
  };
  const pages = pagesOf(doc);
  const count = onPage(doc, page).length;
  const others = pages.filter((p) => p !== page);
  const main = () => {
    m.replaceChildren(
      el("div", "dmg-cap", `Page · ${page}`),
      item(GLYPH.rename, "Ganti nama", "F2", act.rename),
      item(GLYPH.copy, "Duplikat page", "", act.duplicate),
      (() => {
        const b = el("button", "dmg-it");
        b.type = "button";
        b.disabled = !count || !others.length;
        b.setAttribute("role", "menuitem");
        b.append(icon(GLYPH.move), el("span", "", "Pindahkan layar ke…"));
        if (!others.length) b.append(el("em", "", "satu page"));
        b.addEventListener("click", () => {
          m.replaceChildren(el("div", "dmg-cap", `Pindahkan ${count} layar dari ${page} ke`), ...others.map((p) => item(GLYPH.move, p, String(onPage(doc, p).length), () => act.move(p))));
          place();
          m.querySelector<HTMLButtonElement>("button")?.focus();
        });
        return b;
      })(),
      el("hr"),
      item(GLYPH.trash, "Hapus page", pages.length < 2 ? "page terakhir" : "Del", act.remove, "danger", pages.length < 2),
    );
  };
  const place = () => {
    m.style.left = `${Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8))}px`;
    m.style.top = `${Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8))}px`;
  };
  main();
  // Keys in the menu are not the canvas's (Delete would delete a layer).
  m.addEventListener("keydown", (e) => e.stopPropagation());
  document.body.append(m);
  place();
  m.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  setTimeout(() => {
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
  });
}
