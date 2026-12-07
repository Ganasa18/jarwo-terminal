// The side column: the workspace, its blueprints (with remove), the open
// blueprint's documents and its writer agent.
import { sessionLabel } from "@domains/session/components/session-picker";
import { workspacePicker } from "@domains/workspace/components/workspace-picker";
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n/index";
import { button } from "@shared/ui/atoms/button/button";
import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { STAGE_LABEL } from "../../../model/steps";
import type { SpecCtx } from "../context";

export function drawSide(ctx: SpecCtx, side: HTMLElement): void {
  const { store, s, hook } = ctx;
  const ws = workspacePicker(store, (path) => hook.workspaceChanged(path));
  side.replaceChildren(sideHead("Spec", { label: "+", title: "Blueprint baru", run: () => hook.setMode("new") }), ws, sideSection("Blueprint"));
  for (const b of s.list) {
    const row = el("div", "sp-blueprint-row");
    const select = sideRow(b.name, STAGE_LABEL[b.stage] ?? b.stage, b.name === s.name && s.mode !== "new", () => hook.select(b.name));
    select.querySelector(".l")?.setAttribute("data-no-i18n", "");
    const remove = button("×", () => {
      if (s.removing || s.starting || !window.confirm(t(`Hapus blueprint "${b.name}" dari daftar? Dokumen tetap disimpan di docs/spec/.archive. Interview yang menunggu akan dibatalkan.`))) return;
      void hook.remove(b.name);
    });
    remove.classList.add("sp-blueprint-remove");
    remove.title = `Hapus blueprint ${b.name}`;
    remove.setAttribute("aria-label", remove.title);
    remove.disabled = s.removing || s.starting;
    row.append(select, remove);
    side.append(row);
  }
  if (!s.list.length) side.append(el("p", "none", "Belum ada blueprint. Tekan + untuk membuat."));
  if (!s.spec || s.mode === "new") return;
  if (s.spec.files.length) {
    side.append(sideSection("Dokumen"));
    for (const f of s.spec.files) side.append(sideRow(f.file, "", s.mode === "docs" && s.doc === f.file, () => void hook.showDoc(f.file)));
  }
  const writer = store.session(s.spec.state.session);
  if (writer) {
    side.append(sideSection("Agen"));
    const row = sideRow("", writer.alive ? writer.state === "busy" ? "bekerja" : "siap" : "selesai");
    row.querySelector(".l")?.replaceWith(sessionLabel(store, writer));
    side.append(row);
  }
}
