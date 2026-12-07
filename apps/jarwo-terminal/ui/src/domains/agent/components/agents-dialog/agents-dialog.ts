// "Agen di host": the CLIs the scan found on this PC, their login and
// runtime, and which ones appear in Ctrl T. Anything else on PATH can be
// added by hand and runs as a plain terminal tab.
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { AgentProfile } from "@shared/api/types";
import type { Modal } from "@shared/ui/organisms/modal/modal";
import type { Store } from "@app/state/store";

const COLUMNS = ["", "Agen", "Perintah", "Versi", "Runtime", "Login", "Pindah agen", "Aktif"];

/** "Agen di host" as a dialog of its own (Connector's Atur agen…). */
export function openAgents(modal: Modal, store: Store): void {
  const box = el("div", "dlg ad");
  const foot = el("div", "df");
  const close = el("button", "btn ghost", "Tutup");
  close.type = "button";
  close.addEventListener("click", () => modal.close());
  foot.append(el("span", "sp", AGENTS_HINT), close);
  box.append(...agentsPane(store), foot);
  modal.open(box);
}

export const AGENTS_HINT = "Agen yang aktif muncul di Sesi baru (Ctrl T). Pindai ulang otomatis saat Jarwo Terminal start.";

/** The scanned CLIs, a table and a field to add one: also the Setelan tab. */
export function agentsPane(store: Store): HTMLElement[] {
  const head = el("div", "dh");
  const titles = el("div", "");
  titles.append(el("b", "", "Agen CLI di host ini"), el("small", "", "Dipindai dari PATH, npm global, nvm, dan folder bawaan tiap CLI — login memakai akun host"));
  const scanned = el("span", "r");
  const rescan = el("button", "btn", "⟳ Pindai ulang");
  rescan.type = "button";
  head.append(icon(ICONS.agents, "icon big"), titles, scanned);
  const table = el("div", "at");
  table.setAttribute("role", "table");
  const add = el("form", "add");
  const field = el("input", "fld");
  field.placeholder = "Tambah CLI lain: perintah atau path exe (mis. aider, C:\\tools\\amp.exe)";
  field.spellcheck = false;
  const addBtn = el("button", "btn", "Tambah");
  add.append(field, addBtn);
  const legend = el("div", "legend");
  const known = el("span", "");
  known.append(el("b", "", "Adapter dikenal"), " — status bekerja/minta izin di sidebar & notch, transkrip dibaca untuk pindah agen.");
  const generic = el("span", "");
  generic.append(el("b", "", "CLI umum"), " — tetap jalan sebagai tab terminal biasa; ringkasan pindah agen diambil dari isi layar.");
  legend.append(known, generic);

  const draw = () => {
    scanned.replaceChildren(`dipindai ${store.state.scannedAt}`, rescan);
    const cells: HTMLElement[] = COLUMNS.map((c) => el("span", "th", c));
    for (const agent of store.state.agents) cells.push(...row(agent, store, draw));
    table.replaceChildren(...cells);
  };
  rescan.addEventListener("click", () => {
    rescan.disabled = true;
    rescan.textContent = "Memindai…";
    void store.backend.agents(true).then(
      (list) => {
        store.update((s) => {
          s.agents = list;
          s.scannedAt = clock();
        });
        rescan.disabled = false;
        rescan.textContent = "⟳ Pindai ulang";
        draw();
      },
      () => {
        rescan.disabled = false;
        rescan.textContent = "⟳ Pindai ulang";
      },
    );
  });
  add.addEventListener("submit", (e) => {
    e.preventDefault();
    const command = field.value.trim();
    if (!command) return;
    addBtn.disabled = true;
    void store.backend.addAgent(command).then(
      (list) => {
        store.update((s) => (s.agents = list));
        field.value = "";
        addBtn.disabled = false;
        draw();
      },
      () => (addBtn.disabled = false),
    );
  });

  draw();
  return [head, table, add, legend];
}

function clock(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function row(agent: AgentProfile, store: Store, redraw: () => void): HTMLElement[] {
  const off = agent.found ? "" : " dim";
  const cell = (cls: string, ...content: (Node | string)[]) => {
    const c = el("span", `td ${cls}${off}`);
    c.append(...content);
    return c;
  };
  const name = el("span", "");
  name.append(el("b", "", agent.name), el("small", "", !agent.found ? "tidak ditemukan" : agent.kind === "known" ? "adapter dikenal" : "CLI umum"));
  const login = agent.login.state === "ok" ? ["ok", `✓ ${agent.login.label}`] : agent.login.state === "missing" ? ["wa", agent.login.label] : ["mu", agent.login.label];
  const handoff = !agent.found ? ["mu", "—"] : agent.transcript ? ["ok", "✓ baca transkrip"] : ["mu", "dari isi layar"];
  const active = el("span", `td${off}`);
  if (agent.found) {
    const t = el("button", `tg${agent.enabled ? " on" : ""}`);
    t.type = "button";
    t.setAttribute("role", "switch");
    t.setAttribute("aria-checked", String(agent.enabled));
    t.setAttribute("aria-label", `${agent.name} ${agent.version} aktif`);
    t.addEventListener("click", () => {
      t.disabled = true;
      void store.backend.setAgentEnabled(agent.id, !agent.enabled).then((list) => {
        store.update((s) => (s.agents = list));
        redraw();
      });
    });
    active.append(t);
  }
  return [
    cell("bd", badge(agent)),
    cell("nm", name),
    cell("p", agent.found ? agent.command : "—"),
    cell("v", agent.version),
    cell(agent.nvm ? "tag ok" : "", agent.nvm ? `${agent.runtime} · nvm` : agent.runtime),
    cell(`tag ${login[0]}`, login[1]),
    cell(`tag ${handoff[0]}`, handoff[1]),
    active,
  ];
}
