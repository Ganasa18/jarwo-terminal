// The right column: the target platform, the documents planned (and which
// are written), and the stack.
import { el } from "@shared/helpers/dom";
import { sideRow } from "@shared/ui/molecules/side-list/side-list";
import type { SpecCtx } from "../context";
import { platformLabel } from "./platform-picker";

export function drawPlan(ctx: SpecCtx, right: HTMLElement): void {
  const spec = ctx.s.spec!;
  const s = spec.state;
  const written = new Set(spec.files.map((f) => f.file));
  if (s.platform) right.append(el("div", "sp-t", `Target · ${platformLabel(s.platform)}`));
  right.append(el("h3", "", s.docs.length ? `${s.docs.length} dokumen ${s.stage === "selesai" ? "" : "akan "}ditulis` : "Rencana dokumen"));
  right.append(el("p", "sp-dim", s.docs.length ? "Bertambah atau berkurang mengikuti jawaban." : "Muncul setelah agen selesai menganalisis."));
  for (const d of s.docs) {
    const done = written.has(d.file);
    const row = sideRow(d.file, done ? "ditulis" : d.note, false, done ? () => void ctx.hook.showDoc(d.file) : undefined);
    if (done) row.classList.add("sp-ok");
    else if (d.note) row.classList.add("sp-new-doc");
    right.append(row);
  }
  if (s.stack.length) {
    right.append(el("div", "sp-t sp-gap", "Stack"));
    const chips = el("div", "sp-chips");
    for (const c of s.stack) chips.append(el("span", "sp-chip", c));
    right.append(chips);
  }
}
