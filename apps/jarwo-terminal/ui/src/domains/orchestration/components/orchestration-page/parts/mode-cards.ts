// The three modes side by side: what the owner still does, what runs by itself.
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { MODES } from "../../../model/modes";
import type { OrchCtx } from "../context";

export function modeCards(ctx: OrchCtx): HTMLElement {
  const row = el("div", "orch-modes");
  row.setAttribute("role", "radiogroup");
  row.setAttribute("aria-label", "Mode orkestrasi");
  for (const m of MODES) {
    const on = ctx.s.settings?.mode === m.key;
    const card = el("button", `orch-mode${on ? " on" : ""}`);
    card.type = "button";
    card.dataset.mode = m.key;
    card.setAttribute("role", "radio");
    card.setAttribute("aria-checked", String(on));
    const title = el("div", "orch-mode-h");
    title.append(el("span", "orch-radio"), el("b", "", m.name));
    if (m.key === "semi") title.append(pill("disarankan", "off"));
    const what = el("dl");
    what.append(el("dt", "", "Kamu"), el("dd", "", m.you), el("dt", "", "Otomatis"), el("dd", "", m.auto));
    card.append(title, what);
    card.addEventListener("click", () => { if (!on) ctx.hook.setMode(m.key); });
    row.append(card);
  }
  return row;
}
