// Time and attempts per issue, from the board's `issue_metrics`
// (domains/pipeline/diagnostics.rs). The backend's stages are folded into the
// five the owner cares about; time in Backlog is left out.
import type { IssueMetric, IssueUsage, TokenCount } from "@shared/api/metric-types";
import { getLang } from "@shared/i18n";
import type { FlowCard } from "@shared/api/types";

export type Stage = "queue" | "work" | "review" | "qa" | "owner";
export const STAGES: readonly (readonly [Stage, string])[] = [["queue", "Antre"], ["work", "Agen bekerja"], ["review", "Review AI"], ["qa", "QA"], ["owner", "Menunggu kamu"]];

/** A blocked card waits for the owner too. */
const FROM: Record<Stage, string[]> = {
  queue: ["worker_queue", "review_queue", "qa_queue"],
  work: ["worker"],
  review: ["review"],
  qa: ["qa"],
  owner: ["owner_review", "blocked"],
};

export type Outcome = "first" | "again" | "running" | "waiting" | "unknown";

export interface CardMetric {
  card: FlowCard;
  /** Milliseconds per stage; null when nothing was recorded (cards from before the records). */
  ms: Record<Stage, number> | null;
  total: number;
  work: number;
  reviews: number;
  qa: number;
  /** Times the review, QA or the owner sent it back. */
  returned: number;
  outcome: Outcome;
  usage: IssueUsage | null;
}

function outcome(card: FlowCard, m: IssueMetric | undefined): Outcome {
  if (card.status === "backlog") return "waiting";
  if (card.status !== "selesai") return "running";
  if (m?.first_pass === true) return "first";
  return m?.first_pass === false ? "again" : "unknown";
}

export function cardMetric(card: FlowCard, all: IssueMetric[] | undefined): CardMetric {
  const m = all?.find((x) => x.issue_id === card.id);
  const times = m?.stage_ms;
  const sum = (stage: Stage) => FROM[stage].reduce((n, key) => n + (times?.[key] ?? 0), 0);
  const ms = times ? { queue: sum("queue"), work: sum("work"), review: sum("review"), qa: sum("qa"), owner: sum("owner") } : null;
  return {
    card, ms,
    total: ms ? STAGES.reduce((n, [stage]) => n + ms[stage], 0) : 0,
    work: m?.attempts ?? 0, reviews: m?.reviews ?? 0, qa: m?.qa_attempts ?? 0,
    returned: (m?.review_rejections ?? 0) + (m?.qa_rejections ?? 0) + (m?.owner_returns ?? 0),
    outcome: outcome(card, m),
    // Read, but nothing in it yet: as good as not known.
    usage: m?.usage && tokens(m.usage) ? m.usage : null,
  };
}

/** Everything the model read and wrote, what came from the cache too. */
export function tokens(u: TokenCount): number {
  return u.input + u.output + u.cache_read + u.cache_write;
}

/** "9,4 jt" or "9.4M", in the page's language. */
export function amount(n: number): string {
  return new Intl.NumberFormat(getLang(), { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function money(usd: number): string {
  if (usd > 0 && usd < 0.01) return "<$" + new Intl.NumberFormat(getLang(), { minimumFractionDigits: 2 }).format(0.01);
  return "$" + new Intl.NumberFormat(getLang(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(usd);
}

export interface Summary {
  issues: number;
  done: number;
  /** Done issues whose attempts are known, and those that passed on the first. */
  judged: number;
  first: number;
  /** Middle time of the done issues; null when none was recorded. */
  median: number | null;
  owner: number;
  /** Every issue's tokens; the cost null when no CLI logged one. */
  tokens: number;
  cost: number | null;
}

export function summarize(rows: CardMetric[]): Summary {
  const done = rows.filter((r) => r.card.status === "selesai");
  const times = done.filter((r) => r.total > 0).map((r) => r.total).sort((a, b) => a - b);
  const mid = times.length >> 1;
  return {
    issues: rows.length,
    done: done.length,
    judged: done.filter((r) => r.outcome !== "unknown").length,
    first: done.filter((r) => r.outcome === "first").length,
    median: !times.length ? null : times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2,
    owner: rows.reduce((n, r) => n + (r.ms?.owner ?? 0), 0),
    tokens: rows.reduce((n, r) => n + (r.usage ? tokens(r.usage) : 0), 0),
    cost: rows.reduce<number | null>((n, r) => (r.usage?.cost == null ? n : (n ?? 0) + r.usage.cost), null),
  };
}

/** A time said in full, for a title or a card: "18 menit", "5 jam 10 menit". */
export function spoken(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "<1 menit";
  if (min < 60) return `${min} menit`;
  return min % 60 ? `${Math.floor(min / 60)} jam ${min % 60} menit` : `${min / 60} jam`;
}

/** "12 mnt", "1 j 5 mnt", "2 hari 3 j", as the i18n patterns know them. */
export function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "<1 mnt";
  if (min < 60) return `${min} mnt`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} j ${min % 60} mnt`;
  const hours = Math.round(min / 60);
  return `${Math.floor(hours / 24)} hari ${hours % 24} j`;
}
