// What the Design page's parts share: the store, the files hook, the
// canvas and the components around it, and the page's own redraws.
import type { Store } from "@app/state/store";
import type { DesignFiles, DesignFilesState } from "../../hooks/use-design-files";
import type { DesignPanel } from "../agent-chat/design-chat";
import type { DrawCanvas } from "../canvas/canvas";

export interface PageCtx {
  store: Store;
  files: DesignFiles;
  s: DesignFilesState;
  canvas: DrawCanvas;
  /** The canvas's host (the timeline, the tool bar, notes and dialogs sit in it). */
  host: HTMLElement;
  /** The page: canvas + right column. */
  design: HTMLElement;
  panel(): DesignPanel;
  /** The session picker the chat and the panel's head share. */
  picker(): HTMLSelectElement;
  /** The right column on its Agent tab, about the selection. */
  askAgent(): void;
  drawSide(): void;
  drawTop(): void;
  drawBar(): void;
  openVariables(): void;
  preview(): void;
  /** Shows or puts away the right column. */
  setColumn(on: boolean): void;
  columnOn(): boolean;
  /** A picture from the PC: done(url, w, h). */
  pickImage(done: (url: string, w: number, h: number) => void): void;
}
