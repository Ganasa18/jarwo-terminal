// Helpers for the handoff dialog. The handoff file itself is written by
// Buddy (src/domains/session/handoff.rs); the dialog shows it and lets the owner
// edit it first.
import type { HandoffChoice } from "@shared/api/types";

export const DEFAULT_CHOICE: HandoffChoice = { summary: true, turns: true, files: true, todo: true, transcript: true };

/** Rough size the new agent pays to read the summary (≈4 chars a token). */
export function roughTokens(text: string): string {
  const tokens = Math.round(text.length / 4);
  return tokens >= 1000 ? `≈ ${(tokens / 1000).toFixed(1)}k token` : `≈ ${tokens} token`;
}

export function kib(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
