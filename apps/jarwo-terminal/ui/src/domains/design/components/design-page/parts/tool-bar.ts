// The floating tool bar at the bottom of the canvas. Tools that belong
// together share a button (mockup kanvas-toolbar-grup.png, A): the icon
// takes the tool shown on it, the small arrow opens the list; the one picked
// last stays.
import { el } from "@shared/helpers/dom";
import type { Tool } from "../../canvas/canvas";
import type { PageCtx } from "../context";
import { addImage, makeComponentOf } from "../actions";

const SVG = "http://www.w3.org/2000/svg";
type ToolItem = [Tool, string, string, string];

const SHAPES: ToolItem[] = [
  ["rect", "Rectangle", "R", "M4 5h16v14H4z"],
  ["ellipse", "Ellipse", "O", "M12 6c4.4 0 8 2.7 8 6s-3.6 6-8 6-8-2.7-8-6 3.6-6 8-6z"],
  ["line", "Line", "L", "M5 19L19 5"],
  ["arrow", "Arrow", "Shift+L", "M5 19L19 5M10 5h9v9"],
  ["star", "Star", "", "M12 3l2.7 5.6 6.1.8-4.5 4.2 1.2 6L12 16.7 6.5 19.6l1.2-6L3.2 9.4l6.1-.8z"],
  ["polygon", "Polygon", "", "M12 3l8 5v8l-8 5-8-5V8z"],
];
const SELECT: ToolItem = ["select", "Select", "V", "M5 3l14 7-6 2-2 6z"];
const FRAME: ToolItem = ["frame", "Frame", "F", "M8 3v18M16 3v18M3 8h18M3 16h18"];
const SECTION: ToolItem = ["section", "Section", "Shift+S", "M3 8V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"];
const PEN: ToolItem = ["pen", "Pen", "P", "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3"];
const PENCIL: ToolItem = ["pencil", "Pencil", "Shift+P", "M4 18c3-6 5 2 8-4s5 1 8-3"];
const SLICE: ToolItem = ["slice", "Slice", "S", "M4 20L20 4M8 4h12v12"];
const TEXT_PATH: ToolItem = ["textpath", "Text on path", "", "M4 17c4-8 12-8 16 0M9 8l1-3h4l1 3"];
const TEXT: ToolItem = ["text", "Text", "T", "M5 6V4h14v2M12 4v16M9 20h6"];
const COMMENT: ToolItem = ["comment", "Comment", "C", "M5 5h14v11H9l-4 4z"];
const HAND: ToolItem = ["hand", "Pan", "H / space", "M8 12V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7s-5-2-7-5l-1.5-2.5a1.5 1.5 0 0 1 2.5-1.6L8 13"];
const IMAGE = "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4";
const COMPONENT = "M12 3l4 4-4 4-4-4zM5 10l4 4-4 4-4-4zM19 10l4 4-4 4-4-4zM12 17l3 3-3 3-3-3z";

const GROUPS: { key: string; label: string; items: ToolItem[] }[] = [
  { key: "frame", label: "Frame tools", items: [FRAME, SECTION, SLICE] },
  { key: "shape", label: "Shapes", items: SHAPES },
  { key: "pen", label: "Pen tools", items: [PEN, PENCIL] },
  { key: "text", label: "Text tools", items: [TEXT, TEXT_PATH] },
];

function toolButton([, label, key, d]: ToolItem, on: boolean, run: () => void, cls = ""): HTMLButtonElement {
  const b = el("button", `dw-t${on ? " on" : ""}${cls}`);
  b.type = "button";
  b.setAttribute("aria-label", key ? `${label} (${key})` : label);
  b.dataset.tip = key ? `${label}  ${key}` : label;
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", d);
  s.append(p);
  b.append(s);
  b.addEventListener("click", run);
  return b;
}

/** The bar, with the group lists it remembers (which tool each shows, which is open). */
export function toolBar(ctx: PageCtx, bar: HTMLElement): { draw(): void } {
  const picked = new Map<string, ToolItem>(GROUPS.map((g) => [g.key, g.items[0]]));
  let openGroup = "";
  const { canvas } = ctx;
  function draw(): void {
    bar.replaceChildren();
    bar.hidden = !ctx.s.name;
    const tool = (item: ToolItem) => toolButton(item, canvas.tool === item[0], () => {
      openGroup = "";
      canvas.setTool(item[0]);
    });
    const group = (key: string) => {
      const g = GROUPS.find((x) => x.key === key)!;
      // A tool of the group chosen elsewhere (a shortcut) shows on its button.
      const active = g.items.find((x) => x[0] === canvas.tool);
      if (active) picked.set(key, active);
      const item = picked.get(key)!;
      const wrap = el("span", "dw-grp");
      const chev = el("button", `dw-chev${openGroup === key ? " on" : ""}`);
      chev.type = "button";
      chev.setAttribute("aria-label", g.label);
      chev.dataset.tip = g.label;
      chev.innerHTML = '<svg viewBox="0 0 10 10"><path d="M2 4l3 3 3-3"/></svg>';
      chev.addEventListener("click", () => {
        openGroup = openGroup === key ? "" : key;
        draw();
      });
      wrap.append(tool(item), chev);
      if (openGroup === key) {
        const menu = el("div", "dw-menu");
        for (const it of g.items) {
          const row = el("button", it === item ? "on" : "");
          row.type = "button";
          row.append(el("span", "", it[1]), el("em", "", it[2]));
          row.addEventListener("click", () => {
            picked.set(key, it);
            openGroup = "";
            canvas.setTool(it[0]);
          });
          menu.append(row);
        }
        wrap.append(menu);
      }
      return wrap;
    };
    bar.append(tool(SELECT), group("frame"), group("shape"), group("pen"), group("text"));
    bar.append(toolButton(["select", "Image", "", IMAGE], false, () => ctx.pickImage((url, w, h) => addImage(canvas, url, w, h))));
    bar.append(tool(COMMENT), el("span", "dw-bar-sep"));
    bar.append(toolButton(["select", "Create component", "Ctrl+Alt+K", COMPONENT], false, () => makeComponentOf(canvas)));
    bar.append(tool(HAND));
  }
  return { draw };
}
