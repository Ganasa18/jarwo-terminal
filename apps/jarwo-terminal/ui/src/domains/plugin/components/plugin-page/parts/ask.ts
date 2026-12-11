// What a plugin adds and asks for, before it is installed or switched on.
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import type { PluginItem } from "../../../api";
import type { PluginsHook, PluginsState } from "../../../hooks/use-plugins";
import { additions, permissions } from "../../../model/permissions";
import { iconOf } from "../../plugin-icon";
import { box, line, title, words } from "./bits";

const FROM: Record<PluginItem["origin"], string> = { orca: "Katalog resmi Orca", community: "Komunitas Orca, tidak ditinjau orang", git: "Repo Git tim", folder: "Folder di PC ini" };

export function askPage(hook: PluginsHook, s: PluginsState): HTMLElement[] {
  const { asked } = s;
  if (!asked) return [];
  const { item } = asked;
  const busy = s.busy.has(item.id);
  const back = button("‹ Kembali", hook.back);
  back.classList.add("ghost", "plg-back");

  const about = el("div", "plg-col");
  about.append(title(item));
  if (item.description) about.append(el("p", "no-i18n", item.description));
  const adds = box("Yang ditambahkan", additions(item.kinds).map((a) => line(iconOf("add"), a.title, a.text)));
  if (item.missing.length) adds.append(words("Tidak jalan:", item.missing));
  about.append(adds, box("Asal plugin", [line(iconOf(item.origin === "folder" ? "folder" : "branch"), FROM[item.origin], item.source, true)]));

  const wants = permissions(item.capabilities).map((p) => line(iconOf(p.icon), p.title, p.text, !p.known));
  const ask = box("Plugin ini minta izin", wants);
  if (!wants.length) ask.append(el("small", "", "Tidak minta izin khusus."));
  if (item.runs_code || item.kinds.includes("mcpServers")) {
    const warn = line(iconOf("warning"), "Menjalankan kode di PC ini", "Kodenya bisa membuka file dan internet sama seperti kamu. Pasang hanya dari orang yang kamu percaya.");
    warn.classList.add("warn");
    ask.append(warn);
  }
  const acts = el("div", "plg-acts wide");
  if (/^https:/.test(item.source)) acts.append(button("Lihat kode", () => hook.openSource(item)));
  acts.append(button(busy ? "Memasang…" : asked.installed ? "Izinkan" : "Izinkan & pasang", () => void hook.allow(), { primary: true, disabled: busy }));
  ask.append(acts);

  const two = el("div", "plg-two");
  two.append(about, ask);
  return [back, two];
}
