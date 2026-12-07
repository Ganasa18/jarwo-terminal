// The design list's state (one per opened list) and what can be done to a
// design: rename, duplicate, use in a Review UI, archive, restore. No DOM:
// components/design-manager draws it.
import type { Store } from "@app/state/store";
import { errorMessage } from "@shared/helpers/error";
import { createState } from "@shared/state";
import type { ArchivedDesign, DesignInfo } from "../api";

export type DesignFilter = "all" | "used" | "unused" | "archive";

/** Kept while the list is closed and opened again. */
export interface DesignListPrefs {
  filter: DesignFilter;
  query: string;
}

export interface DesignListEvents {
  /** The list changed on disk: forget, rename or add a name. */
  changed(change: { removed?: string; renamed?: [string, string]; added?: string }): void;
  notify(text: string): void;
}

export function useDesignList(store: Store, workspace: string, prefs: DesignListPrefs, events: DesignListEvents) {
  const backend = store.backend;
  const state = createState({ designs: [] as DesignInfo[], archived: [] as ArchivedDesign[], loaded: false, renaming: "" });
  const s = state.value;
  const fail = (e: unknown) => events.notify(errorMessage(e));
  const matches = (name: string) => {
    const q = prefs.query.trim().toLowerCase();
    return !q || name.toLowerCase().includes(q);
  };

  async function load(): Promise<void> {
    [s.designs, s.archived] = await Promise.all([backend.designOverview(workspace).catch(() => s.designs), backend.designArchived(workspace).catch(() => s.archived)]);
    s.loaded = true;
    state.notify();
  }

  const used = () => s.designs.filter((d) => d.used_by.length);
  const unused = () => s.designs.filter((d) => !d.used_by.length);

  return {
    state,
    prefs,
    load,
    used,
    unused,
    /** The designs the filter and search show, the current one first. */
    shown(current: string): DesignInfo[] {
      const pool = prefs.filter === "used" ? used() : prefs.filter === "unused" ? unused() : s.designs;
      return pool.filter((d) => matches(d.name)).sort((a, b) => Number(b.name === current) - Number(a.name === current) || b.modified_ms - a.modified_ms);
    },
    shownArchived: () => s.archived.filter((a) => matches(a.name)).sort((a, b) => b.archived_ms - a.archived_ms),
    setFilter: (filter: DesignFilter) => { prefs.filter = filter; state.notify(); },
    setQuery: (query: string) => { prefs.query = query; state.notify(); },
    startRename: (name: string) => state.set({ renaming: name }),
    cancelRename: () => state.set({ renaming: "" }),

    async rename(from: string, to: string): Promise<void> {
      s.renaming = "";
      if (!to || to === from) return state.notify();
      try {
        await backend.designRename(workspace, from, to);
        events.changed({ renamed: [from, to] });
        events.notify(`"${from}" diganti nama jadi "${to}"`);
        await load();
      } catch (e) {
        fail(e);
        state.notify();
      }
    },
    async restore(archived: ArchivedDesign): Promise<void> {
      try {
        const name = await backend.designRestore(workspace, archived.id);
        events.changed({ added: name });
        events.notify(`"${name}" dipulihkan`);
        await load();
      } catch (e) {
        fail(e);
      }
    },
    /** False when it failed (the menu then closes). */
    async duplicate(design: DesignInfo): Promise<boolean> {
      try {
        const copy = await backend.designDuplicate(workspace, design.name);
        events.changed({ added: copy });
        events.notify(`Disalin sebagai "${copy}"`);
        await load();
        return true;
      } catch (e) {
        fail(e);
        return false;
      }
    },
    blueprints: () => backend.specList(workspace).catch(() => []),
    /** False when it failed (the menu then closes). */
    async useIn(blueprint: string, design: DesignInfo): Promise<boolean> {
      try {
        await backend.flowLinkDesign(workspace, blueprint, design.name);
        events.notify(`"${design.name}" dipakai di Review UI ${blueprint}`);
        await load();
        return true;
      } catch (e) {
        fail(e);
        return false;
      }
    },
    /** Moves designs to the archive, one by one; how many went. */
    async archive(names: string[]): Promise<number> {
      let done = 0;
      for (const name of names) {
        try {
          await backend.designDocRemove(workspace, name);
          events.changed({ removed: name });
          done++;
        } catch (e) {
          fail(e);
        }
      }
      return done;
    },
  };
}

export type DesignList = ReturnType<typeof useDesignList>;
