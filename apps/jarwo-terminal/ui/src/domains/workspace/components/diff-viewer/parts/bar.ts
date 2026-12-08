// Under the viewer's top: Hunk / Split / Inline (Split needs a wide pane),
// ↑ ↓ through the changes, and the lines added and removed. In File view it
// says what is shown instead of the modes.
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import type { DiffMode, DiffView } from "../../../hooks/use-diff-view";
import type { DiffFile } from "../../../model/diff-rows";
import type { ViewerCtx } from "../context";
import { segment } from "./controls";

const UP = "M6 15l6-6 6 6";
const DOWN = "M6 9l6 6 6-6";

export interface BarState {
  mode: DiffMode;
  narrow: boolean;
  /** Which change ↑ ↓ is on (0-based), of how many. */
  at: number;
  count: number;
  go(step: number): void;
}

function navButton(path: string, label: string, run: () => void, off: boolean): HTMLButtonElement {
  const b = el("button", "dv-nav-b");
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.disabled = off;
  b.append(icon(path));
  b.addEventListener("click", run);
  return b;
}

export function barRow(ctx: ViewerCtx, v: DiffView, file: DiffFile, s: BarState): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (v.look === "diff") {
    const wide = "Pane terlalu sempit untuk berdampingan";
    out.push(segment([
      { label: "Hunk", on: s.mode === "hunk", run: () => ctx.view.setMode("hunk") },
      { label: "Split", on: s.mode === "split", off: s.narrow, title: s.narrow ? wide : "Sebelum dan sesudah berdampingan", run: () => ctx.view.setMode("split") },
      { label: "Inline", on: s.mode === "inline", run: () => ctx.view.setMode("inline") },
    ], "dv-modes"));
    if (s.count) {
      const nav = el("div", "dv-nav");
      nav.append(navButton(UP, "Perubahan sebelumnya", () => s.go(-1), s.count < 2), navButton(DOWN, "Perubahan berikutnya", () => s.go(1), s.count < 2), el("span", "", `Perubahan ${s.at + 1} dari ${s.count}`));
      out.push(nav);
    }
  } else {
    out.push(el("span", "dv-note", v.blame ? (v.blameOf ? "Siapa terakhir mengubah tiap baris" : "Membaca blame…") : "File seperti sekarang · baris yang berubah ditandai"));
  }
  out.push(el("span", "fill"), el("span", "add no-i18n", `+${file.add}`), el("span", "del no-i18n", `−${file.del}`));
  return out;
}
