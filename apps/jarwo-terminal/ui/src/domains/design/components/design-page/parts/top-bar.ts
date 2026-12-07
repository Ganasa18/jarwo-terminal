// The bar over the canvas: the design list (kept in place: an open list would
// be lost if it moved), undo/redo, zoom and the save dot on the left; tidy,
// colour mode, variables, preview, export and the right column's two panels
// on the right.
import { el } from "@shared/helpers/dom";
import { toast } from "@shared/ui/organisms/toast/toast";
import { switchModes } from "../../../model/document";
import { icon, iconButton, ICONS } from "../../menus/menus";
import { exportDesign } from "../../share/share-dialog";
import { tidy } from "../actions";
import type { PageCtx } from "../context";

export function topBar(ctx: PageCtx, top: HTMLElement, manager: { el: HTMLElement; set(label: string, workspace: string): void }): { draw(): void } {
  const leftPill = el("div", "dw-pill");
  leftPill.dataset.drag = "";
  const { canvas, files } = ctx;
  function draw(): void {
    const { s } = ctx;
    manager.set(s.name || "Canvas", s.workspace.split(/[\\/]/).filter(Boolean).pop() ?? "");
    const tools: HTMLElement[] = [manager.el];
    if (s.name) {
      tools.push(el("span", "dw-sep"), iconButton(ICONS.undo, "Undo (Ctrl+Z)", () => canvas.undo()), iconButton(ICONS.redo, "Redo (Ctrl+Y)", () => canvas.redo()));
      const zoom = el("button", "dw-zoom", `${Math.round(canvas.view.s * 100)}%`);
      zoom.type = "button";
      zoom.title = "Fit all (Ctrl 0)";
      zoom.addEventListener("click", () => canvas.fit());
      const dot = el("i", `dw-saved${s.status.startsWith("failed") ? " bad" : s.status === "saving…" ? " busy" : ""}`);
      dot.title = s.status || "saved";
      tools.push(zoom, dot);
      if (canvas.scope) {
        const back = el("button", "dw-back");
        back.type = "button";
        back.append(icon(ICONS.back), el("span", "", "Back to canvas"));
        back.addEventListener("click", () => canvas.openComponent(""));
        tools.push(back);
      }
    }
    tools.push(Object.assign(el("span", "dw-gap")));
    if (s.name) {
      if (!canvas.scope) tools.push(iconButton(ICONS.tidy, "Tidy: lay out every screen in rows", () => tidy(canvas)));
      // The switch only for the design's own modes: dark is a screen of its own, not a toggle.
      const modes = switchModes(canvas.doc);
      const shownMode = modes.includes(canvas.doc.preview ?? "light") ? canvas.doc.preview ?? "light" : "light";
      if (modes.length > 1) tools.push(iconButton(ICONS.mode, `Colour mode: ${shownMode}. Click for the next.`, () => {
        canvas.doc.preview = modes[(modes.indexOf(shownMode) + 1) % modes.length];
        canvas.render();
        files.save();
        draw();
      }, shownMode !== "light"));
      tools.push(iconButton(ICONS.variables, "Variables: colours, numbers, text styles, modes", ctx.openVariables));
      tools.push(iconButton(ICONS.play, "Preview in the browser: links, motions, hover and press work (Ctrl+Alt+P)", ctx.preview));
      tools.push(iconButton(ICONS.export, "Export: one HTML file, or React components", () => exportDesign(ctx.store, s.workspace, s.name, canvas.doc, ctx.host, toast)));
      tools.push(el("span", "dw-sep"));
    }
    const panelIcon = (chat: boolean, d: string, label: string) => iconButton(d, label, () => {
      const panel = ctx.panel();
      if (ctx.columnOn() && panel.chatOn === chat) return ctx.setColumn(false);
      panel.choose(chat);
      if (!ctx.columnOn()) ctx.setColumn(true);
      else draw();
    }, ctx.columnOn() && ctx.panel().chatOn === chat);
    tools.push(panelIcon(false, ICONS.inspector, "Inspector"), panelIcon(true, ICONS.chat, "Agent chat"));
    const gap = tools.findIndex((t) => t.classList.contains("dw-gap"));
    // The design list stays put: an open list would be lost if it moved.
    while (manager.el.nextSibling) manager.el.nextSibling.remove();
    if (manager.el.parentElement !== leftPill) leftPill.replaceChildren(manager.el);
    leftPill.append(...tools.slice(1, gap));
    const right = el("div", "dw-pill");
    right.append(...tools.slice(gap + 1));
    if (top.firstElementChild !== leftPill) top.replaceChildren(leftPill);
    while (leftPill.nextSibling) leftPill.nextSibling.remove();
    top.append(el("span", "dw-gap"), right);
  }
  return { draw };
}
