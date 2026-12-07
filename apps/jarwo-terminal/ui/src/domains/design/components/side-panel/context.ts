// What the left panel's sections (sections/*.ts) share: the canvas, the folds,
// a redraw, and what the panel keeps between redraws.
import type { DrawCanvas } from "../canvas/canvas";
import type { MotionTimeline } from "../timeline/timeline";
import type { SideFolds } from "../../hooks/use-side-folds";

/** Kept between redraws of the panel. */
export interface SideUi {
  tab: "layers" | "components";
  filter: string;
  /** Layers: all screens or only copies; components: all, look-alike or unused. */
  screenView: "all" | "copies";
  compView: "all" | "alike" | "unused";
  /** A new page's name is being typed. */
  adding: boolean;
  /** The page whose name is being typed, and the one whose delete waits for a yes. */
  renamingPage: string;
  confirmPage: string;
}

export interface SideCtx {
  readonly canvas: DrawCanvas;
  readonly folds: SideFolds;
  readonly ui: SideUi;
  /** Draw the panel again. */
  changed(): void;
  /** The variables table. */
  variables(): void;
  timeline(): MotionTimeline | undefined;
  /** Pictures of components, by what they looked like. */
  readonly pictures: Map<string, { key: string; url: string }>;
}
