// Connector: where the agents' models come from. The CLIs that are logged
// in on this PC (Buddy never logs in for them) and model servers on its
// loopback; their keys stay with each CLI. Jev is the one key entered here
// (domains/agent/components/connector/jev-card.ts), for the design agents' quick decisions.
import type { JevStatus } from "../../api";
import { jevCard, jevWords } from "./jev-card";
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import type { AgentProfile, LocalModel } from "@shared/api/types";
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { dot, pill } from "@shared/ui/atoms/pill/pill";
import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";

export function connectorView(store: Store, manageAgents: () => void): View {
  const side = el("div");
  const { root, body } = viewMain("Connector", "Login CLI di PC ini dan server model lokal");
  let models: LocalModel[] = [];
  let active = false;
  let jevStatus: JevStatus | null = null;
  const jev = jevCard(store, (s) => {
    jevStatus = s;
    drawSide();
  });
  // Made once: the Jev card keeps what is typed while the rest redraws.
  const cliBox = el("div", "grid2");
  const localBox = el("div", "grid2");
  const actsBox = el("div", "vacts");
  body.append(el("h3", "vh3", "CLI yang login di PC"), cliBox, el("h3", "vh3", "Keputusan cepat"), jev.el, el("h3", "vh3", "Model lokal"), localBox, actsBox);

  const loginTone = (a: AgentProfile) => (!a.enabled ? "off" : a.login.state === "ok" ? "ok" : a.login.state === "missing" ? "warn" : "info");
  const loginWord = (a: AgentProfile) => (!a.enabled ? "mati" : a.login.state === "ok" ? "aktif" : a.login.state === "missing" ? "belum login" : "tidak diperiksa");

  const draw = () => {
    if (!active) return;
    const agents = store.state.agents.filter((a) => a.found && !a.shell);
    const cli = cliBox;
    cli.replaceChildren();
    for (const a of agents) {
      const head = el("div", "tline");
      head.append(badge(a, true), el("span", "", [a.version && `v${a.version}`, a.runtime].filter((x) => x && x !== "—").join(" · ")));
      cli.append(tile(a.name, [head, el("p", "", a.login.label)], pill(loginWord(a), loginTone(a))));
    }
    if (!agents.length) cli.append(tile("Belum ada CLI", "Pasang dan login Claude Code, Codex, OpenCode atau Pi di PC ini, lalu pindai ulang."));
    const local = localBox;
    local.replaceChildren();
    for (const m of models) local.append(tile(m.name, `${m.url} · ${m.up ? "menjawab" : "tidak jalan"}`, pill(m.up ? "jalan" : "mati", m.up ? "ok" : "off")));
    const acts = actsBox;
    acts.replaceChildren();
    const rescan = el("button", "btn", "Pindai ulang");
    rescan.type = "button";
    rescan.addEventListener("click", () => {
      rescan.disabled = true;
      void store.backend.agents(true).then((list) => store.update((s) => (s.agents = list))).finally(() => (rescan.disabled = false));
      void refreshModels();
    });
    const manage = el("button", "btn ghost", "Atur agen…");
    manage.type = "button";
    manage.addEventListener("click", manageAgents);
    acts.append(rescan, manage);
    drawSide();
  };
  function drawSide(): void {
    if (!active) return;
    const agents = store.state.agents.filter((a) => a.found && !a.shell);
    const [jevWord, jevTone] = jevWords(jevStatus);
    const jevRow = sideRow("Jev", dot(jevTone), false, () => jev.el.scrollIntoView({ block: "start", behavior: "smooth" }));
    jevRow.title = `Jev · ${jevWord}`;
    side.replaceChildren(
      sideHead("Connector"),
      sideSection("CLI"),
      ...agents.map((a) => sideRow(a.name, dot(loginTone(a)))),
      sideSection("Keputusan cepat"),
      jevRow,
      sideSection("Model lokal"),
      ...models.map((m) => sideRow(m.name, dot(m.up ? "ok" : "off"))),
    );
  }
  const refreshModels = () => store.backend.localModels().then((m) => {
    models = m;
    draw();
  }, () => undefined);
  store.subscribe(draw);
  return {
    side,
    main: root,
    enter() {
      active = true;
      draw();
      jev.refresh();
      void refreshModels();
    },
    leave() {
      active = false;
    },
  };
}
