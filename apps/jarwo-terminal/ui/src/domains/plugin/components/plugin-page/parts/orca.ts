// The Orca tab: its plugins as cards, by how much of each works here; and the
// page that says why some do not.
import type { Backend } from "@app/backend";
import { el } from "@shared/helpers/dom";
import { getLang } from "@shared/i18n";
import { button } from "@shared/ui/atoms/button/button";
import type { PluginItem } from "../../../api";
import type { PluginsHook, PluginsState } from "../../../hooks/use-plugins";
import { countSupport, filterPlugins, kindWords, reasons, SUPPORT_WORDS, USABLE_KINDS, type PluginFilter } from "../../../model/listing";
import { permissions } from "../../../model/permissions";
import { iconOf } from "../../plugin-icon";
import { box, heading, letter, line, supportPill, title, words } from "./bits";

/** Pictures already fetched ("" = there is none to be had), and the cards waiting for one. */
const pictures = new Map<string, string>();
const MAX_FETCHES = 4;
let fetching = 0;
const queue: (() => Promise<void>)[] = [];

function pump(): void {
  while (fetching < MAX_FETCHES && queue.length) {
    fetching++;
    void queue.shift()!().finally(() => {
      fetching--;
      pump();
    });
  }
}

/** Fetches a card's picture once it comes into view. */
function watcher(backend: Backend): (box: HTMLElement, p: PluginItem) => void {
  const load = (box: HTMLElement, p: PluginItem) => queue.push(async () => {
    if (!box.isConnected) return;
    if (!pictures.has(p.id)) pictures.set(p.id, await backend.pluginCover(p.origin, p.id).catch(() => ""));
    picture(box, p);
  });
  const waiting = new Map<Element, PluginItem>();
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      seen.unobserve(e.target);
      load(e.target as HTMLElement, waiting.get(e.target)!);
      waiting.delete(e.target);
    }
    pump();
  }, { rootMargin: "200px" });
  return (box, p) => {
    waiting.set(box, p);
    seen.observe(box);
  };
}

function picture(box: HTMLElement, p: PluginItem): void {
  const src = pictures.get(p.id);
  if (!src) return;
  const img = el("img");
  img.alt = "";
  img.src = src;
  box.replaceChildren(img);
}

function card(hook: PluginsHook, s: PluginsState, p: PluginItem, watch: (box: HTMLElement, p: PluginItem) => void): HTMLElement {
  const box = el("div", "plg-card");
  const cover = el("button", "plg-cover");
  cover.type = "button";
  cover.setAttribute("aria-label", p.name);
  cover.onclick = () => hook.preview(p);
  cover.append(letter(p));
  if (pictures.has(p.id)) picture(cover, p);
  else if (p.cover) watch(cover, p);
  const inner = el("div", "plg-in");
  const name = el("b", "no-i18n", p.name);
  name.title = p.id;
  const text = el("p", "no-i18n", p.description);
  text.title = p.description;
  inner.append(name, text);
  if (p.support !== "ok") inner.append(words("Tidak jalan:", p.missing));
  const foot = el("div", "plg-foot");
  foot.append(supportPill(p.support), el("small", "", kindWords(p.kinds)[0] ?? ""));
  const mine = s.overview?.installed.some((x) => x.id === p.id);
  if (mine) foot.append(el("span", "plg-have", "✓ Terpasang"));
  foot.append(button("Pratinjau", () => hook.preview(p)));
  inner.append(foot);
  box.append(cover, inner);
  return box;
}

const AFTER_INSTALL: Record<string, string> = {
  themes: "Pilih tema di Setelan › Plugin › Plugin saya.",
  terminalThemes: "Pilih tema terminal di Setelan › Plugin › Plugin saya.",
  iconThemes: "Pilih ikon di Plugin saya untuk mengubah ikon di Kode.",
  syntaxes: "Sorotan sintaks tersedia di Kode untuk jenis file yang didukung.",
  panels: "Panel plugin dapat dibuka dari rel Jarwo.",
  customEditors: "Buka file yang didukung di Kode untuk memakai editor plugin.",
  newFiles: "Templat tersedia saat membuat file di Kode.",
  commands: "Perintah plugin tersedia di palet perintah.",
  keybindings: "Plugin menambahkan pintasan untuk perintah yang didukung.",
  mcpServers: "Aktifkan alat untuk agen yang dipilih di Plugin saya. Alat tersedia di sesi baru agen.",
  statusBarItems: "Plugin menambahkan informasi di bilah status.",
  settings: "Atur plugin dari Setelan › Plugin › Plugin saya.",
};

