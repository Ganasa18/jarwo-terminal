// Plugin saya: one list per place plugins come from (the team's repos, folders
// on this PC, Orca), the installed ones first.
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import { button } from "@shared/ui/atoms/button/button";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import type { InstalledPlugin, PluginItem, PluginPlace } from "../../../api";
import type { PluginsHook, PluginsState } from "../../../hooks/use-plugins";
import { kindWords } from "../../../model/listing";
import { heading, letter, supportPill, words } from "./bits";

/** A plugin's theme or file icons, chosen from a list; the first choice is none. */
function chooser(hook: PluginsHook, p: InstalledPlugin, what: "theme" | "icons", list: [string, string][], current: string): HTMLElement {
  const select = el("select", "vsel plg-choose");
  select.setAttribute("aria-label", t(what === "theme" ? "Tema" : "Ikon file"));
  select.disabled = hook.state.value.busy.has(p.id);
  select.append(new Option(t(what === "theme" ? "Tema tidak dipakai" : "Ikon tidak dipakai"), ""), ...list.map(([id, title]) => new Option(title, `${p.id}/${id}`)));
  select.value = list.some(([id]) => `${p.id}/${id}` === current) ? current : "";
  select.classList.add("no-i18n");
  select.addEventListener("change", () => hook.choose(p.id, what, select.value));
  return select;
}

function installedRow(hook: PluginsHook, s: PluginsState, p: InstalledPlugin): HTMLElement {
  const busy = s.busy.has(p.id);
  const row = el("div", "plg-row");
  const name = el("div", "plg-nm");
  const title = el("button", "plg-open no-i18n", p.name);
  title.type = "button";
  title.disabled = !!p.error;
  title.addEventListener("click", () => hook.open(p.id));
  if (p.version) title.append(el("span", "plg-v", p.version));
  name.append(title, p.error ? el("small", "err no-i18n", p.error) : p.support === "part" ? words("Tidak jalan:", p.missing) : el("small", "", kindWords(p.kinds).map(t).join(", ")));
  const acts = el("div", "plg-acts");
  if (p.enabled && p.themes.length) acts.append(chooser(hook, p, "theme", p.themes, s.overview!.theme));
  if (p.enabled && p.icons.length) acts.append(chooser(hook, p, "icons", p.icons, s.overview!.icons));
  if (p.asks && !p.error) acts.append(button("Butuh izin", () => hook.askFor(p), { primary: true, disabled: busy }));
  if (p.update) acts.append(button(busy ? "Memasang…" : `Perbarui ke ${p.update}`, () => hook.renew(p), { disabled: busy }));
  const remove = button("Lepas", () => hook.remove(p.id), { disabled: busy });
  remove.classList.add("ghost");
  acts.append(remove, toggle(p.enabled, p.name, (on) => hook.enable(p.id, on), busy));
  row.append(letter(p), name, acts);
  return row;
}

function offeredRow(hook: PluginsHook, s: PluginsState, p: PluginItem): HTMLElement {
  const busy = s.busy.has(p.id);
  const row = el("div", "plg-row");
  const name = el("div", "plg-nm");
  name.append(el("b", "no-i18n", p.name), p.support === "ok" ? el("small", "", kindWords(p.kinds).map(t).join(", ")) : words("Tidak jalan:", p.missing));
  const acts = el("div", "plg-acts");
  acts.append(supportPill(p.support));
  if (p.support !== "no") acts.append(button(busy ? "Memasang…" : "Pasang", () => hook.install(p), { disabled: busy }));
  row.append(letter(p), name, acts);
  return row;
}

function table(rows: HTMLElement[]): HTMLElement {
  const box = el("div", "plg-table");
  box.append(...rows);
  return box;
}

function addBox(hook: PluginsHook, s: PluginsState): HTMLElement {
  const busy = s.busy.has("+");
  const form = el("form", "plg-add");
  const input = el("input", "vin");
  input.placeholder = "https://github.com/tim-kamu/jarwo-plugins";
  input.setAttribute("aria-label", t("Alamat repo Git"));
  input.classList.add("no-i18n");
  input.disabled = busy;
  const add = el("button", "btn pri", busy ? "Mengambil…" : "Tambah");
  add.type = "submit";
  add.disabled = busy;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (input.value.trim()) void hook.addSource(input.value);
  });
  form.append(input, add, button("Batal", () => hook.openAdd(false), { disabled: busy }));
  return form;
}

export function minePage(hook: PluginsHook, s: PluginsState): HTMLElement[] {
  const o = s.overview;
  if (!o) return s.error ? [] : [el("p", "vnote", "Memuat…")];
  const out: HTMLElement[] = s.adding ? [addBox(hook, s)] : [];
  const q = s.mineQuery.trim().toLowerCase();
  const found = (p: PluginItem) => !q || `${p.name} ${p.id} ${p.description}`.toLowerCase().includes(q);
  const left = new Set(o.installed);

  const place = (at: PluginPlace) => {
    const here = o.installed.filter((p) => p.origin === at.origin && p.source === at.source);
    here.forEach((p) => left.delete(p));
    const rows = [...here.filter(found).map((p) => installedRow(hook, s, p)), ...at.plugins.filter(found).map((p) => offeredRow(hook, s, p))];
    if (q && !rows.length) return;
    const remove = button("Hapus sumber", () => hook.removeSource(at.source), { disabled: s.busy.has(at.source) });
    remove.classList.add("ghost");
    out.push(heading(at.origin === "git" ? "Buatan tim" : "Dari folder di PC", at.source, remove));
    if (at.error) out.push(el("p", "plg-error", at.error));
    if (rows.length) out.push(table(rows));
    else if (!at.error) out.push(el("p", "vnote", "Tidak ada plugin di sini lagi."));
  };
  o.places.forEach(place);

  const group = (title: string, list: InstalledPlugin[]) => {
    const rows = list.filter(found).map((p) => installedRow(hook, s, p));
    if (rows.length) out.push(heading(title), table(rows));
  };
  const orca = [...left].filter((p) => p.origin === "orca" || p.origin === "community");
  group("Dari Orca", orca);
  group("Lainnya", [...left].filter((p) => !orca.includes(p)));

  if (!o.installed.length && !o.places.length) {
    const empty = el("div", "plg-empty");
    empty.append(el("b", "", "Belum ada plugin"), el("p", "", "Pasang plugin dari Orca, tambahkan repo Git dan folder milik tim, atau buat sendiri."), button("Lihat plugin Orca", () => hook.show("orca"), { primary: true }));
    out.push(empty);
  } else if (q && out.length === (s.adding ? 1 : 0)) out.push(el("p", "vnote", "Tidak ada plugin yang cocok dengan pencarian."));
  return out;
}
