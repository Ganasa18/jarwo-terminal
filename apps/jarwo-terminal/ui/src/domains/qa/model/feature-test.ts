// How a feature test reads: its state in words, its steps in order, and where
// a step sits on its video. No DOM.
import type { FeatureTest, FeatureTestState } from "@shared/api/feature-test-types";
import type { Tone } from "@shared/ui/atoms/pill/pill";
import { autoRows } from "./auto-test";

export const TEST_WORD: Record<FeatureTestState, [string, Tone]> = {
  menunggu: ["menunggu", "off"],
  berjalan: ["berjalan", "info"],
  lulus: ["lulus", "ok"],
  gagal: ["gagal", "warn"],
  kurang: ["tidak lengkap", "warn"],
  dihentikan: ["dihentikan", "off"],
  terputus: ["terputus", "warn"],
};

/** 72 000 ms → "1.12". */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}.${String(s % 60).padStart(2, "0")}`;
}

/** How many tests the page lists before "all". */
const RECENT = 6;

/** The newest try of each of the latest tests, and always what runs and what is looked at. `runs` is newest first. */
export function recentRuns(runs: FeatureTest[], chosen: string): FeatureTest[] {
  const newest = runs.filter((r, i) => runs.findIndex((o) => o.title === r.title) === i).slice(0, RECENT);
  return runs.filter((r) => newest.includes(r) || r.state === "berjalan" || r.id === chosen);
}

export interface StepRow {
  name: string;
  kind: "ok" | "bad" | "now" | "wait";
  detail: string;
  /** Said under the name, each translated by itself. */
  notes?: string[];
  at: number | null;
}

/** What was checked, then what is still to come; the first of those is being done while it runs. */
export function stepRows(run: FeatureTest): StepRow[] {
  const done = run.steps.map((s): StepRow => ({ name: s.name, kind: s.ok ? "ok" : "bad", detail: s.detail ?? "", at: s.at }));
  return autoRows(run, [...done, ...run.waiting.map((name, i): StepRow => ({ name, kind: i === 0 && run.state === "berjalan" ? "now" : "wait", detail: "", at: null }))]);
}

/** Seconds into the video; null when the step was before it, or its length is not known yet. */
export function onVideo(at: number, video: { ended: number | null }, seconds: number): number | null {
  if (video.ended === null) return at / 1000;
  if (!seconds) return null;
  const t = at / 1000 - (video.ended / 1000 - seconds);
  return t < 0 || t > seconds ? null : t;
}
