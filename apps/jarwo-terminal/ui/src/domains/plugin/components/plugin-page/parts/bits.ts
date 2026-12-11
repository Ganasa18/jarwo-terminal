// Small pieces both tabs of the Plugin page draw.
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import type { PluginItem, PluginSupport } from "../../../api";
import { kindWords, SUPPORT_WORDS } from "../../../model/listing";

export function supportPill(support: PluginSupport): HTMLElement {
  return el("span", `plg-sup ${support}`, SUPPORT_WORDS[support]);
}

/** A plugin's tile: its first letter, in a colour that stays its own. */
export function letter(p: PluginItem): HTMLElement {
  const tile = el("span", "plg-letter no-i18n", [...p.name][0]?.toUpperCase() ?? "?");
  tile.setAttribute("aria-hidden", "true");
  const hue = [...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  tile.style.background = `hsl(${hue} 32% 36%)`;
  return tile;
}

/** "Tidak jalan: Panel, Perintah". */
export function words(lead: string, kinds: readonly string[]): HTMLElement {
  return el("small", "no-i18n", `${t(lead)} ${kindWords(kinds).map(t).join(", ")}`);
}

/** An icon, what it is, and what that means (`raw`: in the plugin's own words). */
export function line(picture: SVGElement, name: string, text: string, raw = false): HTMLElement {
  const row = el("div", "plg-line");
  const said = el("div");
  said.append(el("b", "", name), el("small", raw ? "no-i18n" : "", text));
  row.append(picture, said);
  return row;
}

/** A card with a title. */
export function box(name: string, rows: HTMLElement[]): HTMLElement {
  const b = el("div", "plg-box");
  b.append(el("b", "", name), ...rows);
  return b;
}

/** A plugin's tile and name, large. */
export function title(p: PluginItem): HTMLElement {
  const head = el("div", "plg-title");
  const name = el("div", "plg-nm");
  name.append(el("b", "no-i18n", p.name), el("small", "no-i18n", [p.id, p.version].filter(Boolean).join(" · ")));
  head.append(letter(p), name);
  return head;
}

/** A list's title, where it is from, and what can be done with it. */
export function heading(title: string, from = "", action?: HTMLElement): HTMLElement {
  const head = el("div", "plg-head");
  head.append(el("b", "", title));
  if (from) head.append(el("small", "no-i18n", from));
  if (action) head.append(action);
  return head;
}
