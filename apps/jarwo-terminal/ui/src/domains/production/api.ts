// Produksi Video: the videos agents make in a chat, HyperFrames that renders
// them on this PC, and what each agent may do with it (backend:
// routes/ipc/production.rs → domains/production). A chat's card names its
// session; the backend finds the workspace.
import type { ApiClient } from "@shared/api";

export type ProductionState = "draft" | "waiting" | "building" | "rendering" | "ready" | "failed" | "stopped";

export interface Scene {
  name: string;
  /** What is seen and heard. */
  about: string;
  /** First frame, and how many. */
  from: number;
  frames: number;
}

export interface VideoVersion {
  n: number;
  draft: boolean;
  width: number;
  height: number;
  frames: number;
  sound: boolean;
  bytes: number;
  at: number;
}

export interface Production {
  id: string;
  title: string;
  state: ProductionState;
  size: string;
  fps: number;
  scenes: Scene[];
  versions: VideoVersion[];
  /** Why it failed. */
  problem: string;
  updated: number;
}

export interface EngineStatus {
  version: string;
  installed: boolean;
  installing: boolean;
  /** Why it cannot render; "" when it can. */
  problem: string;
}

export interface AbilityTable {
  agents: { id: string; name: string }[];
  rows: { id: string; name: string; /** HyperFrames' own name for it. */ skill: string; /** Jarwo can do it already. */ ready: boolean; on: string[] }[];
}

export interface ProductionApi {
  production(session: string, id: string): Promise<Production>;
  /** The owner's yes to the storyboard. */
  productionApprove(session: string, id: string): Promise<Production>;
  productionCancel(session: string, id: string): Promise<void>;
  /** A piece of a version's video (base64). */
  productionFile(session: string, id: string, version: number, offset: number): Promise<{ size: number; data: string }>;
  /** A copy in Downloads; its path. */
  productionSave(session: string, id: string, version: number): Promise<string>;
  hyperframes(): Promise<EngineStatus>;
  /** Starts in the background; `hyperframes` says how it goes. */
  hyperframesInstall(): Promise<void>;
  hyperframesRemove(): Promise<void>;
  /** The newest version there is. */
  hyperframesLatest(): Promise<string>;
  hyperframesAbilities(): Promise<AbilityTable>;
  hyperframesAbilitySet(agent: string, ability: string, on: boolean): Promise<AbilityTable>;
}

export function createProductionApi({ call }: ApiClient): ProductionApi {
  return {
    production: (session, id) => call("production_open", { session, id }),
    productionApprove: (session, id) => call("production_approve", { session, id }),
    productionCancel: async (session, id) => { await call("production_cancel", { session, id }); },
    productionFile: (session, id, version, offset) => call("production_file", { session, id, version, offset }),
    productionSave: (session, id, version) => call("production_save", { session, id, version }),
    hyperframes: () => call("production_engine"),
    hyperframesInstall: async () => { await call("production_engine_install"); },
    hyperframesRemove: async () => { await call("production_engine_remove"); },
    hyperframesLatest: () => call("production_engine_latest"),
    hyperframesAbilities: () => call("production_abilities"),
    hyperframesAbilitySet: (agent, ability, on) => call("production_ability_set", { agent, ability, on }),
  };
}
