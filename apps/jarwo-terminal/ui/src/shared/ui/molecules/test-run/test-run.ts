// How a run of the project's tests went, in words: its state as a pill and the
// line of facts under its command (the Kanban's card, Orkestrasi's test command).
import { el } from "@shared/helpers/dom";
import { getLang } from "@shared/i18n";
import type { TestRun } from "@shared/api/metric-types";
import type { Tone } from "@shared/ui/atoms/pill/pill";

export const TEST_STATE: Record<TestRun["state"], [string, Tone]> = {
  running: ["berjalan", "info"],
  passed: ["lulus", "ok"],
  failed: ["gagal", "warn"],
  timeout: ["melewati batas waktu", "warn"],
  changed: ["kode berubah", "warn"],
  error: ["tidak bisa dijalankan", "warn"],
};

function seconds(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s} dtk` : `${Math.floor(s / 60)} mnt ${s % 60} dtk`;
}

/** When, how long, on which commit, and the exit code when it is not 0. */
export function testFacts(run: TestRun): HTMLElement {
  const at = new Date(run.started);
  const line = el("p", "fm-note");
  const parts: [string, boolean][] = [[`${at.toLocaleDateString(getLang(), { day: "numeric", month: "short" })} ${at.toTimeString().slice(0, 5)}`, true]];
  if (run.ended) parts.push([seconds(run.ended - run.started), false]);
  if (run.commit) parts.push([`commit ${run.commit}`, true]);
  if (run.code) parts.push([`kode keluar ${run.code}`, false]);
  parts.forEach(([text, plain], i) => {
    if (i) line.append(el("span", "", " · "));
    line.append(el("span", plain ? "no-i18n" : "", text));
  });
  return line;
}
