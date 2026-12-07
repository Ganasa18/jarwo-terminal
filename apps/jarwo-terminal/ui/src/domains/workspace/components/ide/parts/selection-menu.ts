// Lines selected in the editor: ask the agent about them, ask for a change,
// or copy "path:lines".
import { el } from "@shared/helpers/dom";
import type * as Monaco from "monaco-editor";
import type { IdeCtx } from "../context";

export function selectionMenu(ctx: IdeCtx, sel: Monaco.Selection): void {
  const { float, editorHost } = ctx.els;
  const editor = ctx.ed()?.editor;
  const active = ctx.tabs.active;
  if (!editor || sel.isEmpty() || !active) {
    float.hidden = true;
    return;
  }
  const at = editor.getScrolledVisiblePosition(sel.getEndPosition());
  if (!at) return;
  const lines = sel.startLineNumber === sel.endLineNumber ? `${sel.startLineNumber}` : `${sel.startLineNumber}-${sel.endLineNumber}`;
  const ref = `${active.path}:${lines}`;
  const item = (label: string, run: () => void) => {
    const b = el("button", "", label);
    b.type = "button";
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      float.hidden = true;
      run();
    });
    return b;
  };
  float.replaceChildren(
    item("Tanya agen", () => ctx.toChat(`${ref} `)),
    item("Minta ubah…", () => ctx.toChat(`Di ${ref}, ubah: `)),
    item("Salin path:baris", () => void navigator.clipboard?.writeText(ref)),
  );
  float.style.left = `${Math.min(at.left + 60, editorHost.clientWidth - 280)}px`;
  float.style.top = `${at.top + at.height + 6}px`;
  float.hidden = false;
}
