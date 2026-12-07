// A new blueprint: its name, target platform, description and writer agent.
import { sessionField, sessionPicker } from "@domains/session/components/session-picker";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { field } from "@shared/ui/molecules/field/field";
import type { SpecCtx } from "../context";
import { platformSelect } from "./platform-picker";

export function newBlueprint(ctx: SpecCtx): HTMLElement {
  const { store, s, hook } = ctx;
  const box = el("div", "sp-new");
  const title = el("input", "vin sp-name");
  title.value = s.draft.title;
  title.addEventListener("input", () => { s.draft.title = title.value; });
  title.placeholder = "Nama, mis. OfficeHub";
  const desc = el("textarea", "vin sp-desc");
  desc.value = s.draft.description;
  desc.addEventListener("input", () => { s.draft.description = desc.value; });
  desc.rows = 7;
  desc.placeholder = "Ceritakan aplikasinya: siapa penggunanya, apa yang mereka lakukan, aturan penting. Semakin jelas, semakin sedikit pertanyaan.";
  const agent = sessionPicker(store, s.workspace);
  const platform = platformSelect(s.draft.platform);
  const start = button("Mulai interview", () => {
    if (s.starting) return;
    // While the blueprint is made, nothing here can be pressed again.
    void hook.begin(title.value, desc.value, agent.value, platform.value);
    if (s.starting) box.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = true; });
  }, { primary: true });
  start.disabled = agent.disabled || s.starting || !platform.value;
  platform.addEventListener("change", () => {
    s.draft.platform = platform.value;
    start.disabled = agent.disabled || s.starting || !platform.value;
  });
  box.append(
    el("h2", "", "Blueprint baru"),
    el("p", "sp-dim", "Agen menganalisis deskripsimu, menanyakan hal yang belum jelas satu per satu di sini, lalu menulis dokumennya ke docs/spec."),
    field("Nama", title), field("Target platform", platform), field("Deskripsi", desc), field("Agen yang menulis", sessionField(store, agent)),
    el("p", "sp-dim sp-small", "Agen memakai alat jarwo-terminal (rencana_spec, tanya_pengguna); pasang lewat menu MCP bila belum."),
  );
  const acts = el("div", "sp-acts");
  if (s.list.length) acts.append(button("Batal", () => hook.setMode("progress")));
  acts.append(start);
  box.append(acts);
  window.setTimeout(() => title.focus());
  return box;
}
