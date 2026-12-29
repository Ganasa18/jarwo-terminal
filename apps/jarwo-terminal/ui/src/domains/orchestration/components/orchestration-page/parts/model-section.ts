// Model per tugas: light cards run on a cheap model, heavy ones on a strong
// one. The owner builds model configs (levels from the highest to the lowest,
// each with its agents) and picks a config wherever an agent is picked; Jev
// gives each issue a level. The config being edited: model-config.ts.
import { el } from "@shared/helpers/dom";
import type { ModelConfig } from "@shared/api/types";
import { pill } from "@shared/ui/atoms/pill/pill";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { tile } from "@shared/ui/molecules/tile/tile";
import { allLevelNames, levelNames, usedBy } from "../../../model/levels";
import { optionRow, type OrchCtx } from "../context";
import { configEditor } from "./model-config";

/** The reviewer and the QA tester follow the level of the card (levels.rs). */
const AS_WORKER = "@worker";

/** A select of the level names; "" is `none`. */
function levelSelect(names: string[], value: string, none: string, label: string, change: (name: string) => void, more: [string, string][] = []): HTMLSelectElement {
  const select = el("select", "vsel orch-m-lvsel");
  select.setAttribute("aria-label", label);
  const values = value && !names.includes(value) && !more.some(([v]) => v === value) ? [value, ...names] : names;
  select.append(Object.assign(el("option", "", none), { value: "" }), ...more.map(([v, text]) => Object.assign(el("option", "", text), { value: v })));
  for (const n of values) {
    const o = el("option", "", n);
    o.value = n;
    o.dataset.noI18n = "";
    select.append(o);
  }
  select.value = value;
  select.addEventListener("change", () => change(select.value));
  return select;
}

function jevTile(ctx: OrchCtx): HTMLElement {
  const { hook } = ctx;
  const m = ctx.s.settings!.models;
  const jev = ctx.s.jev;
  const names = allLevelNames(m);
  const fallback = () => levelSelect(names, m.fallback, "level tengah", "Level bawaan", (fallback) => hook.changeModels({ fallback }));
  const head = el("div", "orch-m-jev");
  const text = el("div");
  text.append(
    el("b", "", "Jev pilih level model"),
    el("small", "", "Saat issue dibuat, Jev memilihkan satu level dari config yang dipilih (dari judul, deskripsi, kriteria, label dan estimasi issue). Issue yang belum punya level dinilai saat kartunya mulai jalan. Matikan kalau mengganggu: issue tanpa level memakai level bawaan."),
  );
  const status = !m.jev ? pill("mati", "off") : !jev ? pill("…", "off") : !jev.has_key ? pill("Jev belum punya key", "warn") : jev.status === "connected" || jev.status === "untested" ? pill("aktif", "ok") : pill("Jev bermasalah", "warn");
  head.append(toggle(m.jev, "Jev pilih level model", (jev) => hook.changeModels({ jev })), text, status);
  const meta = el("div", "orch-m-meta");
  if (m.jev) {
    const tokens = el("span", "", "Token Jev hari ini ");
    tokens.append(el("b", "no-i18n", jev ? `${jev.used_today.toLocaleString()} / ${jev.cap_tokens.toLocaleString()}` : "—"));
    const unsure = el("span", "", "Jev ragu (di bawah 70%) atau tidak menjawab: ");
    unsure.append(fallback());
    meta.append(tokens, unsure);
  } else {
    const off = el("span", "", "Issue tanpa level memakai ");
    off.append(fallback(), " kecuali ada label ", el("code", "", "model:…"), " di kartu.");
    meta.append(off);
  }
  const box = el("div", "tile orch-m-jevtile");
  box.append(head, meta);
  return box;
}

function configList(ctx: OrchCtx, configs: ModelConfig[], open: string): HTMLElement {
  const { hook } = ctx;
  const s = ctx.s.settings!;
  const rows: HTMLElement[] = [];
  for (const c of configs) {
    const used = usedBy(s, c.name);
    const row = el("button", `orch-m-cf${c.name === open ? " on" : ""}`);
    row.type = "button";
    row.setAttribute("aria-pressed", String(c.name === open));
    row.append(el("b", "no-i18n", c.name), el("small", "", levelNames(c)), el("small", `orch-m-use${used.length ? " on" : ""}`, used.length ? `dipakai: ${used.join(", ")}` : "belum dipilih di mana pun"));
    row.addEventListener("click", () => hook.selectConfig(c.name));
    rows.push(row);
  }
  const add = el("button", "btn ghost orch-add", "+ Config baru");
  add.type = "button";
  add.addEventListener("click", () => hook.addConfig());
  rows.push(add, el("p", "orch-note", "Pilih config di Eksekusi issue (agen eksekutor, AI reviewer, penguji QA, agen per label), sama seperti memilih Claude Code atau Codex."));
  const box = tile("Config model", rows);
  box.classList.add("orch-m-cfgs");
  return box;
}

function rulesTile(ctx: OrchCtx): HTMLElement {
  const { hook } = ctx;
  const m = ctx.s.settings!.models;
  const hint = el("small", "");
  hint.append("Tulis label ", el("code", "", "model:<level>"), " di issue, mis. ", el("code", "", "model:low"), ", untuk mengunci level kartu itu. Label selalu menang dari Jev.");
  const label = el("div", "orch-opt");
  const text = el("div");
  text.append(el("b", "", "Label di kartu"), hint);
  label.append(text);
  return tile("Aturan", [
    optionRow("Naik level otomatis", "Gagal review, gagal QA atau terblokir: percobaan berikutnya memakai level di atasnya.", toggle(m.escalate, "Naik level otomatis", (escalate) => hook.changeModels({ escalate }))),
    optionRow("Level reviewer dan penguji QA", "Saat AI reviewer atau penguji QA memakai config", levelSelect(allLevelNames(m), m.review_level, "sama dengan level bawaan", "Level reviewer", (review_level) => hook.changeModels({ review_level }), [[AS_WORKER, "sama dengan pekerja (level kartu)"]])),
    label,
  ]);
}

export function modelSection(ctx: OrchCtx): HTMLElement[] {
  const { hook } = ctx;
  const configs = ctx.s.settings!.models.configs;
  const open = configs.find((c) => c.name === ctx.s.config) ?? configs[0];
  if (!configs.length) {
    const add = el("button", "btn", "+ Config baru");
    add.type = "button";
    add.addEventListener("click", () => hook.addConfig());
    return [jevTile(ctx), tile("Belum ada config model", [
      el("p", "orch-note", "Buat config berisi level dari yang paling kuat ke yang paling irit, isi tiap level dengan agen dan modelnya, lalu pilih config itu sebagai agen di Eksekusi issue."),
      add,
    ])];
  }
  const two = el("div", "orch-m-two");
  two.append(configList(ctx, configs, open!.name), configEditor(ctx, open!));
  return [jevTile(ctx), two, rulesTile(ctx)];
}
