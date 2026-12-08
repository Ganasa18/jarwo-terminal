// The editor's chrome, laid out as in Figma (mockup design/mockup-editor-figma):
// no bar over the canvas. The file row tops the left column (main menu, the
// design list, the save dot); the right column's head holds the session,
// Preview and Export, then the Design | Agent tabs with the zoom. Over the
// canvas only what has no other place: back out of a component, and the
// button that brings a hidden right column back.
import { el } from "@shared/helpers/dom";
import { toast } from "@shared/ui/organisms/toast/toast";
import { switchModes } from "../../../model/document";
import { openCommands } from "../../menus/command-menu";
import { actionMenu as menu, icon, iconButton, ICONS, sessionChip, type MenuItem as Item } from "../../menus/menus";
import { exportDesign } from "../../share/share-dialog";
import { tidy } from "../actions";
import type { PageCtx } from "../context";
import { commands } from "./commands";

export function exportAll(ctx: PageCtx): void {
  exportDesign(ctx.store, ctx.s.workspace, ctx.s.name, ctx.canvas.doc, ctx.host, toast);
}

export function pageChrome(ctx: PageCtx, top: HTMLElement, manager: { el: HTMLElement; set(label: string, workspace: string): void }): { draw(): void; file: HTMLElement; head(): HTMLElement[] } {
  const { canvas, files } = ctx;
  const file = el("div", "dw-file");
  const main = el("span", "dw-mainmenu");
  const dot = el("i", "dw-saved");
  main.append(iconButton(ICONS.menu, "Main menu", () => menu(main, mainItems)));
  file.append(main, manager.el, dot);

  function mainItems(): Item[] {
    const named = !!ctx.s.name;
    const modes = switchModes(canvas.doc);
    const shown = modes.includes(canvas.doc.preview ?? "light") ? canvas.doc.preview ?? "light" : "light";
    return [
      { label: "Undo", hint: "Ctrl Z", run: () => canvas.undo(), off: !named },
      { label: "Redo", hint: "Ctrl Y", run: () => canvas.redo(), off: !named },
      "-",
      { label: "Variables", run: ctx.openVariables, off: !named },
      { label: "Tidy up screens", run: () => tidy(canvas), off: !named || !!canvas.scope },
      ...(modes.length > 1 ? [{ label: `Colour mode: ${shown}`, hint: "next", run: () => {
        canvas.doc.preview = modes[(modes.indexOf(shown) + 1) % modes.length];
        canvas.render();
        files.save();
        draw();
      } }] : []),
      "-",
      { label: "All actions", hint: "Ctrl K", run: () => openCommands(ctx.host, () => commands(ctx)), off: !named },
      { label: ctx.columnOn() ? "Hide right panel" : "Show right panel", hint: "Ctrl \\", run: () => ctx.setColumn(!ctx.columnOn()) },
    ];
  }

  function zoomItems(): Item[] {
    return [
      { label: "Zoom in", hint: "Ctrl +", run: () => canvas.zoomBy(1.25) },
      { label: "Zoom out", hint: "Ctrl −", run: () => canvas.zoomBy(0.8) },
      { label: "Zoom to fit", hint: "Ctrl 0", run: () => canvas.fit() },
      { label: "Zoom to 100%", run: () => canvas.zoomBy(1 / canvas.view.s) },
    ];
  }

  /** The right column's head: who the agent is, Preview, Export; the tabs and the zoom. */
  function head(): HTMLElement[] {
    const panel = ctx.panel();
    const share = el("div", "dpanel-share");
    const pick = ctx.picker();
    const play = iconButton(ICONS.play, "Preview in the browser: links, motions, hover and press work (Ctrl+Alt+P)", ctx.preview);
    const out = el("button", "dpanel-export", "Export");
    out.type = "button";
    out.title = "Export: one HTML file, or React components";
    out.disabled = !ctx.s.name;
    out.addEventListener("click", () => exportAll(ctx));
    share.append(sessionChip(ctx.store, pick), el("span", "dw-gap"), play, out);
    const tabs = panel.tabs();
    const zoom = el("span", "dw-zoomwrap");
    const face = el("button", "dw-zoom");
    face.type = "button";
    face.title = "Zoom";
    face.append(el("span", "", `${Math.round(canvas.view.s * 100)}%`), icon(ICONS.caret));
    face.addEventListener("click", () => menu(zoom, zoomItems));
    zoom.append(face);
    // Put away from the panel itself, not only from ☰ and Ctrl+\ (a window may not pass that key on).
    const hide = iconButton(ICONS.panel, "Hide right panel (Ctrl+\\)", () => ctx.setColumn(false));
    tabs.append(el("span", "dw-gap"), zoom, hide);
    return [share, tabs];
  }

  function draw(): void {
    const { s } = ctx;
    manager.set(s.name || "Canvas", s.workspace.split(/[\\/]/).filter(Boolean).pop() ?? "");
    dot.className = `dw-saved${s.status.startsWith("failed") ? " bad" : s.status === "saving…" ? " busy" : ""}`;
    dot.title = s.status || "saved";
    dot.hidden = !s.name;
    const over: HTMLElement[] = [];
    if (s.name && canvas.scope) {
      const back = el("button", "dw-back");
      back.type = "button";
      back.append(icon(ICONS.back), el("span", "", "Back to canvas"));
      back.addEventListener("click", () => canvas.openComponent(""));
      over.push(back);
    }
    over.push(el("span", "dw-gap"));
    if (!ctx.columnOn()) over.push(iconButton(ICONS.panel, "Show right panel (Ctrl+\\)", () => ctx.setColumn(true)));
    top.replaceChildren(...over);
    top.hidden = over.length === 1;
    ctx.panel().paintHead();
  }
  return { draw, file, head };
}
