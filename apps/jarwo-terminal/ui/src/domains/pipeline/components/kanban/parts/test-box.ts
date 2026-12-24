// The drawer's "Tes dijalankan Jarwo": the project's tests as Jarwo itself ran
// them on this card, with the end of their output.
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { TEST_STATE, testFacts } from "@shared/ui/molecules/test-run/test-run";
import type { FlowCard } from "@shared/api/types";
import type { KanbanCtx } from "../context";

export function testBox(ctx: KanbanCtx, card: FlowCard): HTMLElement[] {
  const run = ctx.flow.test_runs?.[card.id];
  if (!run) return [];
  const box = el("div", "fm-box");
  const head = el("div", "fm-h");
  head.append(el("b", "", "Tes dijalankan Jarwo"), pill(...TEST_STATE[run.state]));
  box.append(head, el("code", "fm-cmd", run.command), testFacts(run));
  if (run.output) box.append(el("pre", "fm-out", run.output));
  if (card.status === "dikerjakan" && (run.state === "failed" || run.state === "timeout")) box.append(el("p", "fm-note", "Dikembalikan ke agen bersama keluaran ini."));
  if (run.state === "changed") box.append(el("p", "fm-note", "Pekerjaan berubah saat tes berjalan, jadi hasilnya tidak dihitung."));
  return [box];
}
