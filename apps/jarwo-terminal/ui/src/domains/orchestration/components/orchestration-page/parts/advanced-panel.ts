// Lanjutan: what the mode set, folded to one line each; unfolded, each part
// can be changed (the mode's card stays picked).
import { el } from "@shared/helpers/dom";
import { segment } from "@shared/ui/atoms/segment/segment";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { Orchestration } from "@shared/api/types";
import { advancedRows, type AdvancedKey } from "../../../model/modes";
import { choice, optionRow, type OrchCtx } from "../context";
import { testGate } from "./test-gate";

function controls(ctx: OrchCtx, key: AdvancedKey): HTMLElement[] {
  const s = ctx.s.settings!;
  const set = (patch: Partial<Orchestration>) => ctx.hook.change(patch);
  const radios = (label: string, items: HTMLElement[], three = false) => {
    const row = el("div", `orch-choices${three ? " three" : ""}`);
    row.setAttribute("role", "radiogroup");
    row.setAttribute("aria-label", label);
    row.append(...items);
    return row;
  };
  switch (key) {
    case "start":
      return [optionRow("Mulai setelah Issue Generator selesai", "Tanpa menunggu kamu menekan Mulai di Kanban.", toggle(s.auto_start, "Mulai setelah Issue Generator selesai", (on) => set({ auto_start: on })))];
    case "after": {
      // AI review needs a reviewer: one that did not do the work, when there is one.
      const reviewer = s.reviewer || ctx.s.agents.find(([id]) => id !== s.executor)?.[0] || ctx.s.agents[0]?.[0] || "";
      return [radios("Setelah agen melapor", [
        choice("Masuk Review dulu", "Kamu yang menyetujui.", s.after_done === "review", () => set({ after_done: "review" })),
        choice("AI review", "Gagal kembali ke agen.", s.after_done === "ai", () => set({ after_done: "ai", reviewer })),
        choice("Langsung Selesai", "Tidak ada yang memeriksa.", s.after_done === "selesai", () => set({ after_done: "selesai" })),
      ], true)];
    }
    case "blocked":
      return [radios("Kalau terblokir", [
        choice("Coba ulang sekali", "Sesi baru, catatan blokir ikut dikirim.", s.on_blocked === "retry", () => set({ on_blocked: "retry" })),
        choice("Berhenti, beri tahu aku", "Kartu yang tidak bergantung tetap jalan.", s.on_blocked === "stop", () => set({ on_blocked: "stop" })),
      ])];
    case "workspace":
      return [
        optionRow("Satu branch per issue", "Agen bekerja di issue/ISS-007, tidak di branch kamu.", toggle(s.branch_per_issue, "Satu branch per issue", (on) => set({ branch_per_issue: on }))),
        optionRow("Wajib tes lulus sebelum lapor selesai", "Agen menjalankan tes proyek dan menulis hasilnya.", toggle(s.tests_required, "Wajib tes lulus sebelum lapor selesai", (on) => set({ tests_required: on }))),
        ...testGate(ctx),
      ];
    case "safety":
      return [
        optionRow("Jeda di kuota", "Pemakaian 5 jam agen, dari status bar.", segment([[0, "Mati"], [70, "70%"], [85, "85%"], [95, "95%"]] as const, s.quota_pause, "Jeda di kuota", (v) => set({ quota_pause: v }))),
        optionRow("Berhenti setelah kartu terblokir berturut", "Tanda ada yang salah di blueprint atau repo.", segment([[0, "Mati"], [2, "2"], [3, "3"], [5, "5"]] as const, s.stop_after_blocked, "Berhenti setelah kartu terblokir berturut", (v) => set({ stop_after_blocked: v }))),
        optionRow("Kabari HP hanya bila butuh aku", "Terblokir, menunggu Review, berhenti, atau semua selesai.", toggle(s.notify, "Kabari HP hanya bila butuh aku", (on) => set({ notify: on }))),
      ];
  }
}

export function advancedPanel(ctx: OrchCtx): HTMLElement {
  const s = ctx.s.settings!;
  const rows = advancedRows(s, ctx.s.gate?.on).map(([key, title, summary]) => {
    const open = ctx.s.open.includes(key);
    const box = el("div", `orch-adv${open ? " open" : ""}`);
    const head = el("button", "orch-adv-h");
    head.type = "button";
    head.setAttribute("aria-expanded", String(open));
    head.dataset.row = key;
    head.append(el("span", "orch-chev", open ? "▾" : "▸"), el("span", "", title), el("small", "", summary));
    head.addEventListener("click", () => ctx.hook.toggleRow(key));
    box.append(head);
    if (open) {
      const body = el("div", "orch-adv-b");
      body.append(...controls(ctx, key));
      box.append(body);
    }
    return box;
  });
  const t = tile("Lanjutan", rows);
  t.querySelector(".h")?.append(el("small", "orch-h-note", "bawaan mode ini"));
  return t;
}
