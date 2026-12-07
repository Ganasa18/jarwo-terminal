// Ctrl Shift H: continue the focused session in another CLI. Pick the
// agent (and its runtime when there are several), what to carry, and what
// happens to the source; the preview is the file the new agent reads first,
// built by Buddy from the session's transcript (src/domains/session/handoff.rs) and
// editable before it is written.
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import { kbd } from "@shared/ui/atoms/kbd/kbd";
import { DEFAULT_CHOICE, kib, roughTokens } from "../../model/handoff-doc";
import type { AgentProfile, HandoffChoice, HandoffPreview } from "@shared/api/types";
import type { Modal } from "@shared/ui/organisms/modal/modal";
import type { Store } from "@app/state/store";

type SourceAction = "keep" | "pause" | "close";

const CARRY: [keyof HandoffChoice, string, string][] = [
  ["summary", "Tujuan (permintaan pertama)", "diambil dari transkrip; tambahkan keputusan di kanan"],
  ["turns", "Giliran terakhir", "teks saja, output tool dipangkas"],
  ["files", "File disentuh + git diff --stat", ""],
  ["todo", "TODO yang masih terbuka", ""],
  ["transcript", "Transkrip lengkap sesi asal", "semua giliran + hasil tool, dibuka agen bila perlu"],
];

