// The Kode view's tabs: which files (or diffs) are open, which one shows,
// and the "close without saving?" rule. No editor and no DOM here.

export interface TabItem {
  path: string;
  /** "plugin": the file in a plugin's editor. */
  kind: "file" | "diff" | "plugin";
}

export function useEditorTabs() {
  const tabs: TabItem[] = [];
  let active: TabItem | null = null;
  /** An unsaved tab whose ✕ was clicked once, for a few seconds. */
  let closing: TabItem | null = null;

  return {
    list: () => tabs,
    get active() {
      return active;
    },
    set active(tab: TabItem | null) {
      active = tab;
    },
    /** The tab for a file or its diff, opened if it is not yet. */
    tabFor(path: string, kind: TabItem["kind"]): TabItem {
      let tab = tabs.find((t) => t.path === path && t.kind === kind);
      if (!tab) {
        tab = { path, kind };
        tabs.push(tab);
      }
      return tab;
    },
    /** Unsaved: the first ✕ only warns (false), a second within 4 s closes. */
    mayClose(tab: TabItem, unsaved: boolean): boolean {
      if (unsaved && closing !== tab) {
        closing = tab;
        window.setTimeout(() => closing === tab && (closing = null), 4000);
        return false;
      }
      closing = null;
      return true;
    },
    /** Takes a tab away; the one to show next, and whether its file is still open in another tab. */
    remove(tab: TabItem): { next: TabItem | undefined; fileStillOpen: boolean } {
      const i = tabs.indexOf(tab);
      tabs.splice(i, 1);
      return { next: tabs[Math.min(i, tabs.length - 1)], fileStillOpen: tabs.some((t) => t.path === tab.path) };
    },
    clear() {
      tabs.length = 0;
      active = null;
    },
  };
}

export type EditorTabs = ReturnType<typeof useEditorTabs>;
