// Model per tugas: model configs and their levels, edited without touching
// the settings in place (the same rules as domains/pipeline/levels.rs). No DOM.
import type { LevelAgent, ModelConfig, ModelLevel, Orchestration, OrchestrationModels } from "@shared/api/types";

/** An agent choice that names a config. */
export const CONFIG = "config:";
export const MAX_LEVELS = 8;
export const MAX_LEVEL_AGENTS = 6;

export const isConfig = (agent: string) => agent.startsWith(CONFIG);
export const configName = (agent: string) => agent.slice(CONFIG.length);

/** The levels a new config starts with, highest first; the owner adds the agents. */
const STARTER: [string, string][] = [
  ["High", "arsitektur, keamanan, lintas modul"],
  ["Medium", "fitur kecil, beberapa file, ada tes"],
  ["Low", "teks, config, ganti nama, satu file"],
];

/** "High · Medium · Low". */
export function levelNames(cfg: ModelConfig): string {
  return cfg.levels.map((l) => l.name).join(" · ") || "belum ada level";
}

/** A name not used yet: "config 1", "config 2", … */
export function freeName(configs: ModelConfig[], base = "config"): string {
  const taken = new Set(configs.map((c) => c.name.toLowerCase()));
  for (let i = 1; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Where a config is picked in the settings, in the owner's words. */
export function usedBy(s: Orchestration, name: string): string[] {
  const is = (agent: string) => isConfig(agent) && configName(agent).toLowerCase() === name.toLowerCase();
  const out: string[] = [];
  if (is(s.executor)) out.push("Eksekusi issue");
  if (is(s.reviewer)) out.push("AI reviewer");
  if (is(s.qa.agent)) out.push("penguji QA");
  for (const r of s.labels) if (is(r.agent)) out.push(`label ${r.label}`);
  return out;
}

/** `list` with the item at `from` moved to `to`. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/** Edits to the configs, each giving the new models. */
export const edit = {
  add(m: OrchestrationModels): [OrchestrationModels, string] {
    const name = freeName(m.configs);
    const levels: ModelLevel[] = STARTER.map(([n, about]) => ({ name: n, about, agents: [] }));
    return [{ ...m, configs: [...m.configs, { name, levels }] }, name];
  },
  config(m: OrchestrationModels, name: string, patch: Partial<ModelConfig>): OrchestrationModels {
    return { ...m, configs: m.configs.map((c) => (c.name === name ? { ...c, ...patch } : c)) };
  },
  remove(m: OrchestrationModels, name: string): OrchestrationModels {
    return { ...m, configs: m.configs.filter((c) => c.name !== name) };
  },
  levels(m: OrchestrationModels, name: string, change: (levels: ModelLevel[]) => ModelLevel[]): OrchestrationModels {
    const cfg = m.configs.find((c) => c.name === name);
    return cfg ? edit.config(m, name, { levels: change(cfg.levels) }) : m;
  },
  addLevel(m: OrchestrationModels, name: string): OrchestrationModels {
    return edit.levels(m, name, (ls) => {
      const taken = new Set(ls.map((l) => l.name.toLowerCase()));
      let n = 1;
      while (taken.has(`level ${n}`)) n++;
      return ls.length >= MAX_LEVELS ? ls : [...ls, { name: `level ${n}`, about: "", agents: [] }];
    });
  },
  level(m: OrchestrationModels, name: string, index: number, patch: Partial<ModelLevel>): OrchestrationModels {
    return edit.levels(m, name, (ls) => ls.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  },
  agents(m: OrchestrationModels, name: string, index: number, change: (agents: LevelAgent[]) => LevelAgent[]): OrchestrationModels {
    return edit.levels(m, name, (ls) => ls.map((l, i) => (i === index ? { ...l, agents: change(l.agents) } : l)));
  },
};

/** The level names across every config, for the fallback and review choices. */
export function allLevelNames(m: OrchestrationModels): string[] {
  const seen = new Map<string, string>();
  for (const c of m.configs) for (const l of c.levels) if (!seen.has(l.name.toLowerCase())) seen.set(l.name.toLowerCase(), l.name);
  return [...seen.values()];
}
