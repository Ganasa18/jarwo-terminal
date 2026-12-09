// Setelan › CLI di PC: the CLIs the scan found (PATH, npm global, nvm, each CLI's
// own folder), their login and runtime, and which ones appear in Ctrl T.
// Anything else on PATH can be added by hand and runs as a plain terminal tab.
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import { pill, type Tone } from "@shared/ui/atoms/pill/pill";
import type { AgentProfile } from "@shared/api/types";
import type { AgentsCtx, PagePart } from "../context";

const COLUMNS = ["Agen", "Perintah", "Versi", "Runtime", "Login", "Pindah agen", "Di Ctrl T"];

/** How many of the CLIs (shells aside) are logged in, for the side list. */
export function cliCount(agents: AgentProfile[]): [string, Tone] {
  const clis = agents.filter((a) => a.found && !a.shell);
  const ok = clis.filter((a) => a.login.state === "ok").length;
  if (!clis.length) return ["belum ada", "off"];
  return [`${ok} dari ${clis.length} login`, ok === clis.length ? "ok" : "warn"];
}

export function cliList(ctx: AgentsCtx): PagePart {
  const { store } = ctx;
  const root = el("section", "ag-part");
  const when = el("span", "ag-when");
  const rescan = el("button", "btn");
  rescan.type = "button";
  const head = el("div", "ag-title");
  const words = el("div", "");
  words.append(el("b", "", "CLI di PC"), el("small", "", "Dipindai dari PATH, npm global, nvm dan folder bawaan tiap CLI. Login tetap milik tiap CLI; Jarwo tidak menyimpan kuncinya."));
  head.append(words, el("span", "ag-fill"), when, rescan);

  const table = el("div", "ag-table");
  table.setAttribute("role", "table");
  const add = el("form", "ag-add");
  const field = el("input", "vin");
  field.placeholder = "Tambah CLI lain: perintah atau path exe (mis. aider, C:\\tools\\amp.exe)";
  field.spellcheck = false;
  field.setAttribute("aria-label", "Tambah CLI lain");
  const addBtn = el("button", "btn", "Tambah");
  add.append(field, addBtn);
  const card = el("div", "ag-card");
  card.append(table, add);

  const legend = el("div", "ag-legend");
  const line = (b: string, rest: string) => {
    const s = el("span", "");
    s.append(el("b", "", b), rest);
    return s;
  };
  legend.append(
    line("Adapter dikenal", " — status bekerja/minta izin di sidebar, transkrip dibaca untuk pindah agen."),
    line("CLI umum", " — jalan sebagai tab terminal biasa; ringkasan pindah agen diambil dari isi layar."),
    line("Di Ctrl T", " — agen yang menyala muncul di Sesi baru. Pindai ulang otomatis saat Jarwo Terminal start."),
  );
  root.append(head, card, legend);

  const draw = () => {
    when.textContent = store.state.scannedAt ? `dipindai ${store.state.scannedAt}` : "";
    rescan.textContent = rescan.disabled ? "Memindai…" : "⟳ Pindai ulang";
    const cells: HTMLElement[] = COLUMNS.map((c) => el("span", "th", c));
    for (const agent of store.state.agents) cells.push(...row(agent));
    table.replaceChildren(...cells);
  };

  const row = (agent: AgentProfile): HTMLElement[] => {
    const off = agent.found ? "" : " dim";
    const cell = (cls: string, ...content: (Node | string)[]) => {
      const c = el("span", `td ${cls}${off}`);
      c.append(...content);
      return c;
    };
    const name = el("span", "nm-t");
    name.append(el("b", "", agent.name));
    if (!agent.found) name.append(el("small", "", "tidak ditemukan"));
    const [word, tone]: [string, Tone] = agent.login.state === "ok" ? ["aktif", "ok"] : agent.login.state === "missing" ? ["belum login", "warn"] : ["tidak diperiksa", "off"];
    const login = pill(word, tone);
    login.title = agent.login.label;
    const active = cell("sw");
    if (agent.found) {
      const t = el("button", `tg${agent.enabled ? " on" : ""}`);
      t.type = "button";
      t.setAttribute("role", "switch");
      t.setAttribute("aria-checked", String(agent.enabled));
      t.setAttribute("aria-label", `${agent.name} di Ctrl T`);
      t.addEventListener("click", () => {
        t.disabled = true;
        void store.backend.setAgentEnabled(agent.id, !agent.enabled).then((list) => store.update((s) => (s.agents = list)), () => (t.disabled = false));
      });
      active.append(t);
    }
    // Commands are often whole paths: cut with an ellipsis, the full one on hover.
    const command = el("span", "ell", agent.found ? agent.command : "—");
    command.title = agent.found ? agent.command : "";
    return [
      cell("nm", badge(agent, true), name),
      cell("mono", command),
      cell("mono", agent.version || "—"),
      cell("mu", agent.nvm ? `${agent.runtime} · nvm` : agent.runtime),
      cell("", agent.found ? login : "—"),
      cell("mu", !agent.found ? "—" : agent.kind === "known" ? "adapter dikenal" : "CLI umum"),
      active,
    ];
  };

  rescan.addEventListener("click", () => {
    rescan.disabled = true;
    draw();
    void store.backend.agents(true).then(
      (list) => store.update((s) => {
        s.agents = list;
        s.scannedAt = clock();
      }),
      () => undefined,
    ).finally(() => {
      rescan.disabled = false;
      draw();
    });
  });
  add.addEventListener("submit", (e) => {
    e.preventDefault();
    const command = field.value.trim();
    if (!command) return;
    addBtn.disabled = true;
    void store.backend.addAgent(command).then(
      (list) => {
        field.value = "";
        store.update((s) => (s.agents = list));
      },
      () => undefined,
    ).finally(() => (addBtn.disabled = false));
  });

  store.subscribe(() => {
    if (root.isConnected) draw();
  });
  return { el: root, enter: draw };
}

function clock(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}
