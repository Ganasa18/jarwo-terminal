// The plugin language of a file: an exact name first, then the longest suffix.
import type { PluginSyntax } from "../api";

/** Files whose own language also drives completion and errors: a plugin does not take them over. */
const KEPT = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css", ".scss", ".less", ".html", ".htm", ".md"];

export function syntaxFor(syntaxes: readonly PluginSyntax[], file: string): PluginSyntax | undefined {
  const name = file.split("/").pop()!.toLowerCase();
  if (KEPT.some((k) => name.endsWith(k))) return undefined;
  let best: PluginSyntax | undefined;
  let length = 0;
  for (const s of syntaxes) {
    if (s.filenames.includes(name)) return s;
    for (const e of s.extensions) {
      if (e.length > length && name.length > e.length && name.endsWith(e)) [best, length] = [s, e.length];
    }
  }
  return best;
}
