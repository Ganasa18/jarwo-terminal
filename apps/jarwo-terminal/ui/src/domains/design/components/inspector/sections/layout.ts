// The Inspector's Auto layout section: direction, wrap or columns, the 3×3 alignment,
// gap, padding (two or four sides), clip, and removing the layout (children keep where
// they are). Split out of domains/design/components/inspector/inspector.ts.
import { button, num, pair, section, select, type Binding } from "../fields/fields";
import type { DrawNode, Layout } from "../../../model/document";
import { el } from "@shared/helpers/dom";
import { icon } from "../../menus/menus";

const GRID = "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z";
const ROW = "M4 12h16M14 6l6 6-6 6";
const COLUMN = "M12 4v16M6 14l6 6 6-6";

export interface LayoutHost {
  change(run: () => void): void;
  binder(n: DrawNode, shown: DrawNode, key: string): Binding;
  /** The layer whose padding shows all four sides. */
  sides(): string;
  setSides(id: string): void;
  repaint(): void;
  box(id: string): { x: number; y: number; w: number; h: number } | null;
}

export function layoutSection(h: LayoutHost, n: DrawNode, shown: DrawNode): HTMLElement {
  const l = shown.layout;
  if (!l) return section("Auto layout", [], { label: "+", run: () => h.change(() => (n.layout = { dir: "column", gap: 12, pad: [16, 16, 16, 16], align: "start", justify: "start" })) });
  const set = (patch: Partial<Layout>) => h.change(() => (n.layout = { ...l, ...patch }));
  const dir = el("div", "seg dwp-seg");
  for (const [v, title, d] of [["column", "Vertical", COLUMN], ["row", "Horizontal", ROW], ["grid", "Grid", GRID]] as const) {
    const b = el("button", v === l.dir ? "on" : "");
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.append(icon(d));
    b.addEventListener("click", () => set({ dir: v }));
    dir.append(b);
  }
  const top = el("div", "dwp-dir");
  if (l.dir === "grid") top.append(dir, num("Columns", l.cols ?? 2, "cols", (v) => set({ cols: Math.max(1, Math.round(v)) })));
  else {
    const wrap = el("button", `btn${l.wrap ? " pri" : ""}`, "Wrap");
    wrap.type = "button";
    wrap.addEventListener("click", () => set({ wrap: !l.wrap }));
    top.append(dir, wrap);
  }
  const mid = el("div", "dwp-ali");
  const col = el("div", "dwp-col");
  col.append(
    num("Gap", l.gap, "gap", (v) => set({ gap: Math.max(0, v) }), h.binder(n, shown, "gap")),
    select([["fixed", "Fixed"], ["auto", "Auto"]], l.justify === "space-between" ? "auto" : "fixed", (v) => set({ justify: v === "auto" ? "space-between" : "start" })),
  );
  mid.append(alignGrid(l, set), col);
  const pad = (i: number, label: string) => num(label, l.pad[i], `pad${i}`, (v) => {
    const next = [...l.pad] as Layout["pad"];
    next[i] = Math.max(0, v);
    set({ pad: next });
  });
  const both = (a: number, b: number, label: string) => num(label, l.pad[a], `pad${a}`, (v) => {
    const next = [...l.pad] as Layout["pad"];
    next[a] = next[b] = Math.max(0, v);
    set({ pad: next });
  });
  const four = h.sides() === n.id || l.pad[0] !== l.pad[2] || l.pad[1] !== l.pad[3];
  const pads = four
    ? [pair(pad(0, "Top"), pad(1, "Right")), pair(pad(2, "Bottom"), pad(3, "Left"))]
    : [pair(both(1, 3, "Horizontal"), both(0, 2, "Vertical"))];
  const sides = button(four ? "Two sides" : "All sides", () => {
    h.setSides(four ? "" : n.id);
    if (four) set({ pad: [l.pad[0], l.pad[1], l.pad[0], l.pad[1]] });
    else h.repaint();
  });
  const clip = el("label", "dwp-chk");
  const box = el("input");
  box.type = "checkbox";
  box.checked = !!shown.clip;
  box.addEventListener("change", () => h.change(() => (n.clip = box.checked)));
  clip.append(box, el("span", "", "Clip content"));
  const off = button("Remove auto layout", () => h.change(() => {
    for (const c of n.children ?? []) {
      const b = h.box(c.id);
      const p = h.box(n.id);
      if (b && p) Object.assign(c, { x: Math.round(b.x - p.x), y: Math.round(b.y - p.y), w: Math.round(b.w), h: Math.round(b.h), sizeW: "fixed", sizeH: "fixed" });
    }
    n.layout = undefined;
  }));
  return section("Auto layout", [top, mid, ...pads, sides, clip, ...(n.type === "instance" ? [] : [off])], undefined, `${l.dir === "row" ? "Horizontal" : l.dir === "grid" ? "Grid" : "Vertical"} · ${shown.children?.length ?? 0}`);
}

/** The 3×3 alignment grid: main axis × cross axis. */
function alignGrid(l: Layout, set: (patch: Partial<Layout>) => void): HTMLElement {
  const g = el("div", "dwp-grid");
  const pos: ("start" | "center" | "end")[] = ["start", "center", "end"];
  for (const y of pos) for (const x of pos) {
    const [main, cross] = l.dir === "row" ? [x, y] : [y, x];
    const b = el("button", (l.justify === main || (l.justify === "space-between" && main === "start")) && l.align === cross ? "on" : "");
    b.type = "button";
    b.title = `${main} / ${cross}`;
    b.addEventListener("click", () => set({ justify: l.justify === "space-between" ? "space-between" : main, align: cross }));
    g.append(b);
  }
  return g;
}
