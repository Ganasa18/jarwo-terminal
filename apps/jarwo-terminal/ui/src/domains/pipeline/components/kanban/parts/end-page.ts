// Every card is done: what is not perfect yet, each to be made into a task or
// left as it is. It held no card up (domains/pipeline/versions.rs, left).
import { el } from "@shared/helpers/dom";
import type { Open } from "../../../model/versions";
import type { KanbanCtx } from "../context";
import { link } from "./toolbar";
import { makeTask } from "./versions";

export function endPage(ctx: KanbanCtx, open: Open[]): HTMLElement {
  const all = (action: "task" | "accept") => () => void ctx.run(() => ctx.store.backend.flowLeft(ctx.root, ctx.name, action));
  const page = el("div", "flow-plan flow-end");
  const head = el("header");
  head.append(
    el("h2", "", "Semua kartu selesai"),
    el("p", "sp-dim", open.length === 1 ? "Satu hal ini belum sempurna. Dicatat di sini dan tidak menahan kartu lain." : `${open.length} hal ini belum sempurna. Dicatat di sini dan tidak menahan kartu lain.`),
  );
  const list = el("div");
  for (const x of open) {
    const row = el("div", "flow-plan-row");
    row.append(el("b", "no-i18n", x.unit.name), el("span", "", x.text), link(ctx, "Jadikan tugas", makeTask(ctx, x)));
    list.append(row);
  }
  const acts = el("div", "flow-actions");
  acts.append(
    ctx.button(open.length === 1 ? "Kerjakan" : "Kerjakan semuanya", all("task"), true),
    ctx.button("Terima begini", all("accept")),
    link(ctx, "Lihat papan", () => { ctx.ui.endSeen = true; ctx.redraw(); }),
  );
  page.append(head, list, acts);
  return page;
}
