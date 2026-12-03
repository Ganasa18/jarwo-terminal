// The Kanvas inspector (mockup kanvas-komponen.png): everything about what is
// selected can be changed here by hand, one undo step per change — a
// component's properties, size and how it sizes, auto layout, look, colour
// mode, fill, stroke, effects, text. On an instance's layer the change stays on
// that instance. With nothing selected: new screens.
import { exportSection, extraFills, extraStrokes, gridSection, layerSection, pictureSection, sliceSection, type PaintHost } from "./draw-props-paint";
import { button, field, num, onRedraw, pair, section, select, type Binding } from "./draw-props-ui";
import { closePicker, colorField, type ColorHost } from "./draw-color";
import { alignSelected, canArrange, combineSelected, detachSelected, distributeSelected, groupSelected, makeComponentOf, ungroupSelected } from "./draw-actions";
import { componentOf, expand, OWN, propValues } from "./draw-components";
import { DEFAULT_FONT, FONTS } from "./draw-fonts";
import type { Align } from "./draw-arrange";
import type { DrawCanvas } from "./draw-canvas";
import { resizeLayer, shownModes, type CompProp, type DrawNode, type Effect, type Gradient, type Sizing } from "./draw-model";
import type { BooleanOp } from "./draw-path";
import { changeTarget, cellValues, isCell } from "./draw-variants";
import { el } from "./dom";
import { icon } from "./draw-menus";
import type { Backend } from "./api";
import { designSection, referenceSection, type RefHost } from "./draw-props-ref";
import { selectReferences } from "./draw-refs-ui";
import { layoutSection, type LayoutHost } from "./draw-props-layout";
import { lookSection, type LookHost } from "./draw-props-look";
import { motionSections, type MotionHost } from "./draw-props-motion";
import { intentSection, roleRow } from "./draw-props-intent";
import type { MotionTimeline } from "./draw-timeline";
import { presetList } from "./draw-presets";
import { resmooth } from "./draw-pencil";
import { effectDefaults, effectFields, effectMenu, strokeSettings, type EffectHost, type StrokeTab } from "./draw-props-effects";

const SIZING: [Sizing, string][] = [["fixed", "Fixed"], ["fill", "Fill"], ["hug", "Hug"]];
const EFFECTS: [Effect["type"], string][] = [["inner", "Inner shadow"], ["shadow", "Drop shadow"], ["blur", "Layer blur"], ["bgblur", "Background blur"], ["noise", "Noise"], ["texture", "Texture"], ["glass", "Glass"], ["shader", "Shader"]];
/** Line-ups, as the bar shows them; each icon is the control. */
const ALIGN: [Align, string, string][] = [
  ["left", "Align left", "M4 3v18M8 7h12M8 15h7"], ["hcenter", "Align horizontal centres", "M12 3v18M6 7h12M8 15h8"], ["right", "Align right", "M20 3v18M4 7h12M9 15h7"],
  ["top", "Align top", "M3 4h18M7 8v12M15 8v7"], ["vcenter", "Align vertical centres", "M3 12h18M7 6v12M15 8v8"], ["bottom", "Align bottom", "M3 20h18M7 4v12M15 9v7"],
];
const BOOLEANS: [BooleanOp, string][] = [["union", "Union"], ["subtract", "Subtract"], ["intersect", "Intersect"], ["exclude", "Exclude"]];
const SHADOW: Effect = { type: "shadow", x: 0, y: 4, blur: 14, spread: 0, color: "#00000024" };

export interface PropsHooks {
  /** The variables table. */
  variables(): void;
  /** Writes a picture or an SVG of a layer to jarwo-export/. */
  exportLayer(n: DrawNode, format: "png" | "jpg" | "webp" | "svg", scale: number): void;
  /** Choose a picture; it comes back as a data: URL with its size. */
  pickImage(done: (url: string, w: number, h: number) => void): void;
  toast(text: string): void;
  backend: Backend;
  /** The reference library dialog. */
  library(): void;
  /** The motion timeline under the canvas. */
  timeline?: MotionTimeline;
}

export class DrawProps {
  readonly root = el("aside", "dprops dwp");
  /** The four paddings shown one by one, for this frame. */
  private sides = "";
  private later = 0;
  /** The field for a new variant is open. */
  private addingVariant = false;

  constructor(private canvas: DrawCanvas, private hooks: PropsHooks) {
    onRedraw(() => this.draw());
  }

  private change(run: () => void): void {
    // While the colour picker is dragged: the canvas follows, one undo at the end.
    if (this.live) {
      run();
      this.canvas.render();
      return;
    }
    this.canvas.remember();
    run();
    this.canvas.commit();
  }

