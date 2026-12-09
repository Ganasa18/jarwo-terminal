// Setelan › Gaya desain: the design looks (built-in, changed, hidden and the
// owner's own) and the two rules for Spec, saved a moment after each change.
// The canvas agent and Spec's style question read the list in use
// (design/agent/named-styles.ts), so it follows every save. No DOM.
import type { Backend } from "@app/backend";
import type { DesignStyle, DesignStyleEntry, DesignStyles } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState } from "@shared/state";
import { NAMED_STYLES, useNamedStyles } from "@domains/design";

export type StyleFilter = "semua" | "bawaan" | "buatanku" | "sembunyi";

export interface DesignStylesState {
  catalog: DesignStyles | null;
  /** The look being edited, by id. */
  open: string;
  filter: StyleFilter;
  query: string;
  /** Rows of the list drawn so far (more as it is scrolled). */
  shown: number;
  saving: boolean;
  saved: boolean;
  error: string;
}

export const STYLE_PAGE = 30;
const SAVE_AFTER = 500;

const builtinOf = (id: string): DesignStyle | undefined => {
  const s = NAMED_STYLES.find((x) => x.name.toLowerCase().replace(/[^a-z0-9]/g, "") === id);
  return s && { id, name: s.name, also: s.also ?? [], base: s.base, look: s.look, fits: s.fits ?? [] };
};

/** The looks a filter and a search leave. */
export function visibleStyles(s: DesignStylesState): DesignStyleEntry[] {
  const q = s.query.trim().toLowerCase();
  return (s.catalog?.styles ?? []).filter((e) =>
    (s.filter === "semua" || (s.filter === "bawaan" && e.kind !== "custom") || (s.filter === "buatanku" && e.kind === "custom") || (s.filter === "sembunyi" && e.hidden))
    && (!q || [e.name, ...e.also, e.base, e.look].join(" ").toLowerCase().includes(q)));
}

/** "custom" when the owner made it, "edited" when a built-in look differs from its first words. */
function kindOf(e: DesignStyleEntry): DesignStyleEntry["kind"] {
  if (e.kind === "custom") return "custom";
  const b = builtinOf(e.id);
  if (!b) return "custom";
  const same = b.name === e.name && b.base === e.base && b.look === e.look && b.also.join("|") === e.also.join("|") && b.fits.join("|") === e.fits.join("|");
  return same ? "builtin" : "edited";
}

export function useDesignStyles(backend: Backend) {
  const state = createState<DesignStylesState>({ catalog: null, open: "", filter: "semua", query: "", shown: STYLE_PAGE, saving: false, saved: false, error: "" });
  const s = state.value;
  let timer = 0;
  let fresh = 0;

  const follow = (c: DesignStyles) => useNamedStyles(c.styles, c.mix);

  async function load(): Promise<void> {
    try {
      const catalog = await backend.designStyles();
      follow(catalog);
      state.set({ catalog, open: s.open || catalog.styles[0]?.id || "" });
    } catch (e) {
      state.set({ error: errorMessage(e) });
    }
  }

  async function save(): Promise<void> {
    const c = s.catalog;
    if (!c) return;
    // A new look is kept on screen, unsaved, until it says what it looks like.
    const unfinished = c.styles.filter((e) => e.id.startsWith("new-") && e.look.trim().length < 10);
    state.set({ saving: true, error: "" });
    try {
      const styles = c.styles.filter((e) => !unfinished.includes(e)).map(({ kind: _kind, ...rest }) => rest);
      const back = await backend.designStylesSave({ decide: c.decide, mix: c.mix, styles });
      follow(back);
      // A new look got its id: keep it open, by its name.
      const was = c.styles.find((e) => e.id === s.open);
      const open = back.styles.find((e) => e.id === s.open)?.id ?? back.styles.find((e) => e.name === was?.name)?.id ?? s.open;
      state.set({ catalog: { ...back, styles: [...back.styles, ...unfinished] }, open, saved: true });
    } catch (e) {
      state.set({ error: errorMessage(e) });
    } finally {
      state.set({ saving: false });
    }
  }

  function change(catalog: DesignStyles): void {
    state.set({ catalog, saved: false });
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void save(), SAVE_AFTER);
  }

  const edit = (id: string, patch: Partial<DesignStyleEntry>) => {
    if (!s.catalog) return;
    change({ ...s.catalog, styles: s.catalog.styles.map((e) => (e.id === id ? { ...e, ...patch, kind: kindOf({ ...e, ...patch }) } : e)) });
  };

  return {
    state,
    enter: () => void load(),
    setRules(patch: Partial<Pick<DesignStyles, "decide" | "mix">>) {
      if (s.catalog) change({ ...s.catalog, ...patch });
    },
    select: (open: string) => state.set({ open }),
    filter: (filter: StyleFilter) => state.set({ filter, shown: STYLE_PAGE }),
    search: (query: string) => state.set({ query, shown: STYLE_PAGE }),
    more: () => state.set({ shown: s.shown + STYLE_PAGE }),
    edit,
    toggleHidden: (id: string) => {
      const e = s.catalog?.styles.find((x) => x.id === id);
      if (e) edit(id, { hidden: !e.hidden });
    },
    /** A new look of the owner's, opened to fill in (saved once it has its words). */
    add() {
      if (!s.catalog) return;
      const taken = new Set(s.catalog.styles.map((e) => e.name.toLowerCase()));
      let n = 1;
      while (taken.has(`gaya baru ${n}`)) n++;
      const id = `new-${++fresh}`;
      const entry: DesignStyleEntry = { id, name: `Gaya baru ${n}`, also: [], base: "editorial", look: "", fits: [], kind: "custom", hidden: false };
      // Not saved until it has a look: the backend asks for one.
      // Drawn in the list (it comes last), past the rows drawn so far.
      const styles = [...s.catalog.styles, entry];
      state.set({ catalog: { ...s.catalog, styles }, open: id, filter: "semua", query: "", shown: Math.max(s.shown, styles.length) });
    },
    remove(id: string) {
      if (!s.catalog) return;
      const left = s.catalog.styles.filter((e) => e.id !== id);
      state.set({ open: left[0]?.id ?? "" });
      change({ ...s.catalog, styles: left });
    },
    /** A built-in look back to its first words. */
    reset(id: string) {
      const b = builtinOf(id);
      if (b) edit(id, { ...b });
    },
  };
}

export type DesignStylesHook = ReturnType<typeof useDesignStyles>;
