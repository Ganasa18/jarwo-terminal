// The writer's design-look question (tanya_pengguna with gaya): the looks it
// decided from the analysis, with their colours and why. The owner agrees, or
// changes them: search the looks (Setelan › Gaya desain), a page at a time,
// and mix up to the owner's limit; the first is the main look.
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import type { SpecQuestion } from "@shared/api/types";
import { button } from "@shared/ui/atoms/button/button";
import { direction, mixMax, namedStyles, type NamedStyle } from "@domains/design";
import type { SpecCtx } from "../context";

const PAGE = 30;

/** What the owner did with a question so far: kept across redraws of the page. */
interface Pick {
  changing: boolean;
  chosen: string[];
  query: string;
  shown: number;
}
const picks = new Map<number, Pick>();

const lookOf = (name: string): NamedStyle | undefined => namedStyles().find((s) => s.name === name);

/** Four colours of the look's direction: ground, ink, accent, muted. */
function swatch(style: NamedStyle | undefined, big = false): HTMLElement {
  const box = el("span", `sp-sw${big ? " big" : ""}`);
  box.setAttribute("aria-hidden", "true");
  const tokens = direction(style?.base ?? "")?.tokens;
  for (const k of ["bg", "ink", "accent", "muted"]) {
    const i = el("i");
    i.style.background = tokens?.[k]?.[0] ?? "transparent";
    box.append(i);
  }
  return box;
}

function chip(name: string, main: boolean, remove?: () => void): HTMLElement {
  const c = el("span", "sp-chip-style");
  c.append(el("span", "no-i18n", name));
  if (main) c.append(el("em", "", "utama"));
  if (remove) {
    const x = el("button", "", "×");
    x.type = "button";
    x.setAttribute("aria-label", `Hapus ${name}`);
    x.addEventListener("click", remove);
    c.append(x);
  }
  return c;
}

export function styleQuestion(ctx: SpecCtx, q: SpecQuestion): HTMLElement {
  const { store, hook } = ctx;
  const proposed = q.styles ?? [];
  const pick = picks.get(q.id) ?? { changing: false, chosen: [...proposed], query: "", shown: PAGE };
  picks.set(q.id, pick);
  const card = el("div", "sp-block sp-q sp-style-q");
  const who = store.agent(store.session(q.session)?.agent ?? "")?.name ?? "agen";
  const answer = (text: string) => {
    picks.delete(q.id);
    void hook.reply(q, text);
  };

  const decided = (): HTMLElement[] => {
    const box = el("div", "sp-dec");
    const head = el("div", "sp-dec-h");
    const title = el("b");
    proposed.forEach((n, i) => {
      if (i) title.append(" + ");
      title.append(el("span", "no-i18n", n));
      if (!i) title.append(el("em", "", "utama"));
    });
    const main = lookOf(proposed[0]);
    const text = el("div");
    text.append(title, el("small", "no-i18n", main?.look ?? ""));
    head.append(swatch(main, true), text);
    box.append(head);
    if (q.reasons?.length) {
      const why = el("ul", "no-i18n");
      for (const r of q.reasons) why.append(el("li", "", r));
      box.append(why);
    }
    const acts = el("div", "sp-acts");
    acts.append(
      el("span", "sp-dim", `Diputuskan ${who} dari deskripsi dan jawabanmu. Dicatat di PRD.md dan DECISIONS.md.`),
      button("Ganti gaya", () => {
        pick.changing = true;
        draw();
        card.querySelector<HTMLInputElement>(".sp-style-q input")?.focus();
      }),
      button("Pakai ini", () => answer(`Pakai ${proposed.join(" + ")}`), { primary: true }),
    );
    return [box, acts];
  };

  const changing = (): HTMLElement[] => {
    const max = mixMax();
    const box = el("div", "sp-pick");
    const input = el("input");
    input.value = pick.query;
    input.placeholder = "Cari gaya, mis. dark, retro, kertas…";
    input.spellcheck = false;
    input.setAttribute("aria-label", "Cari gaya");
    box.append(...pick.chosen.map((n, i) => chip(n, i === 0, () => {
      pick.chosen = pick.chosen.filter((x) => x !== n);
      draw();
    })), input);
    const list = el("div", "sp-style-list");
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-multiselectable", "true");
    const count = el("div", "sp-style-foot");
    const q2 = pick.query.trim().toLowerCase();
    const all = namedStyles().filter((s) => !s.hidden || pick.chosen.includes(s.name));
    const matches = q2 ? all.filter((s) => [s.name, ...(s.also ?? []), s.look].join(" ").toLowerCase().includes(q2)) : all;
    let drawn = 0;
    const more = () => {
      for (const s of matches.slice(drawn, drawn + pick.shown - drawn)) {
        const on = pick.chosen.includes(s.name);
        const row = el("button", `sp-style-opt${on ? " on" : ""}`);
        row.type = "button";
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", String(on));
        row.disabled = !on && pick.chosen.length >= max;
        const text = el("span");
        text.append(el("b", "no-i18n", s.name), el("small", "no-i18n", s.look));
        row.append(el("span", "cb"), text, swatch(s), el("span", "n no-i18n", s.base));
        row.addEventListener("click", () => {
          pick.chosen = on ? pick.chosen.filter((x) => x !== s.name) : [...pick.chosen, s.name];
          const top = list.scrollTop;
          draw();
          card.querySelector<HTMLElement>(".sp-style-list")!.scrollTop = top;
        });
        list.append(row);
      }
      drawn = Math.min(pick.shown, matches.length);
      count.replaceChildren(
        el("span", "", matches.length > drawn ? `${drawn} dari ${matches.length} · gulir untuk lebih` : matches.length ? `${matches.length} gaya` : "Tidak ada yang cocok"),
        el("span", "", `${pick.chosen.length} / ${max} dipilih · yang pertama jadi utama`),
      );
    };
    list.addEventListener("scroll", () => {
      if (drawn < matches.length && list.scrollTop + list.clientHeight >= list.scrollHeight - 40) {
        pick.shown += PAGE;
        more();
      }
    });
    input.addEventListener("input", () => {
      pick.query = input.value;
      pick.shown = PAGE;
      draw();
      const again = card.querySelector<HTMLInputElement>(".sp-pick input");
      again?.focus();
      again?.setSelectionRange(again.value.length, again.value.length);
    });
    more();
    const wrap = el("div", "sp-style-box");
    wrap.append(box, list, count);
    const acts = el("div", "sp-acts");
    const use = button("Pakai gaya ini", () => answer(`Gaya desain: ${pick.chosen.map((n, i) => (i ? n : `${n} (utama)`)).join(" + ")}`), { primary: true });
    use.disabled = !pick.chosen.length;
    acts.append(
      el("span", "sp-dim", `Saran ${who}: ${proposed.join(" + ")}.`),
      button("Kembali ke saran", () => {
        pick.changing = false;
        pick.chosen = [...proposed];
        pick.query = "";
        draw();
      }),
      use,
    );
    return [wrap, acts];
  };

  const draw = () => {
    const head = el("div", "sp-t", `${q.number ? `Pertanyaan ${q.number}${q.total ? ` dari ${q.total}` : ""}` : "Pertanyaan"} · ${q.topic || "Gaya desain"}`);
    card.replaceChildren(head, el("div", "sp-qt", pick.changing ? t("Ganti gaya desain") : q.question), ...(pick.changing ? changing() : decided()));
  };
  draw();
  return card;
}
