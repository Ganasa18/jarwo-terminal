// The Kanvas's keyboard: tools, undo, copy, group, zoom, nudge.
import { groupSelected, makeComponentOf, ungroupSelected } from "../../design-page/actions";
import type { DrawCanvas, Tool } from "../canvas";
import { finishPen } from "../tools/pen";
import { editText } from "../tools/text-edit";
import { toggleReference } from "../../references/refs-panel";

/** Ctrl+V waits this long for a picture on the clipboard before pasting layers. */
const PASTE_WAIT = 60;
let pasting = 0;
/** A picture was pasted: the layers on Buddy's clipboard are not. */
export function cancelLayerPaste(): void {
  window.clearTimeout(pasting);
}

const KEYS: Record<string, Tool> = { v: "select", f: "frame", s: "slice", r: "rect", o: "ellipse", l: "line", t: "text", h: "hand", p: "pen", c: "comment" };

export function keyDown(c: DrawCanvas, e: KeyboardEvent): void {
  if (e.key === "Alt" && c.active) {
    c.alt = true;
    c.paintOverlay();
    e.preventDefault();
  }
  if (!c.active || c.editing) return;
  if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
  if (c.pen) {
    if (e.key === "Enter" || e.key === "Escape") {
      e.preventDefault();
      return finishPen(c, false);
    }
  }
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (e.code === "Space") {
    c.space = true;
    e.preventDefault();
    return;
  }
  let done = true;
  if (mod && k === "z" && !e.shiftKey) c.undo();
  else if (mod && (k === "y" || (k === "z" && e.shiftKey))) c.redo();
  else if (mod && e.altKey && k === "k") makeComponentOf(c);
  else if (mod && k === "g" && e.shiftKey) ungroupSelected(c);
  else if (mod && k === "g") groupSelected(c);
  else if (mod && k === "a") selectSiblings(c);
  else if (e.shiftKey && k === "s") c.setTool("section");
  else if (e.shiftKey && k === "l") c.setTool("arrow");
  else if (e.shiftKey && k === "p") c.setTool("pencil");
  else if (e.shiftKey && k === "r") c.precision.toggleRulers();
  else if (e.shiftKey && k === "g" && !mod) c.precision.toggleGrids();
  else if (mod && k === "c") {
    c.copy();
    // The system clipboard gets the layers' names: an older screenshot there would
    // otherwise win the next Ctrl+V over the layers just copied.
    const names = c.clip.map((n) => n.name ?? n.type).join("\n");
    if (names) void navigator.clipboard?.writeText(names).catch(() => {});
  } else if (mod && k === "v") {
    // The browser's paste event must still come: a picture from outside wins. WebView2
    // does not always send one when no text field has focus: then the clipboard is read.
    window.clearTimeout(pasting);
    pasting = window.setTimeout(() => {
      const read = c.pastePicture;
      if (!read) return c.paste();
      void read().then((placed) => placed || c.paste(), () => c.paste());
    }, PASTE_WAIT);
    return;
  } else if (mod && e.shiftKey && k === "f") toggleReference(c);
  else if (mod && k === "d") {
    c.copy();
    c.paste();
  } else if (mod && (k === "=" || k === "+")) c.zoomBy(1.2);
  else if (mod && k === "-") c.zoomBy(1 / 1.2);
  else if (mod && k === "0") c.fit();
  else if (e.shiftKey && k === "a") c.autoLayout();
  else if (k === "delete" || k === "backspace") {
    if (!c.sections.removeSelected()) c.remove();
  }
  else if (k === "escape" && c.anchors) {
    c.anchors = "";
    c.paintOverlay();
  } else if (k === "escape") c.select(c.selected.includes("/") ? c.selected.split("/")[0] : c.parentOf()?.id ?? "");
  else if (k === "enter" && c.node()?.type === "text") editText(c, c.selected);
  else if (k.startsWith("arrow") && c.free().length) {
    c.remember();
    const step = e.shiftKey ? 10 : 1;
    for (const b of c.free()) {
      const n = c.node(b.id);
      if (!n) continue;
      n.x += k === "arrowleft" ? -step : k === "arrowright" ? step : 0;
      n.y += k === "arrowup" ? -step : k === "arrowdown" ? step : 0;
    }
    c.commit();
  } else if (!mod && !e.altKey && KEYS[k]) c.setTool(KEYS[k]);
  else done = false;
  if (done) e.preventDefault();
}

function selectSiblings(c: DrawCanvas): void {
  const list = c.parentOf()?.children ?? c.currentScreen()?.children ?? [];
  if (!list.length) return;
  c.selected = list[0].id;
  c.extra.clear();
  for (const n of list.slice(1)) c.extra.add(n.id);
  c.paintOverlay();
  c.hooks.selection();
}
