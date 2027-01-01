// How cards are worked on: those that change the same part of the product are
// one package (domains/pipeline/package.rs): one agent and one branch, the
// whole test suite, the review and QA once at its end.
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { segment } from "@shared/ui/atoms/segment/segment";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { tile } from "@shared/ui/molecules/tile/tile";
import { optionRow, type OrchCtx } from "../context";

/** At most four issues in a card, or six. */
const SIZES = [[4, "Sedang"], [6, "Besar"]] as const;

/** The test command is in Lanjutan › Workspace kerja: opened and brought into view. */
function toTestCommand(ctx: OrchCtx): void {
  if (!ctx.s.open.includes("workspace")) ctx.hook.toggleRow("workspace");
  document.querySelector('.orch-adv-h[data-row="workspace"]')?.scrollIntoView({ block: "start", behavior: "smooth" });
}

export function packagePanel(ctx: OrchCtx): HTMLElement {
  const s = ctx.s.settings!;
  const { gate } = ctx.s;
  const rows: HTMLElement[] = [el("p", "orch-note", "Issue di bagian yang sama menjadi satu kartu, dikerjakan berurutan oleh satu agen di satu branch. Review dan QA sekali per kartu.")];
  if (!s.branch_per_issue) rows.push(el("p", "orch-note orch-warn", "Satu branch per issue sedang mati, jadi issue belum digabung."));
  const size = segment(SIZES, s.package_max > 4 ? 6 : 4, "Ukuran kartu", (n) => ctx.hook.change({ package_max: n }));
  rows.push(optionRow("Ukuran kartu", "Issue kecil di bagian yang sama digabung menjadi satu kartu: sampai 4 issue, atau 6 bila Besar.", size));
  if (gate?.on) rows.push(optionRow("Tes lengkap di akhir kartu", "Dijalankan Jarwo sendiri. Tiap issue hanya menjalankan tes cepat untuk bagiannya.", el("code", "orch-cmd no-i18n", gate.command)));
  else {
    const row = optionRow("Tes lengkap di akhir kartu", "Tiap issue hanya menjalankan tes cepat untuk bagiannya.", button("Isi perintah tes", () => toTestCommand(ctx)));
    row.firstElementChild!.append(el("small", "orch-warn", "Perintah tes belum diisi, jadi agen yang menjalankannya."));
    rows.push(row);
  }
  rows.push(optionRow("Pemeriksaan akhir", "Semua kartu selesai: tes lengkap sekali lagi pada gabungannya, dan QA bila menyala, sebelum masuk ke main.", toggle(s.final_check, "Pemeriksaan akhir", (on) => ctx.hook.change({ final_check: on }))));
  const t = tile("Cara mengerjakan kartu", rows);
  t.classList.add("orch-packs");
  return t;
}