  private readonly paintHost: PaintHost = {
    change: (run) => this.change(run),
    color: (value, key, set, drop) => this.color(value, key, set, drop),
    doc: () => this.canvas.doc,
    exportLayer: (n, format, scale) => this.hooks.exportLayer(n, format, scale),
  };

  private readonly refHost: RefHost = {
    change: (run) => this.change(run),
    doc: () => this.canvas.doc,
    backend: () => this.hooks.backend,
    toast: (t) => this.hooks.toast(t),
    library: () => this.hooks.library(),
    selectReferences: () => selectReferences(this.canvas),
  };

  private readonly layoutHost: LayoutHost = {
    change: (run) => this.change(run),
    binder: (n, shown, key) => this.binder(n, shown, key),
    sides: () => this.sides,
    setSides: (id) => (this.sides = id),
    repaint: () => this.paint(),
    box: (id) => this.canvas.box(id),
  };
  private get motionHost(): MotionHost {
    return { change: (run) => this.change(run), canvas: this.canvas, timeline: this.hooks.timeline };
  }

  private readonly lookHost: LookHost = {
    change: (run) => this.change(run),
    binder: (n, shown, key) => this.binder(n, shown, key),
  };
  private readonly effectHost: EffectHost = {
    change: (run) => this.change(run),
    color: (value, key, set) => this.color(value, key, set),
  };

  /** The Stroke settings popover's tab, while it is open. */
  private strokeTab: StrokeTab | null = null;
  private strokePop: HTMLElement | null = null;

  private live = false;
  private shownId = "";
  private readonly colorHost: ColorHost = {
    doc: () => this.canvas.doc,
    begin: () => {
      this.canvas.remember();
      this.live = true;
    },
    end: () => {
      this.live = false;
      this.canvas.commit();
    },
  };

  paint(): void {
    // A field changes as Tab leaves it: drawn once the keyboard has arrived at the next.
    window.clearTimeout(this.later);
    this.later = window.setTimeout(() => this.draw());
  }

