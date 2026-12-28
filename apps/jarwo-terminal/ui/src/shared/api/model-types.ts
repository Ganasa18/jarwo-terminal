// Model configs of the orchestration page: levels, their agents and the models a CLI offers
// (domains/pipeline/levels.rs, domains/agent/models.rs).
/** One agent of a level: its CLI, model and effort (empty: the CLI's own). */
export interface LevelAgent {
  agent: string;
  model: string;
  effort: string;
}

/** A level of a model config; its agents are tried in order. */
export interface ModelLevel {
  name: string;
  /** What kind of card belongs here; Jev reads it. */
  about: string;
  agents: LevelAgent[];
}

/** Levels from the highest (strongest) to the lowest (cheapest). */
export interface ModelConfig {
  name: string;
  levels: ModelLevel[];
}

export interface OrchestrationModels {
  configs: ModelConfig[];
  /** Jev gives each issue a level; off, the fallback level. */
  jev: boolean;
  /** The level when Jev is off or unsure (by name). */
  fallback: string;
  /** A card sent back or blocked runs one level higher. */
  escalate: boolean;
  /** The level for AI reviewers and QA testers picked as a config. */
  review_level: string;
}

/** A model a CLI offers the login on this PC (agent_models). */
export interface ModelInfo {
  id: string;
  name: string;
  efforts: string[];
}

export interface ModelList {
  agent: string;
  models: ModelInfo[];
  source: string;
  /** Why no list could be read (a model can still be typed). */
  error: string;
}
