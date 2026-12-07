// What the Diagram page's parts share.
import type { Store } from "@app/state/store";
import type { DiagramFiles, DiagramFilesState } from "../../hooks/use-diagram-files";
import type { DiagramCanvas } from "../diagram-canvas/diagram-canvas";
import type { SequenceView } from "../sequence/sequence-view";

export interface PageCtx {
  store: Store;
  files: DiagramFiles;
  s: DiagramFilesState;
  canvas: DiagramCanvas;
  seq: SequenceView;
  /** Opens the paste-SQL dialog. */
  openSql(): void;
  /** Redraws the toolbar (a tool or the zoom changed). */
  drawTools(): void;
}
