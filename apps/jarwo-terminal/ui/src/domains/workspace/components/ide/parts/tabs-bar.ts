// The open files as tabs: a dot when unsaved, "!" on a conflict, ✕ to close.
import { el } from "@shared/helpers/dom";
import type { IdeCtx } from "../context";

export function paintTabs(ctx: IdeCtx): void {
  const docs = ctx.ed()?.docs;
  ctx.els.tabsBar.replaceChildren(...ctx.tabs.list().map((t) => {
    const doc = docs?.open.get(t.path);
    const b = el("div", `tab${t === ctx.tabs.active ? " on" : ""}`);
    b.title = t.path;
    b.append(el("span", "l", `${t.kind === "diff" ? "Δ " : ""}${t.path.split("/").pop()}`));
    const bytes = t.kind === "plugin" ? ctx.plugins.bytes(t.path) : null;
    if (t.kind !== "diff" && (bytes ? bytes.dirty : doc && docs!.dirty(doc))) b.append(el("i", "ide-dirty"));
    if (doc?.conflict || bytes?.conflict) b.append(el("i", "ide-conflict", "!"));
    const x = el("button", "x", "✕");
    x.type = "button";
    x.title = "Tutup (Ctrl+W)";
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      ctx.closeTab(t);
    });
    b.append(x);
    b.addEventListener("click", () => ctx.show(t));
    return b;
  }));
}