  private draw(): void {
    window.clearTimeout(this.later);
    // Redrawn after each change: the keyboard stays where it was (a field by its
    // name, anything else by its place in the panel).
    const active = document.activeElement as HTMLElement | null;
    const inside = !!active && this.root.contains(active);
    const controls = () => [...this.root.querySelectorAll<HTMLElement>("input, select, textarea, button")];
    const key = inside ? active.dataset.k : undefined;
    const index = inside ? controls().indexOf(active) : -1;
    const n = this.canvas.extra.size ? this.canvas.fan() : this.canvas.node();
    if ((n?.id ?? "") !== this.shownId) closePicker();
    this.shownId = n?.id ?? "";
    if ((n?.id ?? "") !== this.shownId || !n?.stroke) this.strokeTab = null;
    const out = n ? this.selected(n) : [...motionSections(this.motionHost, null, null), ...this.empty()];
    this.root.replaceChildren(...out);
    this.paintStrokePop(n);
    if (!inside) return;
    const again = key ? this.root.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`) : controls()[index];
    again?.focus();
    if (again instanceof HTMLInputElement && again.type !== "checkbox" && again.type !== "color") again.select();
  }

  /** Beside the Inspector, at the height of its Stroke settings button, redrawn with it. */
  private paintStrokePop(n: DrawNode | null): void {
    this.strokePop?.remove();
    this.strokePop = null;
    const anchor = this.root.querySelector(".dws-open");
    if (!n || !this.strokeTab || !anchor) return;
    const shown = n.type === "instance" ? expand(this.canvas.doc, n) : n;
    const pop = strokeSettings(this.effectHost, n, shown, this.strokeTab, (t) => {
      this.strokeTab = t;
      this.draw();
    }, () => {
      this.strokeTab = null;
      this.draw();
    });
    const at = anchor.getBoundingClientRect();
    const side = this.root.getBoundingClientRect();
    Object.assign(pop.style, { right: `${window.innerWidth - side.left + 8}px`, top: `${Math.max(8, Math.min(at.top - 40, window.innerHeight - Math.min(window.innerHeight - 16, 560)))}px` });
    document.body.append(pop);
    this.strokePop = pop;
  }

  private selected(n: DrawNode): HTMLElement[] {
    const id = this.canvas.selected;
    const inner = id.includes("/");
    const parent = this.canvas.parentOf();
    const flow = !!parent?.layout && !n.absolute;
    const instance = n.type === "instance";
    const doc = this.canvas.doc;
    /** An instance shows its component's look unless it has its own. */
    const shown = instance ? expand(doc, n) : n;
    const out: HTMLElement[] = [];
    const many = this.canvas.extra.size + 1;
    if (many > 1) {
      out.push(this.arrange(many));
      if (parent) out.push(this.limits(n, flow));
      out.push(lookSection(this.lookHost, n, shown));
      if (shown.type !== "text" && shown.type !== "line") out.push(this.fills(n, shown));
      out.push(this.strokes(n, shown), this.effects(n, shown));
      return out;
    }
    const name = el("input", "vin dwp-name");
    name.value = n.name;
    name.dataset.k = "name";
    name.addEventListener("change", () => this.change(() => (n.name = name.value.trim() || n.name)));
    const cell = cellValues(id);
    const target = cell ? doc.components?.find((c) => c.id === cell.component) : undefined;
    const stored = target && cell ? changeTarget(target, cell.values) : null;
    const kind = stored ? `Saved on variant ${stored.prop} = ${stored.value}` : instance ? `${componentOf(doc, n)?.name ?? "Missing component"} · instance` : inner ? "Layer · on this instance only" : !parent && !this.canvas.scope ? "Screen" : this.canvas.scope && !parent ? "Main component" : TYPE[n.type];
    out.push(name, el("span", `dwp-kind${instance || inner || stored ? " comp" : ""}`, n.slice ? "Slice · exported as a picture" : kind));
    // What the screen is for, or what the layer is for (docs/buddy/PERANCANGAN-UX.md).
    if (!parent && !this.canvas.scope) out.push(intentSection({ change: (run) => this.change(run) }, n));
    else if (!inner) out.push(roleRow({ change: (run) => this.change(run) }, n));
    if (instance) out.push(this.instance(n));
    else if (this.canvas.scope && !isCell(id)) out.push(this.main(n, inner));
    else if (parent && !inner && n.type === "frame") {
      const make = button("Create component", () => makeComponentOf(this.canvas));
      make.title = "Ctrl+Alt+K. Reuse it on other screens; change it once, all follow.";
      const off = button("Ungroup", () => ungroupSelected(this.canvas));
      off.title = "Ctrl+Shift+G";
      const acts = el("div", "dwp-two");
      acts.append(make, ...(n.layout ? [] : [off]));
      out.push(section("Component", [acts]));
    }
    // A layer inside an instance: only how big it is, on this instance.
    out.push(this.size(n, shown, !inner && !!parent, flow || inner));
    // A slice is only an area to export: its size above, its picture here.
    if (n.slice) {
      out.push(sliceSection(this.paintHost, n));
      return out;
    }
    if (shown.type === "frame") out.push(layoutSection(this.layoutHost, n, shown));
    out.push(lookSection(this.lookHost, n, shown));
    out.push(...motionSections(this.motionHost, n, shown));
    if (shown.type === "frame") out.push(this.mode(n));
    if (shown.type === "text") out.push(this.text(n, shown));
    if (shown.type !== "text" && shown.type !== "line" && shown.type !== "arrow") out.push(this.fills(n, shown));
    if (shown.type === "arrow") out.push(section("Colour", [this.color(shown.fill ?? "#1d1f27", "fill", (v) => this.change(() => (n.fill = v || undefined)))]));
    // A pencil stroke: smoothed again from what was drawn (the toolbar stays clean).
    if (n.pencil) out.push(section("Pencil", [num("Smoothing %", n.pencil.smooth, "pencilSmooth", (v) => this.change(() => resmooth(n, Math.max(0, Math.min(100, Math.round(v))))))], undefined, `${n.pencil.smooth}%`));
    out.push(this.strokes(n, shown));
    if (shown.type !== "line") out.push(this.effects(n, shown));
    out.push(layerSection(this.paintHost, n, shown));
    const extra = [pictureSection(this.paintHost, n, shown), gridSection(this.paintHost, n, shown)].filter((x): x is HTMLElement => !!x);
    out.push(...extra, exportSection(this.paintHost, n));
    if (!inner && !this.canvas.scope) out.push(referenceSection(this.refHost, n));
    return out;
  }

  /** Several picked: line them up, group, combine. */
  private arrange(many: number): HTMLElement {
    const c = this.canvas;
    const free = canArrange(c);
    const bar = el("div", "dwp-bar");
    for (const [how, title, d] of ALIGN) {
      const b = el("button");
      b.type = "button";
      b.title = title;
      b.setAttribute("aria-label", title);
      b.disabled = !free;
      b.append(icon(d));
      b.addEventListener("click", () => alignSelected(c, how));
      bar.append(b);
    }
    for (const [axis, title, d] of [["v", "Distribute vertically", "M3 4h18M3 20h18M8 12h8"], ["h", "Distribute horizontally", "M4 3v18M20 3v18M12 8v8"]] as const) {
      const b = el("button");
      b.type = "button";
      b.title = title;
      b.setAttribute("aria-label", title);
      b.disabled = !free || many < 3;
      b.append(icon(d));
      b.addEventListener("click", () => distributeSelected(c, axis));
      bar.append(b);
    }
    const combine = select<"" | BooleanOp>([["", "Combine shapes…"], ...BOOLEANS], "", (op) => {
      if (op && !combineSelected(c, op)) this.hooks.toast("Cannot combine: pick shapes in the same parent, outside auto layout, and overlapping for intersect.");
    });
    const rows: HTMLElement[] = [bar, button("Group", () => groupSelected(c)), combine];
    if (!free) rows.push(el("span", "dwp-note", "Inside auto layout, the layout places them."));
    return section(`Align · ${many} selected`, rows);
  }

  private instance(n: DrawNode): HTMLElement {
    const doc = this.canvas.doc;
    const c = componentOf(doc, n);
    const rows: HTMLElement[] = [];
    if (c) {
      const values = propValues(c, n);
      for (const p of c.props ?? []) rows.push(this.propRow(n, p, values[p.name]));
    }
    const changed = Object.values(n.over ?? {}).filter((q) => Object.keys(q).length).length;
    const reset = () => this.change(() => {
      n.props = undefined;
      n.over = undefined;
      for (const k of OWN) delete n[k];
    });
    const acts = el("div", "dwp-two");
    acts.append(button("Go to component", () => c && this.canvas.openComponent(c.id)), button("Detach", () => detachSelected(this.canvas)));
    if (acts.lastElementChild instanceof HTMLElement) acts.lastElementChild.title = "Make plain layers that no longer follow the component";
    return section("Component", [...rows, ...(changed ? [el("span", "dwp-note", `${changed} layers differ from the component`)] : []), acts], { label: "Reset", run: reset });
  }

  private propRow(n: DrawNode, p: CompProp, value: string | boolean): HTMLElement {
    const set = (v: string | boolean) => this.change(() => (n.props = { ...n.props, [p.name]: v }));
    if (p.type === "bool") {
      const b = el("button", `dwp-sw${value ? " on" : ""}`);
      b.type = "button";
      b.setAttribute("aria-label", p.name);
      b.addEventListener("click", () => set(!value));
      return field(p.name, b);
    }
    if (p.type === "variant") return field(p.name, select(Object.keys(p.variants ?? {}).map((v) => [v, v]), String(value), set));
    const input = el("input", "vin");
    input.value = String(value);
    input.dataset.k = `prop:${p.name}`;
    input.addEventListener("change", () => set(input.value));
    return field(p.name, input);
  }

  /** Editing the component itself: which layers are its properties. */
  private main(n: DrawNode, inner: boolean): HTMLElement {
    const c = this.canvas.doc.components?.find((x) => x.id === this.canvas.scope);
    const rows: HTMLElement[] = [];
    if (!c) return section("Properties", rows);
    for (const p of c.props ?? []) {
      const row = el("div", "dwp-prop");
      row.title = p.type === "variant" ? Object.keys(p.variants ?? {}).join(", ") : p.layer ?? "";
      row.append(el("span", "no-i18n", p.name), el("em", "", p.type === "variant" ? `${Object.keys(p.variants ?? {}).length} values` : p.type === "text" ? "text" : "visible"));
      const x = el("button", "dwp-x", "−");
      x.type = "button";
      x.title = "Delete property";
      x.addEventListener("click", () => this.change(() => (c.props = c.props?.filter((q) => q !== p))));
      row.append(x);
      rows.push(row);
    }
    if (!inner && n.id !== c.root.id && !c.props?.some((p) => p.layer === n.name)) {
      const add = (type: "text" | "bool", value: string | boolean) => this.change(() => {
        c.props = [...(c.props ?? []), { name: n.name, type, layer: n.name, default: value }];
      });
      rows.push(n.type === "text" ? button("Make text property", () => add("text", n.text ?? "")) : button("Make visibility property", () => add("bool", true)));
    }
    // Varian: a property with values; each value's board is on the canvas.
    const addVariant = el("input", "vin");
    addVariant.placeholder = "New variant: State = Default, Hover";
    addVariant.dataset.k = "addVariant";
    addVariant.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const [name, list] = addVariant.value.split("=").map((x) => x.trim());
      const values = (list ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!name) return;
      const existing = c.props?.find((p) => p.name === name && p.type === "variant");
      this.addingVariant = false;
      this.change(() => {
        if (existing) {
          for (const v of values) (existing.variants ??= {})[v] ??= {};
        } else {
          const all = values.length ? values : ["New"];
          c.props = [...(c.props ?? []), { name, type: "variant", default: all[0], variants: Object.fromEntries(all.map((v) => [v, {}])) }];
        }
      });
      this.canvas.fit();
    });
    addVariant.hidden = !this.addingVariant;
    const open = button("Add variant", () => {
      this.addingVariant = true;
      this.draw();
      this.root.querySelector<HTMLInputElement>('input[data-k="addVariant"]')?.focus();
    });
    open.hidden = this.addingVariant;
    rows.push(addVariant, open);
    return section("Properties", rows);
  }

  private size(n: DrawNode, shown: DrawNode, nested: boolean, flow: boolean): HTMLElement {
    const box = this.canvas.box(n.id);
    const rows: HTMLElement[] = [];
    if (!flow) rows.push(pair(num("X", n.x, "x", (v) => this.change(() => (n.x = v))), num("Y", n.y, "y", (v) => this.change(() => (n.y = v)))));
    rows.push(pair(
      num("W", box?.w ?? n.w, "w", (v) => this.change(() => {
        resizeLayer(n, Math.max(1, v), n.h);
        n.sizeW = "fixed";
      })),
      shown.type === "line" ? num("Rotate", n.rotation ?? 0, "rot", (v) => this.change(() => (n.rotation = v || undefined))) : num("H", box?.h ?? n.h, "h", (v) => this.change(() => {
        resizeLayer(n, n.w, Math.max(1, v));
        n.sizeH = "fixed";
      })),
    ));
    if (nested) {
      rows.push(pair(
        select(SIZING.filter(([s]) => s !== "fill" || flow), n.sizeW ?? "fixed", (v) => this.change(() => (n.sizeW = v))),
        shown.type === "line" ? el("span") : select(SIZING.filter(([s]) => s !== "fill" || flow), n.sizeH ?? "fixed", (v) => this.change(() => (n.sizeH = v))),
      ));
    }
    if (shown.type !== "line") rows.push(pair(num("Rotate", n.rotation ?? 0, "rot", (v) => this.change(() => (n.rotation = v || undefined))), shown.type === "star" || shown.type === "polygon" ? num(shown.type === "star" ? "Points" : "Sides", shown.sides ?? 5, "sides", (v) => this.change(() => (n.sides = Math.max(3, Math.round(v))))) : el("span")));
    if (this.canvas.parentOf()?.layout) {
      const free = el("label", "dwp-chk");
      const box = el("input");
      box.type = "checkbox";
      box.checked = !!n.absolute;
      box.addEventListener("change", () => this.change(() => (n.absolute = box.checked || undefined)));
      free.append(box, el("span", "", "Absolute position"));
      rows.push(free);
    }
    const out = [section("Size", rows)];
    if (nested) out.push(this.limits(n, flow));
    const holder = el("div", "dwp-group");
    holder.append(...out);
    return holder;
  }

  private limits(n: DrawNode, flow: boolean): HTMLElement {
    const limit = (label: string, key: "minW" | "maxW", value: number | undefined) => num(label, value ?? 0, key, (v) => this.change(() => (n[key] = v > 0 ? v : undefined)));
    const c = n.constraints ?? { h: "left" as const, v: "top" as const };
    const edges: HTMLElement[] = [];
    if (!flow) edges.push(pair(
      select([["left", "Left"], ["right", "Right"], ["both", "Left + right"], ["center", "Centre"]], c.h, (h) => this.change(() => (n.constraints = { ...c, h }))),
      select([["top", "Top"], ["bottom", "Bottom"], ["both", "Top + bottom"], ["center", "Centre"]], c.v, (v) => this.change(() => (n.constraints = { ...c, v }))),
    ));
    edges.push(pair(limit("Min W", "minW", n.minW), limit("Max W", "maxW", n.maxW)));
    return section("Constraints", edges, undefined, n.minW || n.maxW ? "limits" : `${c.h} · ${c.v}`);
  }

  private mode(n: DrawNode): HTMLElement {
    return section("Colour mode", [select<string>([["", "Auto"], ...shownModes(this.canvas.doc).map((m): [string, string] => [m, m === "light" ? "Light" : m === "dark" ? "Dark" : m])], n.mode ?? "", (v) => this.change(() => (n.mode = v || undefined))), button("Manage variables", () => this.hooks.variables())], undefined, n.mode ?? "Auto");
  }

  private text(n: DrawNode, shown: DrawNode): HTMLElement {
    const t = el("textarea", "vin dwp-text");
    t.rows = 3;
    t.value = shown.text ?? "";
    t.dataset.k = "text";
    t.addEventListener("change", () => this.change(() => (n.text = t.value)));
    const styles = Object.keys(this.canvas.doc.styles ?? {});
    const toggle = (label: string, on: boolean, run: () => void) => {
      const b = el("button", `btn dwp-btn${on ? " pri" : ""}`, label);
      b.type = "button";
      b.addEventListener("click", () => this.change(run));
      return b;
    };
    const look = el("div", "dwp-trio");
    look.append(toggle("Italic", !!shown.italic, () => (n.italic = !shown.italic || undefined)), toggle("Underline", !!shown.underline, () => (n.underline = !shown.underline || undefined)));
    return section("Text", [
      t,
      ...(styles.length ? [select<string>([["", "No text style"], ...styles.map((x): [string, string] => [x, x])], n.textStyle ?? "", (v) => this.change(() => (n.textStyle = v || undefined)))] : []),
      select<string>([["", `${DEFAULT_FONT} (default)`], ...FONTS.filter((f) => f !== DEFAULT_FONT).map((f): [string, string] => [f, f])], shown.fontFamily ?? "", (v) => this.change(() => (n.fontFamily = v || undefined))),
      select<string>([["", "As typed"], ["upper", "UPPERCASE"], ["lower", "lowercase"], ["title", "Title Case"]], shown.textCase ?? "", (v) => this.change(() => (n.textCase = (v || undefined) as DrawNode["textCase"]))),
      look,
      pair(num("Size", shown.fontSize ?? 16, "size", (v) => this.change(() => (n.fontSize = Math.max(6, v))), this.binder(n, shown, "fontSize")), num("Weight", shown.fontWeight ?? 400, "weight", (v) => this.change(() => (n.fontWeight = Math.min(900, Math.max(100, Math.round(v / 100) * 100)))))),
      pair(num("Line", shown.lineHeight ?? 1.35, "lh", (v) => this.change(() => (n.lineHeight = Math.max(0.5, v)))), num("Spacing", shown.letterSpacing ?? 0, "ls", (v) => this.change(() => (n.letterSpacing = v || undefined)))),
      select([["left", "Align left"], ["center", "Align centre"], ["right", "Align right"]], shown.textAlign ?? "left", (v) => this.change(() => (n.textAlign = v))),
      this.color(shown.color ?? "#1d1f27", "color", (v) => this.change(() => (n.color = v || undefined))),
    ]);
  }

  /** A number field may hold "$name": bound to a number variable; a number unbinds it. */
  private binder(n: DrawNode, shown: DrawNode, key: string): Binding {
    const known = this.canvas.doc.numbers ?? {};
    return {
      name: shown.vars?.[key],
      set: (name) => {
        if (name && !(name in known)) return this.hooks.toast(`Variable $${name} does not exist. Add it in Manage variables.`);
        this.change(() => {
          const next = { ...shown.vars };
          if (name) next[key] = name;
          else delete next[key];
          n.vars = Object.keys(next).length ? next : undefined;
        });
      },
    };
  }

  /** Solid, gradient or picture, as tabs. */
  private fills(n: DrawNode, shown: DrawNode): HTMLElement {
    const kind = shown.gradient ? "gradient" : shown.image ? "image" : "solid";
    if (kind === "solid" && !shown.fill) return section("Fill", [], { label: "+", run: () => this.change(() => (n.fill = "#ffffff")) });
    const setKind = (next: string) => {
      if (next === kind) return;
      if (next === "image") return this.hooks.pickImage((url) => this.change(() => {
        n.image = url;
        n.imageFit = "cover";
        n.gradient = undefined;
      }));
      this.change(() => {
        n.image = undefined;
        n.gradient = next === "gradient" ? { kind: "linear", angle: 135, stops: [{ at: 0, color: shown.fill ?? "#3d4bd6" }, { at: 100, color: "#f06595" }] } : undefined;
        if (next === "solid") n.fill = shown.fill ?? "#ffffff";
      });
    };
    const tabs = el("div", "seg dwp-tabs");
    for (const [v, label] of [["solid", "Solid"], ["gradient", "Gradient"], ["image", "Image"]] as const) {
      const b = el("button", v === kind ? "on" : "", label);
      b.type = "button";
      b.addEventListener("click", () => setKind(v));
      tabs.append(b);
    }
    const rows: HTMLElement[] = [tabs];
    if (kind === "solid") rows.push(this.color(shown.fill ?? "#ffffff", "fill", (v) => this.change(() => (n.fill = v || undefined)), () => this.change(() => (n.fill = undefined))));
    if (shown.gradient) rows.push(...this.gradient(n, shown.gradient));
    if (shown.image) {
      const thumb = el("img", "dwp-image");
      thumb.src = shown.image;
      thumb.alt = "";
      const fit = select([["cover", "Fill"], ["contain", "Fit"], ["crop", "Crop"], ["tile", "Tile"]], shown.imageFit ?? "cover", (v) => this.change(() => {
        n.imageFit = v;
        n.imageScale = v === "crop" ? 150 : v === "tile" ? 33 : undefined;
      }));
      const change = button("Change image", () => this.hooks.pickImage((url) => this.change(() => (n.image = url))));
      rows.push(thumb, pair(fit, change));
      if (shown.imageFit === "crop" || shown.imageFit === "tile") rows.push(pair(num(shown.imageFit === "crop" ? "Zoom %" : "Tile %", shown.imageScale ?? (shown.imageFit === "crop" ? 150 : 33), "imageScale", (v) => this.change(() => (n.imageScale = Math.max(shown.imageFit === "crop" ? 100 : 5, v)))), el("span")));
    }
    rows.push(...extraFills(this.paintHost, n, shown));
    return section("Fill", rows, undefined, `${kind === "gradient" ? "Gradient" : kind === "image" ? "Image" : shown.fill ?? ""}${shown.fills?.length ? ` +${shown.fills.length}` : ""}`);
  }

  private gradient(n: DrawNode, g: Gradient): HTMLElement[] {
    const set = (patch: Partial<Gradient>) => this.change(() => (n.gradient = { ...g, ...patch }));
    const bar = el("div", "dwp-grad");
    bar.style.background = `linear-gradient(90deg,${g.stops.map((x) => `${x.color.startsWith("$") ? `var(--t-${x.color.slice(1)},#888)` : x.color} ${x.at}%`).join(",")})`;
    for (const x of g.stops) {
      const u = el("u");
      u.style.left = `${x.at}%`;
      bar.append(u);
    }
    const stops = g.stops.map((x, i) => {
      const row = this.color(x.color, `stop${i}`, (v) => v && set({ stops: g.stops.map((q, k) => (k === i ? { ...q, color: v } : q)) }), g.stops.length > 2 ? () => set({ stops: g.stops.filter((_, k) => k !== i) }) : undefined);
      row.append(num("%", x.at, `stopAt${i}`, (v) => set({ stops: g.stops.map((q, k) => (k === i ? { ...q, at: Math.min(100, Math.max(0, v)) } : q)) })));
      return row;
    });
    const add = button("Add colour", () => set({ stops: [...g.stops, { at: 50, color: "#ffffff" }].sort((a, b) => a.at - b.at) }));
    return [bar, ...stops, add, pair(select([["linear", "Linear"], ["radial", "Radial"], ["angular", "Angular"]], g.kind, (kind) => set({ kind })), g.kind !== "radial" ? num("Angle", g.angle, "angle", (v) => set({ angle: v })) : el("span"))];
  }

  private strokes(n: DrawNode, shown: DrawNode): HTMLElement {
    const title = shown.type === "line" ? "Line" : "Stroke";
    if (!shown.stroke) return section(title, [], { label: "+", run: () => this.change(() => ((n.stroke = "#1d1f27"), (n.strokeW = 1))) });
    const rows: HTMLElement[] = [this.color(shown.stroke, "stroke", (v) => this.change(() => (n.stroke = v || undefined)), () => this.change(() => (n.stroke = undefined)))];
    const w = shown.strokeW ?? 1;
    if (shown.type === "line" || shown.type === "vector" || shown.strokeAlign === "outside") rows.push(pair(num("Weight", w, "strokeW", (v) => this.change(() => (n.strokeW = Math.max(0, v)))), el("span")));
    else {
      const sides = shown.strokeSides ?? [w, w, w, w];
      const row = el("div", "dwp-four");
      (["T", "R", "B", "L"] as const).forEach((label, i) => row.append(num(label, sides[i], `side${i}`, (v) => this.change(() => {
        const next = [...sides] as [number, number, number, number];
        next[i] = Math.max(0, v);
        n.strokeSides = next.every((x) => x === next[0]) ? undefined : next;
        if (!n.strokeSides) n.strokeW = next[0];
      }))));
      rows.push(row);
    }
    rows.push(pair(
      shown.type === "vector" || shown.type === "line" ? el("span") : select([["inside", "Inside"], ["outside", "Outside"]], shown.strokeAlign ?? "inside", (v) => this.change(() => (n.strokeAlign = v === "inside" ? undefined : v))),
      select([["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"]], shown.strokeStyle ?? "solid", (v) => this.change(() => (n.strokeStyle = v === "solid" ? undefined : v))),
    ));
    const settings = button(shown.strokeDynamic ? "Stroke settings · Dynamic" : shown.brush ? `Stroke settings · ${shown.brush.kind}` : "Stroke settings", () => {
      this.strokeTab = this.strokeTab ? null : shown.brush ? "brush" : shown.strokeDynamic ? "dynamic" : "basic";
      this.draw();
    });
    settings.classList.add("dws-open");
    rows.push(settings);
    rows.push(...extraStrokes(this.paintHost, n, shown));
    return section(title, rows, undefined, `${shown.stroke} · ${shown.strokeW ?? 1}${shown.strokes?.length ? ` +${shown.strokes.length}` : ""}`);
  }

  private effects(n: DrawNode, shown: DrawNode): HTMLElement {
    const list = shown.effects ?? (shown.shadow ? [{ ...SHADOW }] : []);
    const write = (next: Effect[]) => this.change(() => {
      n.effects = next.length ? next : undefined;
      n.shadow = undefined;
    });
    const rows = list.map((e, i) => {
      const box = el("div", "dwp-effect");
      const update = (patch: Partial<Effect>) => write(list.map((x, k) => (k === i ? { ...x, ...patch } : x)));
      const head = el("div", "dwp-paint");
      const x = el("button", "dwp-x", "−");
      x.type = "button";
      x.title = "Delete effect";
      x.addEventListener("click", () => write(list.filter((_, k) => k !== i)));
      head.append(select(EFFECTS, e.type, (v) => update({ type: v, ...effectDefaults(v) })), x);
      box.append(head);
      const fields = effectFields(this.effectHost, e, i, update);
      if (fields) box.append(...fields);
      else {
        box.append(
          pair(num("X", e.x, `fx${i}x`, (v) => update({ x: v })), num("Y", e.y, `fx${i}y`, (v) => update({ y: v }))),
          pair(num("Blur", e.blur, `fx${i}b`, (v) => update({ blur: Math.max(0, v) })), num("Spread", e.spread, `fx${i}s`, (v) => update({ spread: v }))),
          this.color(e.color, `fx${i}c`, (v) => v && update({ color: v })),
        );
      }
      return box;
    });
    return section("Effects", rows, { label: "+", run: () => {
      const at = (document.activeElement as HTMLElement | null)?.getBoundingClientRect() ?? new DOMRect(window.innerWidth - 40, 200, 20, 20);
      effectMenu(at, EFFECTS, (t) => write([...list, { ...SHADOW, type: t, ...effectDefaults(t) }]));
    } }, list.map((e) => EFFECTS.find(([t]) => t === e.type)?.[1]).join(", "));
  }

  /** A colour: picked, typed, or a token ("$surface"). `drop`: a button taking it off. */
  private color(value: string, key: string, set: (v: string) => void, drop?: () => void): HTMLElement {
    return colorField(this.colorHost, value, key, set, drop);
  }


  private empty(): HTMLElement[] {
    const out: HTMLElement[] = [el("b", "dwp-name", "Canvas"), el("span", "dwp-kind", `${this.canvas.doc.screens.length} ${this.canvas.doc.screens.length === 1 ? "screen" : "screens"}`), button("Manage variables", () => this.hooks.variables())];
    out.push(section("New screen", [presetList((p) => this.canvas.addScreen(p.name, p.w, p.h), () => this.draw())]), designSection(this.refHost));
    const tips = el("div", "gp-tips");
    for (const t of [
      "Click selects; Shift+click or a box on empty space selects several; double-click enters a component's layer, a path's points, or text. Esc goes up to the parent.",
      "Hold Alt to measure the distance to another element. Ctrl while dragging turns snap lines off.",
      "Shift+A: auto layout. Ctrl+Alt+K: component. Ctrl+G / Ctrl+Shift+G: group. While typing, Ctrl+B / I for part of the text.",
      "Ctrl+Z / Y · Ctrl+C / V / D · Delete · Ctrl+scroll = zoom · Space+drag = pan.",
    ]) tips.append(el("p", "", t));
    out.push(tips);
    return out;
  }
}

const TYPE: Record<DrawNode["type"], string> = { frame: "Frame", rect: "Rectangle", ellipse: "Ellipse", text: "Text", line: "Line", instance: "Instance", star: "Star", polygon: "Polygon", arrow: "Arrow", vector: "Vector" };