export function previewPage(hook: PluginsHook, s: PluginsState, backend: Backend): HTMLElement[] {
  const back = button("‹ Plugin Orca", () => hook.show("orca"));
  back.classList.add("ghost", "plg-back");
  const p = s.preview;
  if (!p) return [back];

  const cover = el("div", "plg-cover plg-preview-cover");
  const noPicture = el("span", "", "Gambar pratinjau belum tersedia.");
  cover.append(noPicture);
  if (pictures.has(p.id)) picture(cover, p);
  else if (p.cover) {
    void backend.pluginCover(p.origin, p.id).then((src) => {
      pictures.set(p.id, src);
      if (cover.isConnected) picture(cover, p);
    }, () => undefined);
  }
  const left = el("div", "plg-col");
  left.append(title(p), el("p", "no-i18n", p.description), cover);

  const right = el("div", "plg-col");
  const effects = [...new Set(p.kinds.filter((kind) => !p.missing.includes(kind)).map((kind) => AFTER_INSTALL[kind]).filter(Boolean))];
  const supported = effects.length ? effects.map((effect) => el("small", "", effect)) : [el("small", "", "Lihat jenis dan kecocokan plugin di bawah.")];
  const summary = box("Setelah dipasang", supported);
  summary.append(supportPill(p.support), words("Jenis:", p.kinds));
  if (p.missing.length) summary.append(words("Tidak jalan:", p.missing));
  right.append(summary);
  if (p.capabilities.length || p.runs_code) {
    const grants = permissions(p.capabilities).map((grant) => line(iconOf(grant.icon), grant.title, grant.text, !grant.known));
    if (p.runs_code) grants.unshift(el("small", "", "Plugin meminta izin untuk menjalankan kode."));
    right.append(box("Izin", grants));
  }
  const installed = s.overview?.installed.some((item) => item.id === p.id);
  const actions = el("div", "plg-acts wide");
  if (installed) actions.append(button("Buka setelan plugin", () => hook.open(p.id)));
  else if (p.support !== "no") actions.append(button(s.busy.has(p.id) ? "Memasang…" : "Pasang", () => hook.install(p), { primary: true, disabled: s.busy.has(p.id) }));
  if (p.source) actions.append(button("Buka sumber", () => hook.openSource(p)));
  right.append(actions);

  const two = el("div", "plg-two");
  two.append(left, right);
  return [back, two];
}

function chips<T extends string>(label: string, list: [value: T, word: string, count?: number][], on: T, pick: (v: T) => void): HTMLElement {
  const row = el("div", "plg-chips");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", label);
  for (const [value, word, count] of list) {
    const b = el("button", `set-filter${value === on ? " on" : ""}`);
    b.type = "button";
    b.setAttribute("aria-pressed", String(value === on));
    b.append(el("span", "", word));
    if (count !== undefined) b.append(el("i", "", String(count)));
    b.addEventListener("click", () => pick(value));
    row.append(b);
  }
  return row;
}

function filters(hook: PluginsHook, s: PluginsState): HTMLElement {
  const f = s.filter;
  const all = s.catalog!.plugins;
  const from = all.filter((p) => f.origin === "all" || p.origin === f.origin);
  const n = countSupport(from);
  const row = el("div", "plg-filters");
  const why = el("button", "plg-why", "Kenapa ada yang belum bisa?");
  why.type = "button";
  why.addEventListener("click", () => hook.show("scan"));
  row.append(
    chips<PluginFilter["support"]>("Kecocokan", [["ok", SUPPORT_WORDS.ok, n.ok], ["part", SUPPORT_WORDS.part, n.part], ["no", SUPPORT_WORDS.no, n.no], ["all", "Semua", from.length]], f.support, (support) => hook.filter({ support })),
    chips<string>("Jenis", [["", "Semua jenis"], ...USABLE_KINDS.map((k): [string, string] => [k, k])], f.kind, (kind) => hook.filter({ kind })),
    chips<PluginFilter["origin"]>("Asal", [["all", "Semua asal"], ["orca", "Resmi"], ["community", "Komunitas"]], f.origin, (origin) => hook.filter({ origin })),
    why,
  );
  return row;
}

export function orcaPage(hook: PluginsHook, s: PluginsState, backend: Backend): HTMLElement[] {
  if (!s.catalog) return s.error ? [] : [el("p", "vnote", "Mengambil daftar plugin Orca…")];
  const found = filterPlugins(s.catalog.plugins, s.filter);
  const grid = el("div", "plg-grid");
  const watch = watcher(backend);
  grid.append(...found.slice(0, s.shown).map((p) => card(hook, s, p, watch)));
  const out = [filters(hook, s)];
  if (s.filter.origin === "community") out.push(el("p", "vnote", "Plugin komunitas diperiksa otomatis oleh Orca, tidak ditinjau orang. Lihat dulu izin yang dimintanya."));
  out.push(found.length ? grid : el("p", "vnote", "Tidak ada plugin yang cocok dengan pencarian."));
  if (found.length > s.shown) {
    const more = button("Tampilkan lagi", hook.more);
    more.classList.add("plg-more");
    out.push(more);
  }
  return out;
}

export function scanPage(hook: PluginsHook, s: PluginsState): HTMLElement[] {
  const back = button("‹ Plugin Orca", () => hook.show("orca"));
  back.classList.add("ghost", "plg-back");
  if (!s.catalog) return [back, ...(s.error ? [] : [el("p", "vnote", "Mengambil daftar plugin Orca…")])];
  const all = s.catalog.plugins;
  const n = countSupport(all);
  const when = new Date(s.catalog.at).toLocaleString(getLang() === "en" ? "en-GB" : "id-ID", { dateStyle: "medium", timeStyle: "short" });
  const sums = el("div", "plg-sums");
  for (const [k, text] of [["ok", "Semua isinya bisa dipakai di Jarwo"], ["part", "Bisa dipasang, sebagian isinya tidak jalan"], ["no", "Butuh fitur yang belum ada di Jarwo"]] as const) {
    const box = el("div", "plg-sum");
    box.append(el("b", "", String(n[k])), supportPill(k), el("small", "", text));
    sums.append(box);
  }
  const table = el("div", "plg-table");
  for (const r of reasons(all)) {
    const row = el("div", "plg-row why");
    const name = el("div", "plg-nm");
    name.append(el("b", "", r.title), el("small", "", r.text));
    row.append(name, el("small", "", `${r.count} plugin`));
    table.append(row);
  }
  return [back, heading("Hasil pindai", when, button(s.scanning ? "Memindai…" : "Pindai ulang", hook.rescan, { disabled: s.scanning })), sums, heading("Kenapa belum bisa"), table];
}
