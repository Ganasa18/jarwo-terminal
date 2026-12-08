// The Kanvas left panel, as in Figma: the Layers | Assets tabs on top. Layers:
// the pages, then the screens of the page shown with the open screen's layers
// nested under it. Assets: the components with a picture of each, and the
// motions. A component is clicked or dragged onto the canvas; a double click
// opens it to edit. (The file row above the tabs: design-page/parts/chrome.ts.)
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

  constructor(canvas: DrawCanvas, changed: () => void, design: () => string = () => "", timeline?: () => MotionTimeline) {
    this.ctx = {
      canvas,
      folds: useSideFolds(design, changed),
      ui: this.ui,
      changed,
      timeline: () => timeline?.(),
      pictures: new Map(),
    };
  }

  paint(): HTMLElement[] {
    const tabs = el("div", "dws-tabs");
    tabs.setAttribute("role", "tablist");
    for (const [t, label] of [["layers", "Layers"], ["assets", "Assets"]] as const) {
      const b = el("button", t === this.ui.tab ? "on" : "", label);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(t === this.ui.tab));
      b.addEventListener("click", () => {
        this.ui.tab = t;
        this.ui.filter = "";
        this.ctx.changed();
      });
      tabs.append(b);
    }
    if (this.ui.tab === "assets") return [tabs, ...componentList(this.ctx)];
    return [tabs, ...agentRows(this.ctx), ...pageList(this.ctx), el("div", "dws-line"), ...layerList(this.ctx)];
  }
}
