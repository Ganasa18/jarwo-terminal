// Archiving: one design (with a warning when a blueprint uses it), or the
// unused ones together, each with its own tick.
import { designMark } from "@domains/pipeline/components/review";
import { el } from "@shared/helpers/dom";
import type { DesignInfo } from "../../../api";
import { meta, type ListCtx } from "../context";
import { archiveNote, btn, modal } from "./dialog";

export function askDelete(ctx: ListCtx, d: DesignInfo): void {
  const lead = d.used_by.length
    ? `Desain ini dipakai Review UI ${d.used_by.join(", ")}. Blueprint itu perlu desain lain sebelum review UI bisa dilanjutkan.`
    : "Desain ini tidak dipakai blueprint mana pun.";
  const item = el("div", "dmg-check");
  const text = el("span", "dmg-text");
  text.append(el("b", "", d.name), el("small", "", meta(d)));
  item.append(designMark(d.accent), text);
  modal(`Hapus desain "${d.name}"?`, lead, [item, archiveNote()], (closeDialog) => [
    btn("Batal", "btn", closeDialog),
    btn("Hapus desain", "btn dmg-danger-solid", async () => {
      closeDialog();
      if (await ctx.list.archive([d.name])) ctx.h.toast(`"${d.name}" dipindah ke arsip`);
    }),
  ]);
}

export function cleanup(ctx: ListCtx, unused: DesignInfo[]): void {
  const picked = new Set(unused.map((d) => d.name));
  const rows = el("div", "dmg-checks");
  let go: HTMLButtonElement;
  let closeDialog = () => {};
  const sync = () => {
    go.textContent = `Hapus ${picked.size} desain`;
    go.disabled = !picked.size;
  };
  for (const d of unused) {
    const r = el("label", "dmg-check");
    const box = el("input");
    box.type = "checkbox";
    box.checked = true;
    box.addEventListener("change", () => { if (box.checked) picked.add(d.name); else picked.delete(d.name); sync(); });
    const text = el("span", "dmg-text");
    text.append(el("b", "", d.name), el("small", "", meta(d)));
    r.title = d.name;
    r.append(box, designMark(d.accent), text, btn("Lihat", "btn sm ghost", () => { closeDialog(); ctx.h.open(d.name); }));
    rows.append(r);
  }
  closeDialog = modal(`Bersihkan ${unused.length} desain yang tidak dipakai?`, `Desain ini tidak terhubung ke blueprint mana pun di ${ctx.workspaceName || "workspace ini"}. Hapus centang yang masih mau kamu simpan.`, [rows, archiveNote()], (closeIt) => {
    go = btn("", "btn dmg-danger-solid", async () => {
      const names = [...picked];
      closeIt();
      const done = await ctx.list.archive(names);
      if (done) ctx.h.toast(`${done} desain dipindah ke arsip`);
    });
    sync();
    return [btn("Batal", "btn", closeIt), go];
  });
}
