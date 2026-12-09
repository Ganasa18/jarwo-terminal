// One design look being edited (Setelan › Gaya desain): its name, other
// words, the direction it starts from, what makes it that look and the
// products it suits. A built-in look can be changed and put back.
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import type { DesignStyleEntry } from "@shared/api/types";
import { pill } from "@shared/ui/atoms/pill/pill";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { tile } from "@shared/ui/molecules/tile/tile";
import { direction, DIRECTIONS } from "@domains/design";
import type { DesignStylesHook } from "../../../hooks/use-design-styles";

/** Four colours of a direction, and its fonts. */
function preview(base: string): HTMLElement {
  const d = direction(base);
  const box = el("div", "set-sty-prev");
  const sw = el("span", "set-sw");
  sw.setAttribute("aria-hidden", "true");
  for (const k of ["bg", "accent", "ink", "muted"]) {
    const i = el("i");
    i.style.background = d?.tokens[k]?.[0] ?? "transparent";
    sw.append(i);
  }
  const font = el("b", "no-i18n", d?.fonts.display ?? base);
  font.style.fontFamily = `"${d?.fonts.display ?? "inherit"}", var(--font)`;
  const sub = el("small", "");
  sub.append(`+ ${d?.fonts.body ?? "—"} · arah `, el("b", "no-i18n", base));
  box.append(sw, font, sub);
  return box;
}

/** A list of short words as chips: Enter adds one, × removes it. */
function words(list: string[], label: string, placeholder: string, change: (next: string[]) => void): HTMLElement {
  const box = el("div", "set-words");
  for (const w of list) {
    const chip = el("span", "set-word");
    chip.append(el("span", "no-i18n", w));
    const x = el("button", "", "×");
    x.type = "button";
    x.setAttribute("aria-label", `Hapus ${w}`);
    x.addEventListener("click", () => change(list.filter((o) => o !== w)));
    chip.append(x);
    box.append(chip);
  }
  const input = el("input");
  input.placeholder = placeholder;
  input.setAttribute("aria-label", label);
  input.dataset.words = label;
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== ",") return;
    e.preventDefault();
    const w = input.value.trim().replace(/,$/, "");
    if (w && !list.some((o) => o.toLowerCase() === w.toLowerCase())) {
      change([...list, w]);
      // The editor is drawn again: keep typing in the same field.
      document.querySelector<HTMLInputElement>(`.set-words input[data-words="${label}"]`)?.focus();
    } else input.value = "";
  });
  box.append(input);
  return box;
}

function row(label: string, control: HTMLElement, hint = ""): HTMLElement[] {
  const out = [el("label", "set-sty-l", label), control];
  if (hint) out.push(el("span", "set-sty-hint", hint));
  return out;
}

export function styleEditor(hook: DesignStylesHook, e: DesignStyleEntry): HTMLElement {
  const name = el("input", "vin");
  name.value = e.name;
  name.maxLength = 40;
  name.setAttribute("aria-label", "Nama gaya");
  name.addEventListener("change", () => {
    const v = name.value.trim();
    if (v) hook.edit(e.id, { name: v });
    else name.value = e.name;
  });

  const base = el("select", "vsel");
  base.setAttribute("aria-label", "Mulai dari arah");
  for (const d of DIRECTIONS) {
    const o = el("option", "", `${d.name} · ${d.fonts.display} + ${d.fonts.body}`);
    o.value = d.name;
    o.dataset.noI18n = "";
    base.append(o);
  }
  base.value = e.base;
  base.addEventListener("change", () => hook.edit(e.id, { base: base.value }));

  const look = el("textarea", "vin");
  look.value = e.look;
  look.rows = 3;
  look.maxLength = 500;
  look.placeholder = "e.g. warm paper ground, a quiet serif, hand-drawn lines, one terracotta accent";
  look.setAttribute("aria-label", "Ciri tampilan");
  look.dataset.noI18n = "";
  look.addEventListener("change", () => hook.edit(e.id, { look: look.value.trim() }));

  const form = el("div", "set-sty-form");
  form.append(
    ...row("Nama", name),
    ...row("Kata lain", words(e.also, "Kata lain", "+ kata", (also) => hook.edit(e.id, { also })), "Kata yang bisa kamu ketik saat mengganti gaya atau ke agen desain, mis. \"bikin yang wabisabi\"."),
    ...row("Mulai dari arah", base, "Token warna dan font awal; ciri tampilan di bawah lalu mengubahnya."),
    ...row("Ciri tampilan", look, "Dibaca agen, dalam bahasa Inggris. Tulis yang membuat gaya ini terlihat begitu, bukan sifat umum."),
    ...row("Cocok untuk", words(e.fits, "Cocok untuk", "+ produk", (fits) => hook.edit(e.id, { fits })), "Jenis produk (mis. finance, food, productivity); dibaca agen saat memutuskan gaya sebuah blueprint."),
  );

  const acts = el("div", "set-sty-acts");
  if (e.kind === "custom") {
    acts.append(el("small", "", e.id.startsWith("new-") && e.look.trim().length < 10 ? "Tersimpan setelah ciri tampilannya ditulis." : "Gaya buatanmu."));
    const remove = el("button", "btn ghost", "Hapus gaya");
    remove.type = "button";
    remove.addEventListener("click", () => {
      if (confirm(t(`Hapus gaya ${e.name}?`))) hook.remove(e.id);
    });
    acts.append(remove);
  } else {
    acts.append(el("small", "", "Gaya bawaan bisa diubah; perubahanmu disimpan terpisah."));
    const reset = el("button", "btn ghost", "Kembalikan bawaan");
    reset.type = "button";
    reset.disabled = e.kind !== "edited";
    reset.addEventListener("click", () => hook.reset(e.id));
    acts.append(reset);
  }

  const offered = el("span", "set-sty-offer");
  offered.append(el("small", "", "Boleh dipilih agen"), toggle(!e.hidden, "Boleh dipilih agen", () => hook.toggleHidden(e.id)));
  const box = tile("", [preview(e.base), form, acts]);
  box.classList.add("set-sty-ed");
  const kind = e.kind === "custom" ? pill("buatanku", "info") : e.kind === "edited" ? pill("diubah", "warn") : pill("bawaan", "off");
  const title = el("span", "no-i18n", e.name);
  box.querySelector(".h")!.replaceChildren(title, kind, offered);
  return box;
}
