// One model config being edited (Model per tugas): its levels from the
// highest to the lowest, each with the agents that run it in order (CLI,
// model and effort). Both are dragged into order; the model names come from
// the CLI's own list and can always be typed.
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import type { LevelAgent, ModelConfig, ModelInfo, ModelLevel } from "@shared/api/types";
import { badge } from "@shared/ui/atoms/badge/badge";
import { pill } from "@shared/ui/atoms/pill/pill";
import { searchSelect, type SearchOption } from "@shared/ui/molecules/search-select/search-select";
import { tile } from "@shared/ui/molecules/tile/tile";
import { MAX_LEVEL_AGENTS, MAX_LEVELS, usedBy } from "../../../model/levels";
import type { OrchCtx } from "../context";
import { sortable } from "./sortable";

/** The efforts a CLI takes when its list does not say (none: the CLI has no such flag). */
const EFFORTS: Record<string, string[]> = {
  claude: ["low", "medium", "high", "xhigh", "max"],
  codex: ["low", "medium", "high", "xhigh"],
  pi: ["off", "minimal", "low", "medium", "high", "xhigh"],
};
/** The colours of the levels, highest first. */
const TONES = ["#e0605a", "#e08a4f", "#d9b44a", "#8cc56a", "#49b386", "#4aa8c9", "#7b93f5", "#a07fe0"];

