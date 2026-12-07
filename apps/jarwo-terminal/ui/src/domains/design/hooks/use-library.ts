// The reference library's state: the owner's pictures (read from the
// backend), Jarwo's examples and the bank, the filters, what is picked and
// how many tiles show. No DOM: components/library draws it.
import type { Backend } from "@app/backend";
import { BANK, type BankLink } from "../references/ref-bank";
import { matchesLibrary, type LibraryEntry, type LibraryFilters } from "../references/library-model";
import { BUILT_IN, type LibraryItem } from "../references/refs";

/** One tile: a picture of the owner's, Jarwo's, the bank's, or a bank link without one. */
export interface LibraryTile extends LibraryEntry {
  id: string;
  name: string;
  tags: LibraryItem["tags"];
  source: "owner" | "jarwo" | "bank";
  note?: string;
  item?: LibraryItem;
  link?: BankLink;
}

export interface LibraryEvents {
  /** The owner's pictures were read (or failed to be). */
  loaded(): void;
}

export function useLibrary(backend: Backend, events: LibraryEvents) {
  const s = {
    items: [] as LibraryItem[],
    filter: { platform: "all", product: "", source: "owner", query: "", sort: "recent" } as LibraryFilters,
    picked: "",
    disposed: false,
    loading: true,
    loadError: "",
    readId: 0,
    limit: 24,
    /** Added by the importer while the library was open. */
    imported: [] as LibraryItem[],
    /** The bank link waiting for a pasted screenshot. */
    arming: "",
    /** A tile was dropped on the canvas: the library closes when the drag ends. */
    dropped: false,
  };
  const builtIn: LibraryItem[] = BUILT_IN.map(({ file: _file, ...rest }) => rest);

  async function load(): Promise<void> {
    const current = ++s.readId;
    try {
      const list = await backend.designRefs();
      if (s.disposed || current !== s.readId) return;
      s.items = list.map((x) => ({ ...x, source: "owner" as const }));
      if (s.loading && !s.items.length) s.filter.source = "all";
      s.loadError = "";
    } catch (error) {
      if (s.disposed || current !== s.readId) return;
      s.loadError = String(error);
    }
    s.loading = false;
    events.loaded();
  }

  const entries = (): LibraryTile[] => [
    ...[...s.items].reverse().map((x) => ({ id: x.id, name: x.name, tags: x.tags, source: "owner" as const, note: x.note, item: x })),
    ...builtIn.map((x) => ({ id: x.id, name: x.name, tags: x.tags, source: "jarwo" as const, item: x })),
    // Bank pictures first, then links.
    ...[...BANK].sort((a, b) => Number(!!b.file) - Number(!!a.file)).map((b) => ({ id: b.url + (b.file ?? ""), name: b.name, tags: b.tags, source: "bank" as const, link: b, author: b.by })),
  ];

  const shown = (): LibraryTile[] => {
    const list = entries().filter((x) => matchesLibrary(x, s.filter));
    return s.filter.sort === "name" ? list.sort((a, b) => a.name.localeCompare(b.name)) : list;
  };

  const untagged = (x: LibraryItem) => x.source === "owner" && !Object.keys(x.tags ?? {}).length;
  const savedFrom = (url: string) => s.items.some((x) => (x.note ?? "").includes(url));
  /** The picked picture of the owner's or Jarwo's. */
  const pickedItem = () => s.items.find((i) => i.id === s.picked) ?? builtIn.find((i) => i.id === s.picked);

  /** Imported pictures: shown first, newest on top, then read again. */
  function saved(list: LibraryItem[]): void {
    s.readId++;
    s.items.push(...list);
    s.imported.push(...list);
    Object.assign(s.filter, { source: "owner", sort: "recent", query: "", product: "" });
    s.limit = 24;
    s.loading = false;
    s.loadError = "";
    if (s.filter.platform === "unassigned") s.filter.platform = "all";
    void load();
  }

  function resetFilter(): void {
    Object.assign(s.filter, { platform: "all", product: "", query: "", source: "all", sort: "recent" });
    s.limit = 24;
    s.picked = "";
  }

  return { s, builtIn, load, entries, shown, untagged, savedFrom, pickedItem, saved, resetFilter };
}

export type Library = ReturnType<typeof useLibrary>;
