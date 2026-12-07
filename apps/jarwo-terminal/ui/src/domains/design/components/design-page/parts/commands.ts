// Ctrl+K on the canvas: every action, screen, page and component by name.
import { toast } from "@shared/ui/organisms/toast/toast";
import type { Tool } from "../../canvas/canvas";
import type { Command } from "../../menus/command-menu";
import { exportDesign } from "../../share/share-dialog";
import { addInstance, alignSelected, groupSelected, makeComponentOf, tidy, ungroupSelected } from "../actions";
import type { PageCtx } from "../context";

export function commands(ctx: PageCtx): Command[] {
  const { canvas } = ctx;
  const doc = canvas.doc;
  const use = (t: Tool) => () => canvas.setTool(t);
  const list: Command[] = [
    { label: "Select tool", hint: "V", run: use("select") },
    { label: "Create frame", hint: "F", run: use("frame") },
    { label: "Create section", hint: "Shift+S", run: use("section") },
    { label: "Rectangle", hint: "R", run: use("rect") },
    { label: "Ellipse", hint: "O", run: use("ellipse") },
    { label: "Star", run: use("star") },
    { label: "Polygon", run: use("polygon") },
    { label: "Arrow", hint: "Shift+L", run: use("arrow") },
    { label: "Pen", hint: "P", run: use("pen") },
    { label: "Text", hint: "T", run: use("text") },
    { label: "Comment", hint: "C", run: use("comment") },
    { label: "Create component", hint: "Ctrl+Alt+K", run: () => makeComponentOf(canvas) },
    { label: "Group selection", hint: "Ctrl+G", run: () => groupSelected(canvas) },
    { label: "Ungroup", hint: "Ctrl+Shift+G", run: () => ungroupSelected(canvas) },
    ...(["left", "hcenter", "right", "top", "vcenter", "bottom"] as const).map((how) => ({ label: `Align ${how === "hcenter" ? "horizontal centres" : how === "vcenter" ? "vertical centres" : how}`, run: () => alignSelected(canvas, how) })),
    { label: "Tidy screens", run: () => tidy(canvas) },
    { label: "Fit all", hint: "Ctrl+0", run: () => canvas.fit() },
    { label: "Manage variables", run: ctx.openVariables },
    { label: "Preview in browser", hint: "Ctrl+Alt+P", run: ctx.preview },
    { label: "Export", run: () => exportDesign(ctx.store, ctx.s.workspace, ctx.s.name, canvas.doc, ctx.host, toast) },
    { label: "Ask an agent about this…", run: () => ctx.send().openNow() },
  ];
  for (const p of doc.pages ?? []) list.push({ label: `Go to page: ${p}`, run: () => {
    canvas.setPage(p);
    ctx.drawSide();
  } });
  for (const s of doc.screens) list.push({ label: `Go to screen: ${s.name}`, run: () => {
    canvas.select(s.id);
    canvas.focus(s.id);
    ctx.drawSide();
  } });
  for (const k of doc.components ?? []) list.push({ label: `Insert component: ${k.name}`, run: () => addInstance(canvas, k.id) });
  return list;
}
