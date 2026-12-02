// Connector: where the agents' models come from. The CLIs that are logged
// in on this PC (Buddy never logs in for them) and model servers on its
// loopback. Keys stay with each CLI; nothing is entered here.
import { badge, el } from "./dom";
import type { AgentProfile, LocalModel } from "./model";
import type { View } from "./rail";
import type { Store } from "./store";
import { dot, pill, sideHead, sideRow, sideSection, tile, viewMain } from "./view-kit";

export function connectorView(store: Store, manageAgents: () => void): View {
  const side = el("div");
  const { root, body } = viewMain("Connector", "Login CLI di PC ini dan server model lokal");
  let models: LocalModel[] = [];
  let active = false;

  const loginTone = (a: AgentProfile) => (!a.enabled ? "off" : a.login.state === "ok" ? "ok" : a.login.state === "missing" ? "warn" : "info");
  const loginWord = (a: AgentProfile) => (!a.enabled ? "mati" : a.login.state === "ok" ? "aktif" : a.login.state === "missing" ? "belum login" : "tidak diperiksa");

  const draw = () => {
    if (!active) return;
    const agents = store.state.agents.filter((a) => a.found && !a.shell);
    const cli = el("div", "grid2");
    for (const a of agents) {
      const head = el("div", "tline");
      head.append(badge(a, true), el("span", "", [a.version && `v${a.version}`, a.runtime].filter((x) => x && x !== "—").join(" · ")));
      cli.append(tile(a.name, [head, el("p", "", a.login.label)], pill(loginWord(a), loginTone(a))));
    }
    if (!agents.length) cli.append(tile("Belum ada CLI", "Pasang dan login Claude Code, Codex, OpenCode atau Pi di PC ini, lalu pindai ulang."));
    const local = el("div", "grid2");
    for (const m of models) local.append(tile(m.name, `${m.url} · ${m.up ? "menjawab" : "tidak jalan"}`, pill(m.up ? "jalan" : "mati", m.up ? "ok" : "off")));
    const acts = el("div", "vacts");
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
    body.replaceChildren(el("h3", "vh3", "CLI yang login di PC"), cli, el("h3", "vh3", "Model lokal"), local, acts);

    side.replaceChildren(
      sideHead("Connector"),
      sideSection("CLI"),
      ...agents.map((a) => sideRow(a.name, dot(loginTone(a)))),
      sideSection("Model lokal"),
      ...models.map((m) => sideRow(m.name, dot(m.up ? "ok" : "off"))),
    );
  };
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
      void refreshModels();
    },
    leave() {
      active = false;
    },
  };
}
