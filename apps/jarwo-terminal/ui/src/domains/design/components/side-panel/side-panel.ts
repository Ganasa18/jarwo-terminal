// The Kanvas left panel: the designs, then Lapisan (the screens, and the layers
// of the one selected) or Komponen (the components with a picture of each, the
// colour tokens). A component is clicked or dragged onto the canvas; a double
// click opens it to edit.
//
// This container keeps the panel's state and puts the sections together: the
// pages (sections/page-list.ts), the layers (sections/layer-list.ts), the
// components (sections/component-list.ts); the folds are hooks/use-side-folds.ts.
import { el } from "@shared/helpers/dom";
import { useSideFolds } from "../../hooks/use-side-folds";
import type { DrawCanvas } from "../canvas/canvas";
import type { MotionTimeline } from "../timeline/timeline";
import type { SideCtx, SideUi } from "./context";
import { componentList } from "./sections/component-list";
import { agentRows, layerList } from "./sections/layer-list";
import { pageList } from "./sections/page-list";

export { DRAG_TYPE } from "./sections/component-list";

export class DrawSide {
  private readonly ui: SideUi = { tab: "layers", filter: "", screenView: "all", compView: "all", adding: false, renamingPage: "", confirmPage: "" };
  private readonly ctx: SideCtx;

  constructor(canvas: DrawCanvas, changed: () => void, variables: () => void, design: () => string = () => "", timeline?: () => MotionTimeline) {
    this.ctx = {
      canvas,
      folds: useSideFolds(design, changed),
      ui: this.ui,
      changed,
      variables,
      timeline: () => timeline?.(),
      pictures: new Map(),
    };
  }

  paint(): HTMLElement[] {
    const seg = el("div", "seg dws-seg");
    for (const [t, label] of [["layers", "Layers"], ["components", "Components"]] as const) {
      const b = el("button", t === this.ui.tab ? "on" : "", label);
      b.type = "button";
      b.addEventListener("click", () => {
        this.ui.tab = t;
        this.ui.filter = "";
        this.ctx.changed();
      });
      seg.append(b);
    }
    return [...pageList(this.ctx), seg, ...agentRows(this.ctx), ...(this.ui.tab === "layers" ? layerList(this.ctx) : componentList(this.ctx))];
  }
}
