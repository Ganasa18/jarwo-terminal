// What the plugins in use put into the window: one state the window's shell
// (theme), the Kode view (code colours, languages) and its file tree (icons)
// follow. No DOM.
import { createState } from "@shared/state";
import type { PluginApi, PluginContent, RawContributions } from "../api";
import { readContributions, type Contributions } from "../model/contributions";

export const pluginContent = createState<PluginContent>({ theme: null, icons: null, syntaxes: [] });

/** The panels, commands, status bar items and editors of the plugins in use. */
let raw: RawContributions = { plugins: [], status: {} };
export const contributions = createState<Contributions>(readContributions(raw));

export async function loadPluginContent(backend: Pick<PluginApi, "pluginContent" | "pluginContributions">): Promise<void> {
  const [content, added] = await Promise.all([backend.pluginContent(), backend.pluginContributions()]);
  pluginContent.set(content);
  raw = added;
  contributions.set(readContributions(raw));
}

/** A plugin changed what one of its status bar items shows. */
export function statusChanged(item: string, now: Record<string, unknown>): void {
  raw.status[item] = now;
  contributions.set(readContributions(raw));
}
