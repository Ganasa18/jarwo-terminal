// The page's side column: the workspace, the three kinds of settings, and the
// blueprints that follow them with how their Kanban is doing.
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { workspacePicker } from "@domains/workspace/components/workspace-picker";
import type { OrchSection } from "../../../hooks/use-orchestration";
import type { OrchCtx } from "../context";

const SECTIONS: [OrchSection, string][] = [["eksekusi", "Eksekusi issue"], ["model", "Model per tugas"], ["qa", "QA · computer use"], ["memori", "Memori agen"], ["pengetahuan", "Pengetahuan produk"], ["reviewer", "Reviewer blueprint"], ["generator", "Issue generator"]];

export function drawSide(ctx: OrchCtx, side: HTMLElement, openPipeline: (name: string) => void): void {
  const { s, hook } = ctx;
  const head = el("div", "vh");
  head.append(el("span", "", "Orkestrasi agen"));
  const picker = workspacePicker(ctx.store, (path) => hook.setWorkspace(path));
  picker.classList.add("orch-ws");
  const rows: HTMLElement[] = [head, picker, sideSection("Pengaturan")];
  for (const [key, label] of SECTIONS) rows.push(sideRow(label, "", s.section === key, () => hook.setSection(key)));
  rows.push(sideSection("Dipakai oleh pipeline"));
  if (!s.blueprints.length) rows.push(el("p", "none", "Belum ada blueprint di workspace ini."));
  for (const b of s.blueprints) {
    const row = sideRow(b.name, pill(b.text, b.tone), false, () => openPipeline(b.name));
    row.querySelector(".l")?.setAttribute("data-no-i18n", "");
    rows.push(row);
  }
  side.replaceChildren(...rows);
}
