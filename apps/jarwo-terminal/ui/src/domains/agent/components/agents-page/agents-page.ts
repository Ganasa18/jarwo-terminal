// Agen: everything about the agents on this PC in one page, two parts.
// CLI di PC: the scanned CLIs, their login, and which appear in Ctrl T.
// Model & kunci: Jev (address, key, whether design agents use it, a daily
// cap) and the local model servers. Sub-agents are not here: each session's
// Aktivitas card shows them.
import { el } from "@shared/helpers/dom";
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { dot, type Tone } from "@shared/ui/atoms/pill/pill";
import { sideHead, sideRow } from "@shared/ui/molecules/side-list/side-list";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import type { AgentsCtx, Part } from "./context";
import { cliCount, cliList } from "./parts/cli-list";
import { modelKeys } from "./parts/model-keys";

const PART_KEY = "jarwo.terminal.agents-part";

/** The right of a side row: a dot, then the state (its own node, so it is translated on its own). */
function trail([word, tone]: [string, Tone], prefix = ""): HTMLElement {
  const r = el("span", "r");
  r.append(dot(tone));
  if (prefix) r.append(`${prefix} `);
  r.append(el("span", "", word));
  return r;
}

export function agentsPage(store: Store): View {
  const side = el("div");
  const { root, body } = viewMain("Agen", "CLI di PC ini dan kunci model yang dipakai Jarwo");
  let part: Part = localStorage.getItem(PART_KEY) === "keys" ? "keys" : "cli";
  let active = false;

  const drawSide = () => {
    if (!active) return;
    const pick = (to: Part) => () => {
      part = to;
      localStorage.setItem(PART_KEY, to);
      show();
    };
    side.replaceChildren(
      sideHead("Agen"),
      sideRow("CLI di PC", trail(cliCount(store.state.agents)), part === "cli", pick("cli")),
      sideRow("Model & kunci", trail(keys.word(), "Jev"), part === "keys", pick("keys")),
    );
  };
  const ctx: AgentsCtx = { store, changed: drawSide };
  const cli = cliList(ctx);
  const keys = modelKeys(ctx);

  const show = () => {
    const shown = part === "cli" ? cli : keys;
    body.replaceChildren(shown.el);
    body.classList.add("ag-body");
    shown.enter();
    drawSide();
  };
  store.subscribe(drawSide);

  return {
    side,
    main: root,
    enter() {
      active = true;
      // Both parts feed the side list: the CLI count and Jev's state.
      if (part === "cli") keys.enter();
      show();
    },
    leave() {
      active = false;
    },
  };
}
