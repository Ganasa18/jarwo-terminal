// Setelan › Model & kunci: the models Jarwo itself uses, outside the CLIs' own
// logins: Jev for quick decisions, and model servers on this PC's loopback.
import type { JevStatus } from "../../../api";
import { el } from "@shared/helpers/dom";
import type { LocalModel } from "@shared/api/types";
import { pill, type Tone } from "@shared/ui/atoms/pill/pill";
import type { AgentsCtx, PagePart } from "../context";
import { jevCards, jevWords } from "./jev-card";

export interface KeysPart extends PagePart {
  /** Jev's state in a word, for the side list. */
  word(): [string, Tone];
}

function title(name: string, sub: string): HTMLElement {
  const head = el("div", "ag-title");
  const words = el("div", "");
  words.append(el("b", "", name), el("small", "", sub));
  head.append(words);
  return head;
}

export function modelKeys(ctx: AgentsCtx): KeysPart {
  const root = el("section", "ag-part");
  let jev: JevStatus | null = null;
  const cards = jevCards(ctx.store, (s) => {
    jev = s;
    ctx.changed();
  });
  const models = el("div", "ag-models");
  root.append(
    title("Model & kunci", "Model yang dipakai Jarwo sendiri, di luar login CLI: Jev untuk keputusan cepat, dan server model di loopback PC ini."),
    cards.el,
    title("Model lokal", "Server model yang menjawab di loopback PC ini."),
    models,
  );

  const drawModels = (list: LocalModel[]) => {
    models.replaceChildren(...list.map((m) => {
      const card = el("div", "ag-card ag-model");
      const words = el("div", "");
      words.append(el("b", "", m.name), el("small", "", m.url));
      card.append(words, pill(m.up ? "jalan" : "tidak jalan", m.up ? "ok" : "off"));
      return card;
    }));
    if (!list.length) models.append(el("p", "ag-none", "Belum ada server model lokal di port bawaan."));
  };

  return {
    el: root,
    enter() {
      cards.refresh();
      void ctx.store.backend.localModels().then(drawModels, () => drawModels([]));
    },
    word: () => jevWords(jev),
  };
}
