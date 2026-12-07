// Which headings of the design's left panel are folded (mockup
// kanvas-sidebar-rapi.png), per design, kept in this browser only. Stored as
// "differs from the default", so a default can change later. No DOM:
// components/side-panel draws the headings.

export interface SideFolds {
  isFolded(key: string, byDefault?: boolean): boolean;
  toggle(key: string, byDefault?: boolean): void;
  /** Fold or open many headings at once (Collapse all / Expand all). */
  setFolds(keys: string[], fold: boolean): void;
}

/** `design`: the open design's name; `changed`: draw the panel again. */
export function useSideFolds(design: () => string, changed: () => void): SideFolds {
  let folded = new Set<string>();
  let foldedFor = "";
  const storageKey = () => `jarwo.terminal.draw-fold.${design()}`;
  const store = () => {
    try {
      localStorage.setItem(storageKey(), JSON.stringify([...folded]));
    } catch {
      // Private window: folds last until the panel is drawn again.
    }
  };

  function isFolded(key: string, byDefault = false): boolean {
    if (foldedFor !== design()) {
      foldedFor = design();
      try {
        folded = new Set(JSON.parse(localStorage.getItem(storageKey()) ?? "[]") as string[]);
      } catch {
        folded = new Set();
      }
    }
    return folded.has(key) !== byDefault;
  }

  function toggle(key: string, byDefault = false): void {
    const now = isFolded(key, byDefault);
    if (now === byDefault) folded.add(key);
    else folded.delete(key);
    store();
    changed();
  }

  function setFolds(keys: string[], fold: boolean): void {
    isFolded("");
    for (const k of keys) {
      if (fold) folded.add(k);
      else folded.delete(k);
    }
    store();
    changed();
  }

  return { isFolded, toggle, setFolds };
}
