// A card the owner adds by hand to the queue (Antre).
import { el } from "@shared/helpers/dom";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { CardPriority } from "@shared/api/types";
import type { KanbanCtx } from "../context";
import { dropdown } from "./toolbar";

export interface Draft { title: string; body: string; criteria: string; dependencies: string; level: string; estimate: string }
export const emptyDraft = (): Draft => ({ title: "", body: "", criteria: "", dependencies: "", level: "P2", estimate: "" });

export function newCard(ctx: KanbanCtx, draft: Draft, done: () => void): HTMLElement {
  const title = el("input", "vin");
  const body = el("textarea", "vin sp-desc");
  const criteria = el("textarea", "vin sp-desc");
  const dependencies = el("input", "vin");
  const estimate = el("input", "vin");
  estimate.placeholder = "Contoh: 4 jam";
  const level = dropdown((["P0", "P1", "P2", "P3"] as const).map((p) => [p, p]), draft.level);
  for (const [input, key] of [[title, "title"], [body, "body"], [criteria, "criteria"], [dependencies, "dependencies"], [level, "level"], [estimate, "estimate"]] as const) {
    input.value = draft[key];
    input.addEventListener("input", () => { draft[key] = input.value; });
  }
  const save = ctx.button("Tambah ke Antre", () => void ctx.run(() => ctx.store.backend.flowCardAdd(ctx.root, ctx.name, {
    judul: draft.title.trim(),
    deskripsi: draft.body.trim(),
    kriteria: draft.criteria.split("\n").map((s) => s.trim()).filter(Boolean),
    prioritas: draft.level as CardPriority,
    tergantung: draft.dependencies.split(/[,\s]+/).filter(Boolean).map((id) => id.toUpperCase()),
    perkiraan: draft.estimate.trim(),
  })).then((ok) => { if (ok) done(); }), true);
  return tile("Tugas baru", [ctx.field("Judul", title), ctx.field("Deskripsi", body), ctx.field("Kriteria penerimaan (satu per baris)", criteria), ctx.field("Prioritas", level), ctx.field("Kode dependensi", dependencies), ctx.field("Estimasi (opsional)", estimate), save]);
}
