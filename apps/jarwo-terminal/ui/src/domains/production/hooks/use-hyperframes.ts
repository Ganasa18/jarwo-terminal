// HyperFrames on this PC: installed or not, and what each agent may do with
// it. While it installs its state is read again until that ends.
import type { AbilityTable, EngineStatus, ProductionApi } from "../api";
import { errorMessage } from "@shared/helpers/error";
import { createState } from "@shared/state";

export interface HyperframesView {
  engine: EngineStatus | null;
  table: AbilityTable | null;
  /** What could not be read. */
  error: string;
  busy: boolean;
}

export type HyperframesHook = ReturnType<typeof useHyperframes>;

export function useHyperframes(backend: ProductionApi) {
  const state = createState<HyperframesView>({ engine: null, table: null, error: "", busy: false });
  let timer = 0;

  async function refresh(): Promise<void> {
    window.clearTimeout(timer);
    try {
      const [engine, table] = await Promise.all([backend.hyperframes(), backend.hyperframesAbilities()]);
      state.set({ engine, table, error: "" });
      if (engine.installing) timer = window.setTimeout(() => void refresh(), 2000);
    } catch (e) {
      state.set({ error: errorMessage(e) });
    }
  }

  /** One of the owner's actions; what went wrong is thrown on, for the page to say. */
  async function act<T>(run: () => Promise<T>): Promise<T> {
    state.set({ busy: true });
    try {
      return await run();
    } finally {
      state.set({ busy: false });
      await refresh();
    }
  }

  return {
    state,
    refresh,
    install: () => act(() => backend.hyperframesInstall()),
    remove: () => act(() => backend.hyperframesRemove()),
    latest: () => act(() => backend.hyperframesLatest()),
    set: (agent: string, ability: string, on: boolean) => act(() => backend.hyperframesAbilitySet(agent, ability, on)),
  };
}
