import type { SessionState } from "@shared/api/types";

export const STATE_WORD: Record<SessionState, string> = {
  busy: "bekerja",
  ask: "minta izin",
  idle: "menunggu",
  done: "selesai",
};

/** "bekerja · Edit backup.rs" — the state word once, then what it does. */
export function stateText(state: SessionState, detail: string): string {
  const word = STATE_WORD[state];
  if (!detail || detail === word) return word;
  return detail.startsWith(word) ? detail : `${word} · ${detail}`;
}
