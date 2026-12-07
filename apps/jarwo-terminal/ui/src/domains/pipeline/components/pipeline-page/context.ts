// What every part of the Pipeline page gets: the store, the hook's state and
// actions, and the ways out to the other views.
import type { Store } from "@app/state/store";
import { button } from "@shared/ui/atoms/button/button";
import type { PipelineHook, PipelineState } from "../../hooks/use-pipeline";

export interface PageLinks {
  spec(): void;
  mcp(): void;
  session(id: string): void;
  diagram(name: string): void;
  design(name: string): void;
}

export interface PageCtx {
  store: Store;
  hook: PipelineHook;
  /** The hook's state (read only here). */
  s: PipelineState;
  open: PageLinks;
  /** A button that waits while a change is being sent. */
  btn(text: string, run: () => void, primary?: boolean): HTMLButtonElement;
}

export function pageCtx(store: Store, hook: PipelineHook, open: PageLinks): PageCtx {
  const s = hook.state.value;
  return { store, hook, s, open, btn: (text, run, primary = false) => button(text, run, { primary, disabled: s.busy }) };
}
