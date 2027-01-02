// The Kanvas inspector, laid out as Figma's Design panel (mockup
// design/mockup-editor-figma): the name row with ⋯, then Position, Layout,
// auto layout, Typography, Appearance, Fill, Stroke, Effects, Motion and
// Export, one undo step per change. On an instance's layer the change stays on
// that instance. With nothing selected: the page, variables, references.
//
// This container keeps the panel's state, picks the sections and keeps the
// keyboard in place across redraws; each section is in sections/ (what they
// share: context.ts), the fields in fields/.
import { el } from "@shared/helpers/dom";
import { componentOf, expand } from "../../model/components";
import type { DrawNode } from "../../model/document";
import { changeTarget, cellValues, isCell } from "../../model/variants";
import type { DrawCanvas } from "../canvas/canvas";
import { resmooth } from "../canvas/tools/pencil";
import { selectReferences } from "../references/refs-panel";
import type { InspectorCtx, InspectorUi, PropsHooks } from "./context";
import { closePicker, colorField, type ColorHost } from "./fields/color-field";
import { num, onRedraw, section, type Binding } from "./fields/fields";
import { headRow } from "./head";
import { arrangeSection } from "./sections/arrange";
import { hasBoxes } from "../../model/boxes";
import { boxSections, makeBoxSection } from "./sections/box";
import { canvasSections } from "./sections/canvas-empty";
import { instanceSection, mainComponentSection, makeComponentSection } from "./sections/component";
import { effectsSection } from "./sections/effect-list";
import { strokeSettings, type EffectHost } from "./sections/effects";
import { fillSection, strokeSection } from "./sections/fill";
import { intentSection, roleRow } from "./sections/intent";
import { layoutSection, type LayoutHost } from "./sections/layout";
import { lookSection, type LookHost } from "./sections/look";
import { motionSections, type MotionHost } from "./sections/motion";
import { exportSection, gridSection, layerSection, pictureSection, sliceSection, type PaintHost } from "./sections/paint";
import { referenceSection, type RefHost } from "./sections/reference";
import { limitsSection, positionSection, sizeSection } from "./sections/size";
import { modeSection, textSection } from "./sections/text";

export type { PropsHooks } from "./context";

const TYPE: Record<DrawNode["type"], string> = { frame: "Frame", rect: "Rectangle", ellipse: "Ellipse", text: "Text", line: "Line", instance: "Instance", star: "Star", polygon: "Polygon", arrow: "Arrow", vector: "Vector" };

export class DrawProps {
  readonly root = el("aside", "dprops dwp");
  /** The four paddings shown one by one, for this frame. */
  private sides = "";
  private later = 0;
  private readonly ui: InspectorUi = { addingVariant: false, strokeTab: null };
  private strokePop: HTMLElement | null = null;
  private live = false;
  private shownId = "";
  private readonly ctx: InspectorCtx;

