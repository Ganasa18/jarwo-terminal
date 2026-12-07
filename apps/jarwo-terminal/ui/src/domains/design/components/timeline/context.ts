// What the timeline's parts (parts/*.ts) use of the timeline: its open
// motion's selection, one-undo edits, the playhead and the drags.
import type { Motion } from "../../model/motion/motion";
import type { DrawCanvas } from "../canvas/canvas";

/** A keyframe being dragged along its lane, or the ruler being scrubbed. */
export type TimelineDrag = { track: number; key: number; lane: DOMRect; moved: boolean } | { scrub: DOMRect };

export interface TimelineCtx {
  readonly canvas: DrawCanvas;
  readonly root: HTMLElement;
  /** The motion open, its selected track and keyframe. */
  name: string;
  track: number;
  key: number;
  readonly isPlaying: boolean;
  /** Where the playhead is, in ms. */
  readonly time: number;
  edit(run: (m: Motion) => void, byHand?: boolean): void;
  scrub(ms: number): void;
  play(): void;
  close(): void;
  pick(track: number, key: number): void;
  /** The Inspector and the side list show what changed. */
  changed(): void;
  startDrag(drag: TimelineDrag, pointerId: number): void;
}
