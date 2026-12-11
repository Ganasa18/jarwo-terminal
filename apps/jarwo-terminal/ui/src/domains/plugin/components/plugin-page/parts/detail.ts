// A plugin's own page: its settings, the agents its tools are for, its
// permissions, and what its code said.
import { el } from "@shared/helpers/dom";
import { getLang } from "@shared/i18n";
import { button } from "@shared/ui/atoms/button/button";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import type { PluginDetails, PluginField } from "../../../api";
import type { PluginsHook, PluginsState } from "../../../hooks/use-plugins";
import { kindWords } from "../../../model/listing";
import { permissions } from "../../../model/permissions";
import { iconOf } from "../../plugin-icon";
import { box, line, title } from "./bits";

/** The box a setting is filled in with; `set` when it changed. */
function control(f: PluginField, value: unknown, set: (v: unknown) => void): HTMLElement {
  if (f.type === "boolean") return toggle(value === true, f.title || f.key, set);
  if (f.enum?.length) {
    const select = el("select", "vsel no-i18n");
    select.append(...f.enum.map((v, i) => new Option(f.enumLabels?.[i] ?? String(v), String(i))));
    select.value = String(f.enum.indexOf(value as string | number));
    select.addEventListener("change", () => set(f.enum![Number(select.value)]));
    return select;
  }
  const input = f.multiline ? el("textarea", "vin no-i18n") : el("input", "vin no-i18n");
  const number = f.type === "number" || f.type === "integer";
  if (number && input instanceof HTMLInputElement) {
    input.type = "number";
    input.step = f.type === "integer" ? "1" : "any";
    if (f.minimum !== undefined) input.min = String(f.minimum);
    if (f.maximum !== undefined) input.max = String(f.maximum);
  } else if (f.maxLength) input.maxLength = f.maxLength;
  input.value = value === undefined || value === null ? "" : String(value);
  input.placeholder = f.placeholder ?? "";
  input.addEventListener("change", () => {
    if (number && (input.value === "" || !input.checkValidity())) input.reportValidity();
    else set(number ? Number(input.value) : input.value);
  });
  return input;
}

function field(hook: PluginsHook, f: PluginField, value: unknown): HTMLElement {
  const row = el("label", `plg-field${f.type === "boolean" ? " switch" : ""}`);
  row.append(el("span", "no-i18n", f.title || f.key), control(f, value, (v) => hook.setSetting(f.key, v)));
  if (f.description) row.append(el("small", "no-i18n", f.description));
  return row;
}

function servers(hook: PluginsHook, d: PluginDetails): HTMLElement {
  const b = box("Alat untuk agen", d.servers.map((s) => {
    const part = el("div", "plg-server");
    const name = el("div", "plg-nm");
    const what = el("small", "no-i18n", s.what);
    what.title = s.what;
    name.append(el("b", "no-i18n", s.name), what);
    part.append(name, ...s.agents.filter((a) => a.found || a.on).map((a) => {
      const row = el("div", "plg-agent");
      row.append(el("span", "no-i18n", a.name), toggle(a.on, `${s.name}: ${a.name}`, (on) => hook.setServer(s.name, a.id, on)));
      return row;
    }));
    return part;
  }));
  b.append(el("small", "", "Nyalakan di agen yang boleh memakainya. Berlaku di sesi baru agen itu."));
  return b;
}

function askNote(hook: PluginsHook, d: PluginDetails): HTMLElement {
  const note = line(iconOf("warning"), "Menunggu izinmu", "Plugin ini belum jalan sampai kamu mengizinkannya.");
  note.classList.add("warn");
  note.append(button("Lihat izin", () => hook.askFor(d.item), { primary: true }));
  return note;
}

function log(hook: PluginsHook, d: PluginDetails): HTMLElement {
  const b = box("Catatan kode", []);
  const acts = el("div", "plg-acts");
  acts.append(button("Segarkan", () => hook.open(d.item.id)), button("Jalankan ulang", () => hook.restart()));
  b.querySelector("b")!.append(acts);
  if (!d.log.length) {
    b.append(el("small", "", "Belum ada catatan."));
    return b;
  }
  const pre = el("pre", "plg-log no-i18n");
  const locale = getLang() === "en" ? "en-GB" : "id-ID";
  for (const l of d.log) pre.append(el("span", ["error", "warn"].includes(l.level) ? l.level : "", `${new Date(l.at).toLocaleTimeString(locale)}  ${l.text}\n`));
  b.append(pre);
  return b;
}

export function detailPage(hook: PluginsHook, s: PluginsState): HTMLElement[] {
  const back = button("‹ Kembali", hook.back);
  back.classList.add("ghost", "plg-back");
  const d = s.detail;
  if (!d) return [back, ...(s.error ? [] : [el("p", "vnote", "Memuat…")])];

  const left = el("div", "plg-col");
  left.append(title(d.item));
  if (d.item.description) left.append(el("p", "no-i18n", d.item.description));
  if (d.asks) left.append(askNote(hook, d));
  else if (!d.enabled) left.append(el("p", "vnote", "Plugin ini sedang dimatikan."));
  if (d.settings?.fields.length) left.append(box("Setelan", d.settings.fields.map((f) => field(hook, f, d.settings!.values[f.key]))));
  if (d.servers.length) left.append(servers(hook, d));
  if (d.item.runs_code) left.append(log(hook, d));

  const right = el("div", "plg-col");
  const brings = Object.entries(d.brings).filter(([, list]) => list.length);
  right.append(box("Isinya", brings.map(([kind, list]) => line(iconOf("check"), kindWords([kind])[0], list.join(", "), true))));
  if (d.item.capabilities.length) right.append(box("Izin", permissions(d.item.capabilities).map((p) => line(iconOf(p.icon), p.title, p.text, !p.known))));
  right.append(box("Asal plugin", [el("small", "no-i18n plg-path", d.item.source || d.dir)]));

  const two = el("div", "plg-two");
  two.append(left, right);
  return [back, two];
}
