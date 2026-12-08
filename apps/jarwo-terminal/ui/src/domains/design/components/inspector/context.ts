// What the Inspector's own sections (sections/*.ts) get from the panel: the
// canvas, the page's hooks, one-undo changes, colour fields, number bindings,
// and the little state kept between redraws.
import type { Backend } from "@app/backend";
import type { DrawNode } from "../../model/document";
import type { DrawCanvas } from "../canvas/canvas";
import type { MotionTimeline } from "../timeline/timeline";
import type { Binding } from "./fields/fields";
import type { StrokeTab } from "./sections/effects";

export interface PropsHooks {
  /** The variables table. */
  variables(): void;
  /** The whole design as one HTML file or React components. */
  exportDesign(): void;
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

/** Kept between redraws of the panel. */
export interface InspectorUi {
  /** The field for a new variant is open. */
  addingVariant: boolean;
  /** The Stroke settings popover's tab, while it is open. */
  strokeTab: StrokeTab | null;
}

export interface InspectorCtx {
  readonly canvas: DrawCanvas;
  readonly hooks: PropsHooks;
  readonly root: HTMLElement;
  readonly ui: InspectorUi;
  /** One undo step (or, while the colour picker is dragged, none yet). */
  change(run: () => void): void;
  /** A colour: picked, typed, or a token ("$surface"). `drop`: a button taking it off. */
  color(value: string, key: string, set: (v: string) => void, drop?: () => void): HTMLElement;
  /** A number field may hold "$name": bound to a number variable. */
  binder(n: DrawNode, shown: DrawNode, key: string): Binding;
  /** Redrawn right away. */
  draw(): void;
}
