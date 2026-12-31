import type { FlowOpened, ReviewStage } from "@shared/api/types";
import { reviewComplete, reviewStages } from "./stages";

export type PipelineProgress =
  | { phase: "review"; done: number; total: number; next: ReviewStage }
  | { phase: "issues" }
  | { phase: "execution"; done: number; total: number };

export function pipelineProgress(flow: FlowOpened): PipelineProgress {
  const { pipeline } = flow;
  const remaining = reviewStages.filter((stage) => !reviewComplete(pipeline[stage].status));
  if (remaining.length) return { phase: "review", done: reviewStages.length - remaining.length, total: reviewStages.length, next: remaining[0] };
  if (!pipeline.cards.length) return { phase: "issues" };
  return { phase: "execution", done: pipeline.cards.filter((card) => card.status === "selesai").length, total: pipeline.cards.length };
}

export function workflowIssueIds(text: string): string[] {
  const subject = /^([a-zA-Z0-9_-]+)\s+(?:→|dijalankan\b|selesai\b|dikembalikan\b|dipindahkan\b|terblokir\b|dibuat\b)/.exec(text);
  if (subject) return [subject[1]];
  const about = /^([a-zA-Z0-9_]*-\d+): /.exec(text);
  if (about) return [about[1]];
  const blocked = /^Berhenti: tidak ada issue yang bisa dijalankan \(terblokir: ([^)]+)\)/.exec(text);
  return blocked && blocked[1] !== "-" ? [...new Set(blocked[1].split(",").map((id) => id.trim()))] : [];
}

export function workflowLog(lines: string[], issueId?: string): { time: string; text: string }[] {
  return lines.slice().reverse().map((line) => {
    const parts = /^(\d{2}:\d{2}:\d{2})\s+(.+)$/.exec(line);
    return parts ? { time: parts[1], text: parts[2] } : { time: "", text: line };
  }).filter(({ text }) => !issueId || workflowIssueIds(text).includes(issueId));
}
