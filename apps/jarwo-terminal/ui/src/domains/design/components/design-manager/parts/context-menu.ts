// Right-click on a design: open, rename, duplicate, use in a Review UI, delete.
import { el } from "@shared/helpers/dom";
import type { DesignInfo } from "../../../api";
import { icon } from "../../menus/menus";
import type { ListCtx } from "../context";
import { askDelete } from "./delete-dialogs";
import { GLYPH } from "./dialog";

/** Opens the menu at (x, y) inside the list; returns it. */
export function contextMenu(ctx: ListCtx, d: DesignInfo, x: number, y: number): HTMLElement {
  const { h, list } = ctx;
  const m = el("div", "dmg-ctx");
  m.setAttribute("role", "menu");
  const item = (glyph: string, text: string, key: string, run: () => void, danger = false) => {
    const b = el("button", `dmg-it${danger ? " danger" : ""}`);
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.append(icon(glyph), el("span", "", text));
    if (key) b.append(el("em", "", key));
    b.addEventListener("click", run);
    return b;
  };
  const place = () => {
    const w = m.offsetWidth, hgt = m.offsetHeight;
    m.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
    m.style.top = `${Math.max(8, Math.min(y, innerHeight - hgt - 8))}px`;
  };
  /** Pick a blueprint when there are several; one is used straight away. */
  const useIn = async () => {
    const blueprints = await list.blueprints();
    if (!blueprints.length) {
      h.toast("Belum ada blueprint di workspace ini");
      return ctx.closeMenu();
    }
    const link = async (bp: string) => { if (!(await list.useIn(bp, d))) ctx.closeMenu(); };
    if (blueprints.length === 1) return link(blueprints[0].name);
    m.replaceChildren(el("div", "dmg-cap", "Pakai di Review UI blueprint…"), ...blueprints.map((bp) => item(GLYPH.use, bp.name, d.used_by.includes(bp.name) ? "dipakai" : "", () => void link(bp.name))));
    place();
  };
  m.replaceChildren(
    el("div", "dmg-cap", d.name),
    item(GLYPH.open, "Buka", "Enter", () => { h.open(d.name); ctx.close(); }),
    item(GLYPH.rename, "Ganti nama", "F2", () => list.startRename(d.name)),
    item(GLYPH.copy, "Duplikat", "", () => void list.duplicate(d).then((ok) => { if (!ok) ctx.closeMenu(); })),
    item(GLYPH.use, "Pakai di Review UI", "", () => void useIn()),
    el("hr"),
    item(GLYPH.trash, "Hapus desain…", "Del", () => { ctx.close(); askDelete(ctx, d); }, true),
  );
  ctx.pop.append(m);
  place();
  m.querySelector<HTMLButtonElement>("button")?.focus();
  return m;
}