  constructor(private canvas: DrawCanvas, private hooks: PropsHooks) {
    this.ctx = {
      canvas,
      hooks,
      root: this.root,
      ui: this.ui,
      change: (run) => this.change(run),
      color: (value, key, set, drop) => this.color(value, key, set, drop),
      binder: (n, shown, key) => this.binder(n, shown, key),
      draw: () => this.draw(),
    };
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

  /** A colour: picked, typed, or a token ("$surface"). `drop`: a button taking it off. */
  private color(value: string, key: string, set: (v: string) => void, drop?: () => void): HTMLElement {
    return colorField(this.colorHost, value, key, set, drop);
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
    if ((n?.id ?? "") !== this.shownId || !n?.stroke) this.ui.strokeTab = null;
    const out = n ? this.selected(n) : [...canvasSections(this.ctx, this.refHost), ...motionSections(this.motionHost, null, null)];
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
    if (!n || !this.ui.strokeTab || !anchor) return;
    const shown = n.type === "instance" ? expand(this.canvas.doc, n) : n;
    const pop = strokeSettings(this.effectHost, n, shown, this.ui.strokeTab, (t) => {
      this.ui.strokeTab = t;
      this.draw();
    }, () => {
      this.ui.strokeTab = null;
      this.draw();
    });
    const at = anchor.getBoundingClientRect();
    const side = this.root.getBoundingClientRect();
    Object.assign(pop.style, { right: `${window.innerWidth - side.left + 8}px`, top: `${Math.max(8, Math.min(at.top - 40, window.innerHeight - Math.min(window.innerHeight - 16, 560)))}px` });
    document.body.append(pop);
    this.strokePop = pop;
  }

  private selected(n: DrawNode): HTMLElement[] {
    const ctx = this.ctx;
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
      out.push(arrangeSection(ctx, many));
      if (parent) out.push(limitsSection(ctx, n, flow));
      out.push(lookSection(this.lookHost, n, shown));
      if (shown.type !== "text" && shown.type !== "line") out.push(fillSection(ctx, this.paintHost, n, shown));
      out.push(strokeSection(ctx, this.paintHost, n, shown), effectsSection(ctx, this.effectHost, n, shown));
      return out;
    }
    const cell = cellValues(id);
    const target = cell ? doc.components?.find((c) => c.id === cell.component) : undefined;
    const stored = target && cell ? changeTarget(target, cell.values) : null;
    const kind = stored ? `Saved on variant ${stored.prop} = ${stored.value}` : instance ? `${componentOf(doc, n)?.name ?? "Missing component"} · instance` : inner ? "Layer · on this instance only" : !parent && !this.canvas.scope ? "Screen" : this.canvas.scope && !parent ? "Main component" : TYPE[n.type];
    out.push(headRow(ctx, n, n.slice ? "Slice" : kind, instance || inner || !!stored));
    // A box of the layout: what it is for first; while only the boxes are shown, nothing else counts.
    if (n.box && parent && !inner) {
      out.push(...boxSections(ctx, n, parent));
      if (parent.waiting || this.canvas.step === "boxes") return out;
    } else if (parent && !inner && n.type === "frame" && !this.canvas.parentOf(parent.id) && hasBoxes(parent)) out.push(makeBoxSection(ctx, n));
    // What the screen is for, or what the layer is for (docs/buddy/PERANCANGAN-UX.md).
    if (!parent && !this.canvas.scope) out.push(intentSection({ change: (run) => this.change(run) }, n));
    else if (!inner) out.push(roleRow({ change: (run) => this.change(run) }, n));
    if (instance) out.push(instanceSection(ctx, n));
    else if (this.canvas.scope && !isCell(id)) out.push(mainComponentSection(ctx, n, inner));
    else if (parent && !inner && n.type === "frame") out.push(makeComponentSection(ctx, n));
    // A layer inside an instance: only how big it is, on this instance.
    if (!inner && !n.box) out.push(positionSection(ctx, n, shown, flow));
    if (!n.box) out.push(sizeSection(ctx, n, shown, !inner && !!parent, flow || inner));
    // A slice is only an area to export: its size above, its picture here.
    if (n.slice) {
      out.push(sliceSection(this.paintHost, n));
      return out;
    }
    if (shown.type === "frame") out.push(layoutSection(this.layoutHost, n, shown));
    if (shown.type === "text") out.push(textSection(ctx, n, shown));
    out.push(lookSection(this.lookHost, n, shown));
    if (shown.type !== "text" && shown.type !== "line" && shown.type !== "arrow") out.push(fillSection(ctx, this.paintHost, n, shown));
    if (shown.type === "arrow") out.push(section("Colour", [this.color(shown.fill ?? "#1d1f27", "fill", (v) => this.change(() => (n.fill = v || undefined)))]));
    // A pencil stroke: smoothed again from what was drawn (the toolbar stays clean).
    if (n.pencil) out.push(section("Pencil", [num("Smoothing %", n.pencil.smooth, "pencilSmooth", (v) => this.change(() => resmooth(n, Math.max(0, Math.min(100, Math.round(v))))))], undefined, `${n.pencil.smooth}%`));
    out.push(strokeSection(ctx, this.paintHost, n, shown));
    if (shown.type !== "line") out.push(effectsSection(ctx, this.effectHost, n, shown));
    out.push(...motionSections(this.motionHost, n, shown));
    if (shown.type === "frame") out.push(modeSection(ctx, n));
    out.push(layerSection(this.paintHost, n, shown));
    const extra = [pictureSection(this.paintHost, n, shown), gridSection(this.paintHost, n, shown)].filter((x): x is HTMLElement => !!x);
    out.push(...extra, exportSection(this.paintHost, n));
    if (!inner && !this.canvas.scope) out.push(referenceSection(this.refHost, n));
    return out;
  }
}
