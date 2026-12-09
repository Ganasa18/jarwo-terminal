// Setelan › Gaya desain: what Spec does with the looks (decide one in the
// interview, how many may be mixed), the list of looks (searched, filtered,
// drawn a page at a time) and the one being edited (style-editor.ts).
import { el } from "@shared/helpers/dom";
import type { DesignStyleEntry } from "@shared/api/types";
import { stepper } from "@shared/ui/atoms/stepper/stepper";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { tile } from "@shared/ui/molecules/tile/tile";
import { visibleStyles, type DesignStylesHook, type DesignStylesState, type StyleFilter } from "../../../hooks/use-design-styles";
import { styleEditor } from "./style-editor";

function option(title: string, note: string, control: HTMLElement): HTMLElement {
  const row = el("div", "set-opt");
  const text = el("div");
  text.append(el("b", "", title), el("small", "", note));
  row.append(text, control);
  return row;
}

function rules(hook: DesignStylesHook, s: DesignStylesState): HTMLElement {
  const c = s.catalog!;
  const mix = el("div", "set-mix");
  mix.append(stepper(c.mix, 1, 3, "Campur maksimal", (n) => hook.setRules({ mix: n })), el("small", "", "gaya"));
  return tile("Saat interview Spec", [
    option("Agen memutuskan gaya dari hasil analisis", "Di tengah interview, agen memilih gaya dari daftar ini yang paling cocok dengan produknya dan menunjukkannya sebagai satu pertanyaan. Kamu cukup setuju, atau ganti kalau tidak suka.", toggle(c.decide, "Agen memutuskan gaya", (decide) => hook.setRules({ decide }))),
    option("Campur maksimal", "Gaya pertama jadi gaya utama (warna, font, bentuk); gaya lain menambah cirinya.", mix),
  ]);
}

function styleRow(hook: DesignStylesHook, e: DesignStyleEntry, open: boolean): HTMLElement {
  const row = el("button", `set-sty-row${open ? " on" : ""}${e.hidden ? " hid" : ""}`);
  row.type = "button";
  row.setAttribute("aria-pressed", String(open));
  const text = el("span");
  const name = el("b");
  name.append(el("span", "no-i18n", e.name));
  if (e.kind === "custom") name.append(el("span", "set-tag mine", "buatanku"));
  else if (e.kind === "edited") name.append(el("span", "set-tag edit", "diubah"));
  if (e.hidden) name.append(el("span", "set-tag", "disembunyikan"));
  text.append(name, el("small", "no-i18n", e.also.join(", ") || e.look));
  row.append(text, el("span", "set-tag no-i18n", e.base));
  row.addEventListener("click", () => hook.select(e.id));
  return row;
}

/** Set when a look was just added: its row is scrolled into view once drawn. */
let reveal = false;

function list(hook: DesignStylesHook, s: DesignStylesState): HTMLElement {
  const all = s.catalog!.styles;
  const shown = visibleStyles(s);
  const search = el("input", "vin");
  search.value = s.query;
  search.placeholder = "Cari gaya, mis. dark, retro, kertas…";
  search.setAttribute("aria-label", "Cari gaya");
  search.addEventListener("input", () => {
    hook.search(search.value);
    const again = document.querySelector<HTMLInputElement>(".set-sty-list-tile .vin");
    again?.focus();
    again?.setSelectionRange(again.value.length, again.value.length);
  });
  const filters = el("div", "set-filters");
  filters.setAttribute("role", "radiogroup");
  filters.setAttribute("aria-label", "Saring gaya");
  const counts: [StyleFilter, string, number][] = [
    ["semua", "Semua", all.length],
    ["bawaan", "Bawaan", all.filter((e) => e.kind !== "custom").length],
    ["buatanku", "Buatanku", all.filter((e) => e.kind === "custom").length],
    ["sembunyi", "Disembunyikan", all.filter((e) => e.hidden).length],
  ];
  for (const [key, label, n] of counts) {
    const b = el("button", `set-filter${s.filter === key ? " on" : ""}`);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(s.filter === key));
    b.append(el("span", "", label), el("i", "no-i18n", String(n)));
    b.addEventListener("click", () => hook.filter(key));
    filters.append(b);
  }
  const rows = el("div", "set-sty-rows");
  for (const e of shown.slice(0, s.shown)) rows.append(styleRow(hook, e, e.id === s.open));
  rows.addEventListener("scroll", () => {
    if (s.shown < shown.length && rows.scrollTop + rows.clientHeight >= rows.scrollHeight - 40) {
      const top = rows.scrollTop;
      hook.more();
      document.querySelector<HTMLElement>(".set-sty-rows")!.scrollTop = top;
    }
  });
  const count = el("small", "set-sty-count", shown.length > s.shown ? `${s.shown} dari ${shown.length} · gulir untuk lebih` : shown.length ? `${shown.length} gaya` : "Tidak ada yang cocok");
  const add = el("button", "btn ghost set-add", "+ Gaya baru");
  add.type = "button";
  add.addEventListener("click", () => {
    reveal = true;
    hook.add();
  });
  // Drawn again after each save: the list stays where it was scrolled to.
  const was = document.querySelector<HTMLElement>(".set-sty-rows")?.scrollTop ?? 0;
  const show = reveal;
  reveal = false;
  requestAnimationFrame(() => {
    rows.scrollTop = was;
    if (show) rows.querySelector(".set-sty-row.on")?.scrollIntoView({ block: "nearest" });
  });
  const builtin = all.filter((e) => e.kind !== "custom").length;
  const t = tile("Daftar gaya", [search, filters, rows, count, add], el("small", "", `${builtin} bawaan · ${all.length - builtin} buatanku`));
  t.classList.add("set-sty-list-tile");
  return t;
}

export function stylesSection(hook: DesignStylesHook, s: DesignStylesState): HTMLElement[] {
  if (!s.catalog) return [el("p", "sp-dim", s.error || "Memuat gaya desain…")];
  const out: HTMLElement[] = [];
  if (s.error) {
    const notice = el("p", "flow-error", s.error);
    notice.setAttribute("role", "alert");
    out.push(notice);
  }
  const open = s.catalog.styles.find((e) => e.id === s.open) ?? s.catalog.styles[0];
  const two = el("div", "set-two");
  two.append(list(hook, s));
  if (open) two.append(styleEditor(hook, open));
  out.push(rules(hook, s), two);
  return out;
}
