// What the Plugin page says about plugins: the words for what they bring, the
// filters of the Orca tab, and why some cannot be used.
import type { PluginItem, PluginSupport } from "../api";

const KINDS: Record<string, string> = {
  themes: "Tema", terminalThemes: "Tema", iconThemes: "Ikon file", syntaxes: "Bahasa kode", panels: "Panel", customEditors: "Editor file",
  newFiles: "File baru", commands: "Perintah", keybindings: "Pintasan", mcpServers: "Alat agen", statusBarItems: "Status bar", events: "Reaksi otomatis",
  hooks: "Reaksi otomatis", settings: "Setelan", fonts: "Huruf", languagePacks: "Terjemahan Orca", vmRecipes: "Mesin virtual", worker: "Kode yang berjalan",
};

/** "Tema", "Panel": each once. */
export function kindWords(kinds: readonly string[]): string[] {
  return [...new Set(kinds.map((k) => KINDS[k] ?? "Lainnya"))];
}

export const SUPPORT_WORDS: Record<PluginSupport, string> = { ok: "Cocok", part: "Sebagian", no: "Belum bisa" };

/** The kinds Jarwo can use, for the Orca tab's filter. */
export const USABLE_KINDS = ["Tema", "Ikon file", "Bahasa kode", "Panel", "Editor file", "Perintah", "Alat agen"] as const;

export interface PluginFilter {
  support: PluginSupport | "all";
  /** A word of USABLE_KINDS, or "". */
  kind: string;
  origin: "orca" | "community" | "all";
  query: string;
}

export function filterPlugins(list: readonly PluginItem[], f: PluginFilter): PluginItem[] {
  const q = f.query.trim().toLowerCase();
  return list.filter((p) =>
    (f.support === "all" || p.support === f.support)
    && (f.origin === "all" || p.origin === f.origin)
    && (!f.kind || kindWords(p.kinds).includes(f.kind))
    && (!q || `${p.name} ${p.id} ${p.description}`.toLowerCase().includes(q)));
}

export function countSupport(list: readonly PluginItem[]): Record<PluginSupport, number> {
  const out = { ok: 0, part: 0, no: 0 };
  for (const p of list) out[p.support]++;
  return out;
}

const REASONS: { kinds: string[]; title: string; text: string }[] = [
  { kinds: ["fonts"], title: "Huruf", text: "Jarwo memakai huruf bawaannya" },
  { kinds: ["languagePacks"], title: "Terjemahan Orca", text: "Hanya berlaku untuk menu milik Orca" },
  { kinds: ["vmRecipes"], title: "Mesin virtual Orca", text: "Jarwo memakai mesin virtualnya sendiri" },
];

/** Why plugins cannot be used, the commonest first. Each plugin counts once. */
export function reasons(list: readonly PluginItem[]): { title: string; text: string; count: number }[] {
  const counts = new Map<string, { title: string; text: string; count: number }>();
  for (const p of list) {
    if (p.support !== "no") continue;
    const r = REASONS.find((x) => x.kinds.some((k) => p.missing.includes(k))) ?? { title: "Lainnya", text: "Isinya belum didukung Jarwo" };
    const row = counts.get(r.title) ?? { title: r.title, text: r.text, count: 0 };
    row.count++;
    counts.set(r.title, row);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}