export function openHandoff(modal: Modal, store: Store, size: () => { cols: number; rows: number }, preset?: AgentProfile): void {
  const source = store.focused();
  if (!source) return;
  const fromAgent = store.agent(source.agent);
  // One choice per CLI name; several installs of one CLI become runtimes.
  const targets = new Map<string, AgentProfile[]>();
  for (const a of store.state.agents) {
    if (!a.found || !a.enabled || a.kind !== "known") continue;
    targets.set(a.name, [...(targets.get(a.name) ?? []), a]);
  }
  let target = preset ?? [...targets.values()].flat().find((a) => a.name !== fromAgent?.name);
  if (!target) return;
  const choice: HandoffChoice = { ...DEFAULT_CHOICE };
  let action: SourceAction = "keep";
  let edited: string | null = null;
  let loaded: HandoffPreview | null = null;
  let loading = 0;
  let failed = "";

  const box = el("div", "dlg ho");
  const head = el("div", "dh");
  const titles = el("div", "");
  titles.append(el("b", "", "Lanjutkan di agen lain"), el("small", "", "Agen baru mulai dari ringkasan + transkrip lengkap sesi ini — bukan memori yang sama"));
  head.append(icon(ICONS.handoff, "icon big"), titles, kbd("Ctrl ⇧ H"));
  const left = el("div", "l");
  const right = el("div", "r");
  const cols = el("div", "cols");
  cols.append(left, right);
  const foot = el("div", "df");
  box.append(head, cols, foot);

  const preview = el("textarea", "md");
  preview.spellcheck = false;
  preview.setAttribute("aria-label", "Isi file handoff");
  preview.addEventListener("input", () => (edited = preview.value));
  const tokens = el("span", "tk");
  preview.addEventListener("input", () => (tokens.textContent = roughTokens(preview.value)));

  const draw = () => {
    const t = target!;
    const src = el("div", "src");
    const srcText = el("div", "");
    srcText.append(el("span", "", source.title), el("small", "", `${fromAgent?.name ?? source.agent} · ${source.turns} giliran · ${source.branch}`));
    src.append(badge(fromAgent), srcText);

    const pick = el("div", "pick");
    for (const [name, installs] of targets) {
      const b = el("button", `pk${name === t.name ? " on" : ""}`);
      b.type = "button";
      b.disabled = name === fromAgent?.name;
      b.append(badge(installs[0]), el("span", "", name));
      b.addEventListener("click", () => {
        target = installs[0];
        draw();
      });
      pick.append(b);
    }

    const runtimes = targets.get(t.name) ?? [t];
    const runtime = el("select", "sel");
    runtime.setAttribute("aria-label", `Runtime ${t.name}`);
    for (const a of runtimes) {
      const o = el("option", "", a.nvm ? `${a.runtime} · nvm · ${a.version}` : `${a.runtime} · ${a.version}`);
      o.value = a.id;
      o.selected = a.id === t.id;
      runtime.append(o);
    }
    runtime.addEventListener("change", () => {
      target = runtimes.find((a) => a.id === runtime.value) ?? t;
      draw();
    });

    const checks = el("div", "");
    for (const [key, label, note] of CARRY) {
      const row = el("label", "ck");
      const box = el("input");
      box.type = "checkbox";
      box.checked = choice[key];
      box.addEventListener("change", () => {
        choice[key] = box.checked;
        edited = null;
        load();
      });
      const text = el("span", "");
      text.append(label);
      if (note) text.append(el("small", "", note));
      row.append(box, text);
      checks.append(row);
    }

    const radio = el("div", "radio");
    for (const [value, label] of [["keep", "Biarkan"], ["pause", "Jeda"], ["close", "Tutup"]] as [SourceAction, string][]) {
      const b = el("button", value === action ? "on" : "", label);
      b.type = "button";
      b.addEventListener("click", () => {
        action = value;
        draw();
      });
      radio.append(b);
    }

    left.replaceChildren(
      field("Dari", src),
      field("Ke", pick),
      field(`Runtime ${t.name}`, runtime, t.nvm ? "Hanya PATH sesi ini — nvm use global tidak diubah" : ""),
      field("Yang dibawa", checks),
      field("Sesi asal", radio),
    );

    const base = loaded?.base ?? ".jarwo/handoff/…";
    if (edited === null) preview.value = loaded?.markdown ?? (failed ? "" : "Membaca transkrip…");
    preview.disabled = !loaded;
    tokens.textContent = roughTokens(preview.value);
    const rt = el("div", "rt");
    rt.append("Pratinjau · ", el("b", "", `${base}.md`), tokens);
    const note = el("div", "srcnote", failed || (loaded ? `Dibaca dari: ${loaded.source} · transkrip lengkap ${kib(loaded.transcript_bytes)}` : ""));
    if (failed) note.classList.add("err");
    right.replaceChildren(rt, preview, note);

    const start = el("button", "btn pri", `Mulai di ${t.name} ↵`);
    start.type = "button";
    start.disabled = !loaded;
    start.addEventListener("click", go);
    const cancel = el("button", "btn ghost", "Batal");
    cancel.type = "button";
    cancel.addEventListener("click", () => modal.close());
    const sent = choice.transcript ? `${base}.md + .transcript.md` : `${base}.md`;
    foot.replaceChildren(el("span", "sp", `Dikirim: ${sent} · kembali ke ${fromAgent?.name ?? "agen asal"} = resume asli`), cancel, start);
  };

  const load = () => {
    const ticket = ++loading;
    loaded = null;
    failed = "";
    draw();
    void store.backend.handoffPreview(source.id, { ...choice }).then(
      (p) => {
        if (ticket !== loading) return;
        loaded = p;
        draw();
      },
      (e) => {
        if (ticket !== loading) return;
        failed = `Transkrip tidak terbaca: ${e}`;
        draw();
      },
    );
  };

  const go = () => {
    const t = target!;
    if (!loaded) return;
    const { cols, rows } = size();
    const markdown = edited ?? loaded.markdown;
    foot.querySelector<HTMLButtonElement>(".btn.pri")!.disabled = true;
    void store.backend
      .handoffStart({ id: source.id, target: t.id, markdown, choice: { ...choice }, base: loaded.base, source_action: action, cols, rows })
      .then(
        (s) => {
          modal.close();
          store.place(s);
        },
        (e) => {
          failed = `Tidak bisa memulai: ${e}`;
          draw();
        },
      );
  };
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.ctrlKey) {
      e.preventDefault();
      go();
    }
  });

  load();
  modal.open(box);
}

function field(label: string, body: HTMLElement, note = ""): HTMLElement {
  const f = el("div", "field");
  f.append(el("div", "lab", label), body);
  if (note) f.append(el("div", "note", note));
  return f;
}
