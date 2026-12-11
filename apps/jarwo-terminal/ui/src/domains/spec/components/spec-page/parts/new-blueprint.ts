// A new blueprint. A new project: its name, target platform, description and
// writer agent, then the interview. A project that already exists: its name,
// the agent that reads the repo, and the optional stages before the issues
// (flow, design); the rest of the workflow is the same.
import { sessionField, sessionPicker } from "@domains/session/components/session-picker";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { field } from "@shared/ui/molecules/field/field";
import type { SpecCtx } from "../context";
import { platformSelect } from "./platform-picker";

/** One of the two kinds of blueprint, as a card to pick. */
function kind(on: boolean, title: string, sub: string, pick: () => void): HTMLButtonElement {
  const b = el("button", `sp-kind${on ? " on" : ""}`);
  b.type = "button";
  b.setAttribute("aria-pressed", String(on));
  b.append(el("b", "", title), el("small", "", sub));
  b.addEventListener("click", pick);
  return b;
}

/** An optional stage, on or off (the settings' switch). */
function stage(on: boolean, title: string, sub: string, change: (on: boolean) => void): HTMLElement {
  const box = el("input", "tg-box");
  box.type = "checkbox";
  box.checked = on;
  box.addEventListener("change", () => change(box.checked));
  const words = el("span", "");
  words.append(el("b", "", title), el("small", "", sub));
  const row = el("label", `ag-use${on ? " on" : ""}`);
  row.append(box, words);
  return row;
}

/** The stages a blueprint goes through, those turned off struck out. */
export function stageSteps(flows: boolean, design: boolean): HTMLElement {
  const row = el("div", "sp-stage-steps");
  for (const [text, on] of [["Alur + diagram", flows], ["Desain", design], ["Daftar issue", true], ["Kanban", true]] as const) {
    row.append(el("span", on ? "on" : "off", text));
  }
  return row;
}

export function newBlueprint(ctx: SpecCtx): HTMLElement {
  const { store, s, hook } = ctx;
  const box = el("div", "sp-new");
  const redraw = () => box.replaceWith(newBlueprint(ctx));
  const title = el("input", "vin sp-name");
  title.value = s.draft.title;
  title.addEventListener("input", () => { s.draft.title = title.value; });
  title.placeholder = s.draft.existing ? "Nama, mis. nama repo" : "Nama, mis. OfficeHub";
  const agent = sessionPicker(store, s.workspace);
  const kinds = el("div", "sp-kinds");
  kinds.append(
    kind(!s.draft.existing, "Proyek baru", "Interview dulu, lalu PRD, alur, desain dan issue.", () => { s.draft.existing = false; redraw(); }),
    kind(s.draft.existing, "Proyek yang sudah ada", "Tanpa interview. Bug dan fitur langsung jadi daftar issue.", () => { s.draft.existing = true; redraw(); }),
  );
  box.append(el("h2", "", "Blueprint baru"), kinds);
  const acts = el("div", "sp-acts");
  if (s.list.length) acts.append(button("Batal", () => hook.setMode("progress")));
  const lock = () => { if (s.starting) box.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = true; }); };

  if (s.draft.existing) {
    const { flows, design } = s.draft;
    const stages = el("div", "sp-stages");
    stages.append(
      el("span", "sp-field-label", "Tahap sebelum issue · opsional, bisa diubah nanti"),
      stage(flows, "Alur + diagram", "Agen menggambar alur yang sudah ada sebelum issue ditulis. Kamu setujui dulu.", (on) => { s.draft.flows = on; redraw(); }),
      stage(design, "Desain", "Layar baru atau yang berubah dirancang di kanvas dulu. Kamu setujui dulu.", (on) => { s.draft.design = on; redraw(); }),
    );
    const start = button(flows ? "Mulai dari alur" : design ? "Mulai dari desain" : "Buka daftar issue", () => {
      if (s.starting) return;
      void hook.beginExisting(title.value, agent.value, flows, design);
      lock();
    }, { primary: true });
    start.disabled = agent.disabled || s.starting;
    box.append(
      field("Nama", title), field("Agen yang membaca repo", sessionField(store, agent)),
      el("p", "sp-dim", "Agen membaca kode sekali dan menulis PROJECT.md: stack, struktur folder, cara build dan tes. Pekerja dan QA memakainya sebagai konteks."),
      stages, stageSteps(flows, design),
    );
    acts.append(start);
    box.append(acts);
    window.setTimeout(() => title.focus());
    return box;
  }

  const desc = el("textarea", "vin sp-desc");
  desc.value = s.draft.description;
  desc.addEventListener("input", () => { s.draft.description = desc.value; });
  desc.rows = 7;
  desc.placeholder = "Ceritakan aplikasinya: siapa penggunanya, apa yang mereka lakukan, aturan penting. Semakin jelas, semakin sedikit pertanyaan.";
  const platform = platformSelect(s.draft.platform);
  const start = button("Mulai interview", () => {
    if (s.starting) return;
    // While the blueprint is made, nothing here can be pressed again.
    void hook.begin(title.value, desc.value, agent.value, platform.value);
    lock();
  }, { primary: true });
  start.disabled = agent.disabled || s.starting || !platform.value;
  platform.addEventListener("change", () => {
    s.draft.platform = platform.value;
    start.disabled = agent.disabled || s.starting || !platform.value;
  });
  box.append(
    el("p", "sp-dim", "Agen menganalisis deskripsimu, menanyakan hal yang belum jelas satu per satu di sini, lalu menulis dokumennya ke docs/spec."),
    field("Nama", title), field("Target platform", platform), field("Deskripsi", desc), field("Agen yang menulis", sessionField(store, agent)),
    el("p", "sp-dim sp-small", "Agen memakai alat jarwo-terminal (rencana_spec, tanya_pengguna); pasang lewat menu MCP bila belum."),
  );
  acts.append(start);
  box.append(acts);
  window.setTimeout(() => title.focus());
  return box;
}
