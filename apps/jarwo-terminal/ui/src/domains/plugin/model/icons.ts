// The icon a plugin's icon theme gives a file or folder, as Orca picks it:
// the exact name, then the longest extension, then the generic one.
import type { PluginIcons } from "../api";

/** A map's entry, its keys compared without case. */
function entry(map: Record<string, string> | undefined, key: string): string | undefined {
  if (!map) return undefined;
  if (Object.hasOwn(map, key)) return map[key];
  const found = Object.keys(map).find((k) => k.toLowerCase() === key);
  return found === undefined ? undefined : map[found];
}

function path(icons: PluginIcons, name: string, dir: boolean, open: boolean): string | undefined {
  const { map } = icons;
  const key = name.toLowerCase();
  if (dir) {
    const closed = entry(map.folderNames, key) ?? map.icons?.folder;
    return open ? entry(map.folderNamesExpanded, key) ?? map.icons?.["folder-open"] ?? closed : closed;
  }
  const exact = entry(map.fileNames, key);
  if (exact) return exact;
  for (let dot = key.indexOf("."); dot >= 0; dot = key.indexOf(".", dot + 1)) {
    const hit = entry(map.fileExtensions, key.slice(dot + 1));
    if (hit) return hit;
  }
  return map.icons?.file;
}

/** The icon as an `<img>` address (a script in the SVG cannot run there), "" for none. */
export function fileIcon(icons: PluginIcons | null, name: string, dir = false, open = false): string {
  const svg = icons && icons.files[path(icons, name, dir, open) ?? ""];
  return svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : "";
}
