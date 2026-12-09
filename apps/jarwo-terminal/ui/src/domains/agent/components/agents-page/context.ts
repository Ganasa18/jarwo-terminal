// What the agents' parts (Setelan › CLI di PC, Model & kunci) share: the
// store, and a way to say their state changed so Setelan's side list (its
// counts and dots) is drawn again.
import type { Store } from "@app/state/store";

export interface AgentsCtx {
  store: Store;
  /** A part's state changed: redraw the side list. */
  changed(): void;
}

/** A part of the page: its element, made once, and what to do when it is shown. */
export interface PagePart {
  el: HTMLElement;
  enter(): void;
}
