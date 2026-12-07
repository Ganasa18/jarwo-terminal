// The page's other two sections: the blueprint gates' AI reviewers and the
// issue generator (they were the pipeline's "Pengaturan Agen" step).
import { el } from "@shared/helpers/dom";
import { field } from "@shared/ui/molecules/field/field";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { ReviewStage } from "@shared/api/types";
import { agentPicker, type OrchCtx } from "../context";

const STAGES: [ReviewStage, string][] = [["prd", "Review PRD"], ["alur", "Review alur"], ["ui", "Review UI"]];

export function reviewersSection(ctx: OrchCtx): HTMLElement {
  const s = ctx.s.settings!;
  const grid = el("div", "orch-grid3");
  for (const [stage, label] of STAGES) {
    const pair = s.reviewers[stage] ?? [ctx.s.agents[0]?.[0] ?? "", ctx.s.agents[1]?.[0] ?? ctx.s.agents[0]?.[0] ?? ""];
    grid.append(tile(label, [
      el("p", "orch-note", "Dua sesi independen · keputusan pemilik selalu berlaku"),
      ...[0, 1].map((i) => field(`Reviewer ${i + 1}`, agentPicker(ctx, pair[i] ?? "", `Reviewer ${i + 1}`, (agent) => ctx.hook.setReviewer(stage, i, agent)))),
    ]));
  }
  return grid;
}

export function generatorSection(ctx: OrchCtx): HTMLElement {
  const s = ctx.s.settings!;
  return tile("Issue generator", [
    el("p", "orch-note", "Pecah blueprint yang disetujui menjadi tugas teknis. Juga dipakai sebagai eksekutor bila agen eksekutor kosong."),
    field("Agen generator", agentPicker(ctx, s.generator, "Agen generator", (agent) => ctx.hook.change({ generator: agent }), "Belum dipilih")),
  ]);
}
