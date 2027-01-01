// Merged cards, who works on them, and what got stuck
// (domains/pipeline/{grouping,cast,stuck}.rs).

/** An agent as it runs: the model and effort are empty when the CLI picks. */
export interface CastAgent {
  agent: string;
  model: string;
  effort: string;
}

/** A session a card had; kept on the card, as sessions are forgotten. */
export interface CastEntry {
  role: "worker" | "review" | "qa";
  session: string;
  agent: string;
  model?: string;
  effort?: string;
  at: number;
  /** It took over: what stopped the one before it (a stuck cause), and that one's model or agent. */
  after?: string;
  from?: string;
}

/** What a card says about its size, how it is merged and who had it. */
export interface CardMerge {
  size?: "" | "kecil" | "sedang" | "besar";
  /** "sendiri": taken out by the owner; "+n": merged by the owner. */
  group?: string;
  cast?: CastEntry[];
}

/** Who would work on, review and test a card, on the settings and quotas of now. */
export type CastPlan = Record<"worker" | "review" | "qa", CastAgent | null>;

export interface FlowMerge {
  cast?: Record<string, CastPlan>;
  /** The issues just written, while none has started: the owner may look at how they are merged. */
  plan?: string[];
}

/** One time a card stood still. */
export interface StuckEvent {
  at: number;
  /** 0 while it lasts. */
  until: number;
  /** Empty: the whole board. */
  card: string;
  title: string;
  cause: string;
  rule: string;
  command: string;
  session: string;
  agent: string;
  model: string;
  effort: string;
  attempt: number;
  did: string;
  to: string;
}

/** The last 24 hours. */
export interface StuckLog {
  worked_ms: number;
  lost_ms: number;
  causes: { cause: string; ms: number; times: number }[];
  /** Newest first. */
  events: StuckEvent[];
  file: string;
  now: number;
}

export type GroupAction = "alone" | "split" | "merge" | "restore";

/** One result of a card, kept in git (domains/pipeline/versions.rs). */
export interface CardVersion {
  commit: string;
  at: number;
  /** Its worker's own line about it. */
  text: string;
  /** Criteria met, when somebody counted, of how many. */
  met?: number | null;
  of: number;
  tests: "" | "passed" | "failed";
  from?: number | null;
  /** What it still misses. */
  open: string[];
  reviewed?: boolean;
}

/** Still open on a done card; "task": made into one, "ok": accepted. */
export interface CardLeft {
  text: string;
  state: "" | "task" | "ok";
}

/** What a revision asked for, after the generator wrote the card (pipeline/asks.rs). */
export interface CardAsk {
  /** The revision that answers it, from 1. */
  round: number;
  by: "owner" | "reviewer" | "qa";
  text: string;
  at: number;
  /** The criteria it takes the place of, by their position. */
  replaces?: number[];
}

/** Every result of a card, and which one is used. */
export interface CardResults {
  versions?: CardVersion[];
  /** The version the reviewer, or the owner, chose, and why. */
  pick?: number | null;
  pick_why?: string;
  /** The version the work goes on from. */
  base?: number | null;
  /** The version that was merged. */
  used?: number | null;
  /** Its review is over: only a conflict with the dev branch is being resolved. */
  settled?: boolean;
  left?: CardLeft[];
  asked?: CardAsk[];
}
