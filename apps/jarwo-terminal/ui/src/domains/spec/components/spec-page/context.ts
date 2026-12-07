// What every part of the Spec page gets.
import type { Store } from "@app/state/store";
import type { SpecHook, SpecState } from "../../hooks/use-spec";

export interface SpecCtx {
  store: Store;
  hook: SpecHook;
  /** The hook's state (parts may keep form input in it without a redraw). */
  s: SpecState;
  openDiagram(name: string): void;
  openSession?(id: string): void;
}
