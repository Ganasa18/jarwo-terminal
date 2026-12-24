/** What the board recorded about an issue (domains/pipeline/diagnostics.rs). */
export interface IssueMetric {
  issue_id: string;
  attempts?: number;
  reviews?: number;
  qa_attempts?: number;
  review_rejections?: number;
  qa_rejections?: number;
  /** Times the owner asked for changes. */
  owner_returns?: number;
  /** Done without a second try; null when that is not known. */
  first_pass?: boolean | null;
  /** Milliseconds per stage, up to now; null for cards from before it was recorded. */
  stage_ms?: Record<string, number> | null;
  /** What its sessions used, from the CLIs' own logs; null when none was read. */
  usage?: IssueUsage | null;
}

/** Tokens as a CLI logged them. */
export interface TokenCount {
  calls: number;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  /** Only what a CLI wrote down itself (Pi, OpenCode); never worked out. */
  cost: number | null;
}

export interface IssueUsage extends TokenCount {
  /** Tokens per role. */
  roles: Partial<Record<"worker" | "review" | "qa", number>>;
  sessions: number;
  /** Sessions whose log could not be read (yet). */
  unread: number;
}

/** The project's tests as Jarwo ran them (domains/pipeline/test_gate.rs). */
export interface TestRun {
  /** changed: passed, but the work changed meanwhile; error: could not run. */
  state: "running" | "passed" | "failed" | "timeout" | "changed" | "error";
  command: string;
  commit: string;
  code: number | null;
  started: number;
  ended: number;
  /** The end of its output. */
  output: string;
  fails: number;
}

/** Jarwo runs the owner's test command before a card goes on. */
export interface TestGate {
  on: boolean;
  command: string;
  /** "Coba sekarang", since the app started. */
  trial: TestRun | null;
}

/** What the board recorded beside its cards. */
export interface FlowRecords {
  issue_metrics?: IssueMetric[];
  /** The last run of each card's tests, by card id. */
  test_runs?: Record<string, TestRun>;
}
