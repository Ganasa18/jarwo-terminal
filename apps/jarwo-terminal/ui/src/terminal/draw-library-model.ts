import { cleanTags, tagsText, type LibraryItem, type Tags } from "./draw-refs";

export type PlatformGroup = "all" | "mobile" | "desktop" | "unassigned";
export type ImportPlatform = Exclude<PlatformGroup, "all"> | "both";
export type LibrarySource = "owner" | "jarwo" | "bank";

export interface LibraryFilters {
  platform: PlatformGroup;
  product: string;
  source: LibrarySource | "all" | "untagged";
  query: string;
  sort: "recent" | "name";
}

export interface LibraryEntry {
  name: string;
  tags: Tags;
  source: LibrarySource;
  note?: string;
  author?: string;
}

export function groupOf(tags: Tags): ImportPlatform {
  const platforms = cleanTags(tags).platform ?? [];
  const mobile = platforms.includes("phone") || platforms.includes("tablet");
  const desktop = platforms.includes("web") || platforms.includes("desktop");
  if (mobile && desktop) return "both";
  if (mobile) return "mobile";
  if (desktop) return "desktop";
  return "unassigned";
}

/** Keep a tagged tablet or web design's more precise platform when regrouping. */
export function tagsForGroup(group: ImportPlatform, current: Tags = {}): Tags {
  const tags = { ...current };
  if (group === "unassigned") {
    delete tags.platform;
    return tags;
  }
  const platforms = cleanTags(current).platform ?? [];
  const mobile = platforms.filter((p) => p === "phone" || p === "tablet");
  const desktop = platforms.filter((p) => p === "web" || p === "desktop");
  tags.platform = [
    ...(group === "mobile" || group === "both" ? mobile.length ? mobile : ["phone"] : []),
    ...(group === "desktop" || group === "both" ? desktop.length ? desktop : ["web", "desktop"] : []),
  ];
  return tags;
}

const searchable = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();

export function matchesLibrary(entry: LibraryEntry, filter: LibraryFilters): boolean {
  const group = groupOf(entry.tags);
  if (filter.platform !== "all" && group !== filter.platform && !(group === "both" && filter.platform !== "unassigned")) return false;
  if (filter.product && !(cleanTags(entry.tags).product ?? []).includes(filter.product)) return false;
  if (filter.source === "untagged") {
    if (entry.source !== "owner" || Object.keys(cleanTags(entry.tags)).length) return false;
  } else if (filter.source !== "all" && filter.source !== entry.source) return false;
  const query = searchable(filter.query.trim());
  return !query || searchable(`${entry.name} ${tagsText(cleanTags(entry.tags))} ${entry.note ?? ""} ${entry.author ?? ""}`).includes(query);
}

export interface LibraryImport {
  id: string;
  filename: string;
  name: string;
  tags: Tags;
  image?: string;
  state: "reading" | "ready" | "saving" | "saved" | "error";
  error: string;
  note?: string;
}

/** Each completed image stays marked, so retrying only writes the failed ones. */
export async function saveLibraryImports(
  drafts: LibraryImport[],
  save: (item: { name: string; tags: Tags; image: string; note?: string }) => Promise<LibraryItem>,
  changed: () => void = () => {},
): Promise<LibraryItem[]> {
  const saved: LibraryItem[] = [];
  for (const draft of drafts) {
    if (!draft.image || (draft.state !== "ready" && draft.state !== "error")) continue;
    draft.state = "saving";
    draft.error = "";
    changed();
    try {
      const item = await save({ name: draft.name.trim() || draft.filename.replace(/\.[^.]+$/, ""), tags: draft.tags, image: draft.image, note: draft.note });
      draft.state = "saved";
      saved.push(item);
    } catch (error) {
      draft.state = "error";
      draft.error = error instanceof Error ? error.message : String(error);
    }
    changed();
  }
  return saved;
}
