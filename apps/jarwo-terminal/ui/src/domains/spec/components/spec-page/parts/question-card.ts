// The writer agent's question: its options (one suggested), "Lainnya…" with
// the owner's own words, skip or answer.
import { el } from "@shared/helpers/dom";
import type { SpecQuestion } from "@shared/api/types";
import { button } from "@shared/ui/atoms/button/button";
import type { SpecCtx } from "../context";
import { styleQuestion } from "./style-question";

export function questionCard(ctx: SpecCtx, q: SpecQuestion): HTMLElement {
  // The design look: decided by the writer, agreed or changed here.
  if (q.styles?.length) return styleQuestion(ctx, q);
  const { store, s, hook } = ctx;
  const card = el("div", "sp-block sp-q");
  card.append(el("div", "sp-t", `${q.number ? `Pertanyaan ${q.number}${q.total ? ` dari ${q.total}` : ""}` : "Pertanyaan"}${q.topic ? ` · ${q.topic}` : ""}`), el("div", "sp-qt", q.question));
  const opts = el("div", "sp-opts");
  const all = [...(q.options ?? []), { teks: "Lainnya…", keterangan: "", disarankan: false }];
  if (s.choice < 0) s.choice = Math.max(0, (q.options ?? []).findIndex((o) => o.disarankan));
  const own = el("input", "vin sp-own");
  own.placeholder = "Tulis jawabanmu";
  own.value = s.other;
  own.addEventListener("input", () => { s.other = own.value; });
  all.forEach((o, i) => {
    const b = el("button", `sp-opt${i === s.choice ? " on" : ""}`);
    b.type = "button";
    b.append(el("span", "rd"), el("span", i < all.length - 1 ? "t no-i18n" : "t", o.teks));
    if (o.keterangan) b.append(el("span", "d no-i18n", o.keterangan));
    if (o.disarankan) b.append(el("span", "tag", "disarankan"));
    b.addEventListener("click", () => {
      hook.choose(i);
      if (i === all.length - 1) window.setTimeout(() => document.querySelector<HTMLInputElement>(".sp-center .sp-own")?.focus());
    });
    opts.append(b);
  });
  card.append(opts);
  if (s.choice === all.length - 1) card.append(own);
  const who = store.session(q.session);
  const acts = el("div", "sp-acts");
  acts.append(
    el("span", "sp-dim", `Ditanyakan ${store.agent(who?.agent ?? "")?.name ?? "agen"}. Jawaban dicatat sebagai keputusan.`),
    button("Lewati", () => void hook.reply(q, "Lewati — pakai pilihan yang disarankan dan catat sebagai asumsi.")),
    button("Lanjut", () => {
      const text = s.choice === all.length - 1 ? s.other.trim() : all[s.choice]?.teks ?? "";
      if (!text) return own.focus();
      void hook.reply(q, text);
    }, { primary: true }),
  );
  card.append(acts);
  return card;
}
