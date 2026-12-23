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
}