const kind = (agent: string) => agent.split(/[@#]/)[0];

function listOf(ctx: OrchCtx, agent: string): ModelInfo[] {
  const list = ctx.s.modelLists[agent];
  return list && list !== "loading" ? list.models : [];
}

function efforts(ctx: OrchCtx, a: LevelAgent): string[] {
  const known = listOf(ctx, a.agent).find((m) => m.id === a.model)?.efforts;
  return known?.length ? known : EFFORTS[kind(a.agent)] ?? [];
}

/** A CLI's models for the search select: its default first, then what it listed. */
function modelOptions(ctx: OrchCtx, agent: string): SearchOption[] | "loading" {
  const list = ctx.s.modelLists[agent];
  if (list === "loading") return "loading";
  return [{ value: "", label: "model bawaan CLI" }, ...listOf(ctx, agent).map((m) => ({ value: m.id, label: m.name }))];
}

function agentRow(ctx: OrchCtx, cfg: ModelConfig, level: number, a: LevelAgent, i: number, count: number): HTMLElement {
  const { hook } = ctx;
  const row = el("div", "orch-m-ag");
  const grip = sortable(row, `agent:${cfg.name}:${level}`, i, count, `Pindahkan agen ${i + 1}`, (from, to) => hook.moveAgent(cfg.name, level, from, to));

  const cli = el("div", "orch-agent");
  const select = el("select", "vsel");
  select.setAttribute("aria-label", "CLI agen");
  const agents: [string, string][] = [...ctx.s.agents];
  if (a.agent && !agents.some(([id]) => id === a.agent)) agents.unshift([a.agent, ctx.store.agent(a.agent)?.name ?? a.agent]);
  for (const [id, name] of agents) {
    const o = el("option", "", name);
    o.value = id;
    o.dataset.noI18n = "";
    select.append(o);
  }
  select.value = a.agent;
  select.addEventListener("change", () => hook.setAgent(cfg.name, level, i, { agent: select.value, model: "", effort: "" }));
  cli.append(badge(ctx.store.agent(a.agent), true), select);

  // Hundreds of models (OpenCode, Pi): searched, and drawn a page at a time.
  const model = searchSelect({
    value: a.model,
    label: "Model",
    empty: "model bawaan CLI",
    free: true,
    key: `model:${cfg.name}:${level}:${i}`,
    options: () => modelOptions(ctx, a.agent),
    opened: () => hook.loadModels(a.agent),
    change: (value) => {
      // The effort stays when the new model takes it too.
      const takes = listOf(ctx, a.agent).find((m) => m.id === value)?.efforts ?? EFFORTS[kind(a.agent)] ?? [];
      hook.setAgent(cfg.name, level, i, { model: value, effort: takes.includes(a.effort) ? a.effort : "" });
    },
  });
  model.classList.add("orch-m-model");

  const options = efforts(ctx, a);
  let effort: HTMLElement;
  if (options.length) {
    const sel = el("select", "vsel orch-m-eff");
    sel.setAttribute("aria-label", "Effort");
    const values = a.effort && !options.includes(a.effort) ? [a.effort, ...options] : options;
    sel.append(Object.assign(el("option", "", "effort bawaan"), { value: "" }));
    for (const e of values) {
      const o = el("option", "", e);
      o.value = e;
      o.dataset.noI18n = "";
      sel.append(o);
    }
    sel.value = a.effort;
    sel.addEventListener("change", () => hook.setAgent(cfg.name, level, i, { effort: sel.value }));
    effort = sel;
  } else {
    effort = el("span", "orch-m-noeff", "—");
    effort.dataset.tip = "CLI ini tidak punya pilihan effort";
  }

  const remove = el("button", "orch-x", "✕");
  remove.type = "button";
  remove.setAttribute("aria-label", "Hapus agen");
  remove.addEventListener("click", () => hook.removeAgent(cfg.name, level, i));
  row.append(grip, el("span", "orch-m-ord", String(i + 1)), cli, model, effort, remove);
  return row;
}

function levelBox(ctx: OrchCtx, cfg: ModelConfig, l: ModelLevel, i: number): HTMLElement {
  const { hook } = ctx;
  const box = el("div", "orch-m-lv");
  const head = el("div", "orch-m-lv-h");
  const grip = sortable(box, `level:${cfg.name}`, i, cfg.levels.length, `Pindahkan level ${l.name}`, (from, to) => hook.moveLevel(cfg.name, from, to));
  const rank = el("span", "orch-m-rank", String(i + 1));
  rank.style.setProperty("--tone", TONES[i % TONES.length]);
  const text = el("div", "orch-m-lv-t");
  const name = el("input", "orch-m-name");
  name.value = l.name;
  name.maxLength = 30;
  name.setAttribute("aria-label", "Nama level");
  name.addEventListener("change", () => {
    const v = name.value.trim();
    if (v) hook.setLevel(cfg.name, i, { name: v });
    else name.value = l.name;
  });
  const about = el("input", "orch-m-about");
  about.value = l.about;
  about.maxLength = 200;
  about.placeholder = "kartu seperti apa yang masuk level ini (dibaca Jev)";
  about.setAttribute("aria-label", "Keterangan level");
  about.addEventListener("change", () => hook.setLevel(cfg.name, i, { about: about.value.trim() }));
  text.append(name, about);
  const remove = el("button", "orch-x", "✕");
  remove.type = "button";
  remove.setAttribute("aria-label", `Hapus level ${l.name}`);
  remove.addEventListener("click", () => {
    if (l.agents.length && !confirm(t(`Hapus level ${l.name} beserta ${l.agents.length} agennya?`))) return;
    hook.removeLevel(cfg.name, i);
  });
  head.append(grip, rank, text, remove);

  const agents = el("div", "orch-m-ags");
  l.agents.forEach((a, j) => agents.append(agentRow(ctx, cfg, i, a, j, l.agents.length)));
  const foot = el("div", "orch-m-ag-add");
  if (l.agents.length < MAX_LEVEL_AGENTS) {
    const add = el("button", "btn ghost", "+ Agen");
    add.type = "button";
    add.addEventListener("click", () => hook.addAgent(cfg.name, i));
    foot.append(add);
  }
  if (!l.agents.length) foot.append(el("small", "orch-m-warn", "Belum ada agen: kartu di level ini tidak bisa jalan."));
  else if (l.agents.length > 1) foot.append(el("small", "", "Agen 1 dipakai dulu; bila kuotanya habis, sesinya gagal, atau macet 10 menit, kartu diteruskan ke agen berikutnya."));
  agents.append(foot);
  box.append(head, agents);
  return box;
}

/** What the CLIs of this config said about their model lists. */
function listNotes(ctx: OrchCtx, cfg: ModelConfig): HTMLElement[] {
  const agents = [...new Set(cfg.levels.flatMap((l) => l.agents.map((a) => a.agent)).filter(Boolean))];
  const out: HTMLElement[] = [];
  for (const agent of agents) {
    const list = ctx.s.modelLists[agent];
    const name = ctx.store.agent(agent)?.name ?? agent;
    if (list === "loading") out.push(el("small", "", `Memuat daftar model ${name}…`));
    else if (list?.error) out.push(el("small", "orch-m-warn", `${name}: daftar model tidak terbaca (${list.error}). Nama model tetap bisa diketik.`));
  }
  return out;
}

export function configEditor(ctx: OrchCtx, cfg: ModelConfig): HTMLElement {
  const { hook } = ctx;
  const s = ctx.s.settings!;
  // The CLIs of this config are asked for their models once.
  for (const l of cfg.levels) for (const a of l.agents) if (a.agent && !ctx.s.modelLists[a.agent]) queueMicrotask(() => hook.loadModels(a.agent));

  const name = el("input", "orch-m-cfgname");
  name.value = cfg.name;
  name.maxLength = 40;
  name.setAttribute("aria-label", "Nama config");
  name.addEventListener("change", () => {
    if (!hook.renameConfig(cfg.name, name.value)) name.value = cfg.name;
  });
  const used = usedBy(s, cfg.name);
  const reload = el("button", "btn ghost orch-m-small", "Muat ulang model");
  reload.type = "button";
  reload.dataset.tip = "Tanya lagi tiap CLI model apa saja yang tersedia untuk login di PC ini";
  reload.addEventListener("click", () => {
    for (const agent of new Set(cfg.levels.flatMap((l) => l.agents.map((a) => a.agent)))) hook.loadModels(agent, true);
  });
  const remove = el("button", "btn ghost orch-m-small", "Hapus config");
  remove.type = "button";
  remove.addEventListener("click", () => {
    const ask = used.length ? `Hapus config ${cfg.name}? Dipakai di ${used.join(", ")}; pilihan itu dikosongkan.` : `Hapus config ${cfg.name}?`;
    if (confirm(t(ask))) hook.removeConfig(cfg.name);
  });
  const status = pill(used.length ? `dipakai: ${used.join(", ")}` : "belum dipakai", used.length ? "ok" : "off");
  status.classList.add("orch-m-used");

  const levels = el("div", "orch-m-list");
  cfg.levels.forEach((l, i) => levels.append(levelBox(ctx, cfg, l, i)));
  const add = el("div", "orch-m-add");
  if (cfg.levels.length < MAX_LEVELS) {
    const b = el("button", "btn ghost", "+ Tambah level");
    b.type = "button";
    b.addEventListener("click", () => hook.addLevel(cfg.name));
    add.append(b);
  }
  add.append(el("small", "", "Jev memilih level lewat nama dan keterangannya, tanpa melihat nama model."));

  const body: HTMLElement[] = [];
  const notes = listNotes(ctx, cfg);
  if (notes.length) {
    const box = el("div", "orch-m-notes");
    box.append(...notes);
    body.push(box);
  }
  const top = el("div", "orch-m-ends");
  top.append(el("span", "", "▲ Tertinggi · paling kuat"), el("span", "", "Seret ⋮⋮ untuk mengubah urutan level dan agen"));
  const bottom = el("div", "orch-m-ends");
  bottom.append(el("span", "", "▼ Terendah · paling irit"));
  if (cfg.levels.length) body.push(top, levels, bottom);
  else body.push(el("p", "orch-note", "Config ini belum punya level."));
  body.push(add);
  const box = tile("", body);
  box.classList.add("orch-m-editor");
  // The title is the config's name, renamed in place.
  box.querySelector(".h")!.replaceChildren(name, status, reload, remove);
  return box;
}
