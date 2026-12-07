// The list's rows: a design (click opens, right-click for more), a design
// being renamed, and a design in the archive.
import { designMark } from "@domains/pipeline/components/review";
import { el } from "@shared/helpers/dom";
import { timeAgo } from "@shared/helpers/time";
import { pill } from "@shared/ui/atoms/pill/pill";
import type { ArchivedDesign, DesignInfo } from "../../../api";
import { meta, type ListCtx } from "../context";
import { btn } from "./dialog";
import { askDelete } from "./delete-dialogs";

export function designRow(ctx: ListCtx, d: DesignInfo): HTMLElement {
  const { h, list } = ctx;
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
  r.addEventListener("click", () => { h.open(d.name); ctx.close(); });
  r.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    ctx.openMenu(d, r, e.clientX, e.clientY);
  });
  r.addEventListener("keydown", (e) => {
    if (e.key === "F2") { e.preventDefault(); list.startRename(d.name); }
    else if (e.key === "Delete") { e.preventDefault(); ctx.close(); askDelete(ctx, d); }
    else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const q = r.getBoundingClientRect();
      ctx.openMenu(d, r, q.left + 40, q.bottom);
    }
  });
  return r;
}

export function renameRow(ctx: ListCtx, d: DesignInfo): HTMLElement {
  const { list } = ctx;
  const r = el("div", "dmg-row on dmg-renaming");
  const field = el("input", "vin");
  field.value = d.name;
  field.setAttribute("aria-label", `Nama baru untuk ${d.name}`);
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); void list.rename(d.name, field.value.trim()); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); list.cancelRename(); }
  });
  field.addEventListener("blur", () => { if (list.state.value.renaming === d.name) void list.rename(d.name, field.value.trim()); });
  r.append(designMark(d.accent), field);
  setTimeout(() => { field.focus(); field.select(); });
  return r;
}

export function archivedRow(ctx: ListCtx, a: ArchivedDesign): HTMLElement {
  const r = el("div", "dmg-row dmg-archived");
  const text = el("span", "dmg-text");
  text.append(el("b", "", a.name), el("small", "", `diarsipkan ${timeAgo(a.archived_ms)}`));
  r.title = a.name;
  r.append(designMark(null), text, btn("Pulihkan", "btn sm", () => void ctx.list.restore(a)));
  return r;
}
