// The floating tool bar at the bottom of the canvas, as in Figma: Move, Frame,
// Shape, Pen and Text each a button with a small arrow for its list (the icon
// takes the tool picked last), then Comment, then the agent: "Ask agent about
// <layer>" while something is selected. A list closes on Esc or a click
// elsewhere.
import { el } from "@shared/helpers/dom";
import type { Tool } from "../../canvas/canvas";
import { icon } from "../../menus/menus";
import type { PageCtx } from "../context";
import { addImage } from "../actions";

/** A tool, or (with `run`) an action that sits in a tool's list. */
interface ToolItem {
  tool: Tool;
  label: string;
  key: string;
  d: string;
  run?: (ctx: PageCtx) => void;
}
const item = (tool: Tool, label: string, key: string, d: string, run?: ToolItem["run"]): ToolItem => ({ tool, label, key, d, run });

const SELECT = item("select", "Move", "V", "M5 3l14 7-6 2-2 6z");
const HAND = item("hand", "Hand tool", "H", "M8 12V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7s-5-2-7-5l-1.5-2.5a1.5 1.5 0 0 1 2.5-1.6L8 13");
const FRAME = item("frame", "Frame", "F", "M8 3v18M16 3v18M3 8h18M3 16h18");
const SECTION = item("section", "Section", "Shift+S", "M3 8V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z");
const SLICE = item("slice", "Slice", "S", "M4 20L20 4M8 4h12v12");
const SHAPES = [
  item("rect", "Rectangle", "R", "M4 5h16v14H4z"),
  item("line", "Line", "L", "M5 19L19 5"),
  item("arrow", "Arrow", "Shift+L", "M5 19L19 5M10 5h9v9"),
  item("ellipse", "Ellipse", "O", "M12 6c4.4 0 8 2.7 8 6s-3.6 6-8 6-8-2.7-8-6 3.6-6 8-6z"),
  item("polygon", "Polygon", "", "M12 3l8 5v8l-8 5-8-5V8z"),
  item("star", "Star", "", "M12 3l2.7 5.6 6.1.8-4.5 4.2 1.2 6L12 16.7 6.5 19.6l1.2-6L3.2 9.4l6.1-.8z"),
  item("select", "Image", "", "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4", (ctx) => ctx.pickImage((url, w, h) => addImage(ctx.canvas, url, w, h))),
];
const PEN = item("pen", "Pen", "P", "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3");
const PENCIL = item("pencil", "Pencil", "Shift+P", "M4 18c3-6 5 2 8-4s5 1 8-3");
const TEXT = item("text", "Text", "T", "M5 6V4h14v2M12 4v16M9 20h6");
const TEXT_PATH = item("textpath", "Text on path", "", "M4 17c4-8 12-8 16 0M9 8l1-3h4l1 3");
const COMMENT = item("comment", "Comment", "C", "M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.2A8 8 0 1 1 20 11.5z");
const AGENT = "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z";

const GROUPS: { key: string; label: string; items: ToolItem[] }[] = [
  { key: "move", label: "Move tools", items: [SELECT, HAND] },
  { key: "frame", label: "Frame tools", items: [FRAME, SECTION, SLICE] },
  { key: "shape", label: "Shape tools", items: SHAPES },
  { key: "pen", label: "Pen tools", items: [PEN, PENCIL] },
  { key: "text", label: "Text tools", items: [TEXT, TEXT_PATH] },
];

function toolButton(it: ToolItem, on: boolean, run: () => void): HTMLButtonElement {
  const b = el("button", `dw-t${on ? " on" : ""}`);
  b.type = "button";
  b.setAttribute("aria-label", it.key ? `${it.label} (${it.key})` : it.label);
  b.dataset.tip = it.key ? `${it.label}  ${it.key}` : it.label;
  b.append(icon(it.d));
  b.addEventListener("click", run);
  return b;
}

/** The bar, with the group lists it remembers (which tool each shows, which is open). */
export function toolBar(ctx: PageCtx, bar: HTMLElement): { draw(): void } {
  const picked = new Map<string, ToolItem>(GROUPS.map((g) => [g.key, g.items[0]]));
  let openGroup = "";
  const { canvas } = ctx;
  const shut = () => {
    if (!openGroup) return false;
    openGroup = "";
    draw();
    return true;
  };
  document.addEventListener("pointerdown", (e) => {
    if (openGroup && !bar.contains(e.target as Node)) shut();
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && shut()) e.stopPropagation();
  }, true);

  const use = (it: ToolItem) => {
    openGroup = "";
    if (it.run) {
      draw();
      return it.run(ctx);
    }
    canvas.setTool(it.tool);
  };

  function group(key: string): HTMLElement {
    const g = GROUPS.find((x) => x.key === key)!;
    // A tool of the group chosen elsewhere (a shortcut) shows on its button.
    const active = g.items.find((x) => !x.run && x.tool === canvas.tool);
    if (active) picked.set(key, active);
    const shown = picked.get(key)!;
    const wrap = el("span", "dw-grp");
    const chev = el("button", `dw-chev${openGroup === key ? " on" : ""}`);
    chev.type = "button";
    chev.setAttribute("aria-label", g.label);
    chev.setAttribute("aria-expanded", String(openGroup === key));
    chev.dataset.tip = g.label;
    chev.innerHTML = '<svg viewBox="0 0 10 10"><path d="M2 4l3 3 3-3"/></svg>';
    chev.addEventListener("click", () => {
      openGroup = openGroup === key ? "" : key;
      draw();
    });
    wrap.append(toolButton(shown, !!active, () => use(shown)), chev);
    if (openGroup === key) {
      const menu = el("div", "dw-menu");
      for (const it of g.items) {
        const row = el("button", it === shown ? "on" : "");
        row.type = "button";
        row.append(icon(it.d), el("span", "", it.label), el("em", "", it.key));
        row.addEventListener("click", () => {
          if (!it.run) picked.set(key, it);
          use(it);
        });
        menu.append(row);
      }
      wrap.append(menu);
    }
    return wrap;
  }

  /** The agent: about the selection when there is one. */
  function agent(): HTMLButtonElement {
    const n = canvas.node();
    const b = el("button", `dw-ask${n ? " named" : ""}`);
    b.type = "button";
    b.append(icon(AGENT));
    if (n) b.append(el("span", "", `Ask agent about ${n.name}`));
    else b.dataset.tip = "Ask the agent";
    b.setAttribute("aria-label", n ? `Ask agent about ${n.name}` : "Ask the agent");
    b.addEventListener("click", () => ctx.askAgent());
    return b;
  }

  function draw(): void {
    bar.replaceChildren();
    bar.hidden = !ctx.s.name;
    bar.append(...GROUPS.map((g) => group(g.key)), toolButton(COMMENT, canvas.tool === "comment", () => use(COMMENT)), el("span", "dw-bar-sep"), agent());
  }
  return { draw };
}
