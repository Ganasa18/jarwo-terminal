// Over the editor: where the file is and where the cursor is, and a banner
// when the agent wrote the file while the owner was editing it.
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import { button } from "@shared/ui/atoms/button/button";
import { toast } from "@shared/ui/organisms/toast/toast";
import type { IdeCtx } from "../context";

export function paintChrome(ctx: IdeCtx): void {
  const { crumb, banner } = ctx.els;
  const ed = ctx.ed();
  const active = ctx.tabs.active;
  const doc = active ? ed?.docs.open.get(active.path) : null;
  if (!doc || !active || !ed) {
    crumb.replaceChildren();
    banner.hidden = true;
    return;
  }
  const pos = ed.editor.getPosition();
  const parts = active.path.split("/");
  const where = active.kind === "diff" ? "dibanding commit terakhir · " : pos ? `Ln ${pos.lineNumber}, Kol ${pos.column} · ` : "";
  crumb.replaceChildren(
    el("span", "ide-path", parts.slice(0, -1).join(" › ")),
    el("b", "", `${parts.length > 1 ? " › " : ""}${parts[parts.length - 1]}`),
    el("span", "r", `${where}${doc.model.getLanguageId()} · ${doc.eol.toUpperCase()}${doc.readonly ? " · hanya-baca" : ""}${ed.docs.dirty(doc) ? " · ● belum disimpan (Ctrl+S)" : ""}`),
  );
  // Who wrote the file (git blame) and its history, like GitLens's lens.
  const who = ctx.blame?.summary() ?? "";
  if (who) crumb.append(el("span", "ide-lens no-i18n", who));
  if (ctx.history) {
    const hist = el("button", `ide-lens-btn${ctx.history.open ? " on" : ""}`);
    hist.type = "button";
    hist.title = "Commit yang mengubah file ini";
    hist.append(icon("M3 12a9 9 0 1 0 3-6.7|M3 4v4h4|M12 7v5l3 2"), el("span", "", "Riwayat file"));
    hist.addEventListener("click", () => ctx.history?.toggle());
    crumb.append(hist);
  }
  banner.hidden = !doc.conflict;
  if (!doc.conflict) return;
  banner.replaceChildren(
    el("b", "ide-warn", "!"),
    el("span", "", `${doc.path.split("/").pop()} diubah di disk (oleh agen?) saat kamu juga mengedit.`),
    button("Bandingkan", () => void ctx.compareDisk(doc)),
    button("Pakai versi di disk", () => void ed.docs.reload(doc).then(() => toast("Versi di disk dipakai — Ctrl+Z mengembalikan teksmu."))),
    button("Simpan versiku", () => void ctx.save(true)),
  );
}
