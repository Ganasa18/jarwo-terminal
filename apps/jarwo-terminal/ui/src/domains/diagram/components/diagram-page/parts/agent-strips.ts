// Under the toolbar, when an agent had a hand in the open diagram: what it
// last changed (Batalkan takes it back), and the flow a sequence was made
// from (that flow was left as it was).
import { el } from "@shared/helpers/dom";
import type { DiagramChat } from "../../../hooks/use-diagram-chat";
import type { AgentChange } from "../../../model/agent-change";
import { changeLine } from "../../agent-panel/agent-panel";
import type { PageCtx } from "../context";

export interface StripActions {
  undo(change: AgentChange): void;
  open(name: string): void;
}

function button(text: string, cls: string, click: () => void, title = ""): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  if (title) b.title = title;
  b.addEventListener("click", click);
  return b;
}

function named(text: string): HTMLElement {
  const b = el("b", "", text);
  b.dataset.noI18n = "";
  return b;
}

export function drawStrips(ctx: PageCtx, box: HTMLElement, chat: DiagramChat, act: StripActions): void {
  const { s } = ctx;
  const out: HTMLElement[] = [];
  const change = s.name ? chat.latest(s.workspace, s.name) : null;
  if (change) {
    const row = el("div", "gstrip agent");
    row.append(
      el("i", "gstrip-dot"),
      el("span", "", change.before ? "Diubah agen" : "Dibuat agen"),
      changeLine(change.line, "gstrip-line"),
      el("span", "gstrip-gap"),
      button("Batalkan", "btn", () => act.undo(change), change.before ? "Kembalikan diagram seperti sebelum diubah agen" : "Hapus diagram yang dibuat agen"),
      button("×", "gstrip-x", () => chat.dismiss(change.id), "Tutup"),
    );
    out.push(row);
  }
  if (s.name && s.from) {
    const row = el("div", "gstrip origin");
    row.append(el("span", "", "Dibuat dari alur"), named(s.from), el("span", "gstrip-muted", "— alur aslinya tidak diubah"), el("span", "gstrip-gap"), button("Buka alur asal", "btn", () => act.open(s.from)));
    out.push(row);
  }
  box.replaceChildren(...out);
  box.hidden = !out.length;
}
