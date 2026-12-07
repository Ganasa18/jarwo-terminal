// Starting sessions (Ctrl T) and finding one (Ctrl K). The list of agents
// is whatever the host scan found and the owner left on — not a fixed list.
import { ago } from "@shared/helpers/time";
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import { ICONS } from "@shared/ui/atoms/icon/icon";
import { STATE_WORD } from "../../model/state-text";
import type { AgentProfile, Workspace } from "@shared/api/types";
import type { Modal } from "@shared/ui/organisms/modal/modal";
import { openPalette, type PaletteItem } from "@shared/ui/organisms/command-palette/command-palette";
import type { Split, Store } from "@app/state/store";

interface NewSessionOptions {
  modal: Modal;
  store: Store;
  size: () => { cols: number; rows: number };
  /** "Bawa konteks": the agent is picked here, the handoff dialog does the rest. */
  carry: (agent: AgentProfile) => void;
  split?: Split;
  toast: (text: string) => void;
}

function startSession(o: NewSessionOptions, agent: AgentProfile, cwd: string, split?: Split): void {
  const { cols, rows } = o.size();
  void o.store.backend.spawn(agent.id, cwd, cols, rows).then(
    (s) => o.store.place(s, split),
    (e) => o.toast(`${agent.name} tidak bisa dijalankan: ${e}`),
  );
}

export function openNewSession(o: NewSessionOptions): void {
  const { store, split } = o;
  const focused = store.focused();
  let workspace: Workspace | undefined =
    store.state.workspaces.find((w) => focused?.cwd.toLowerCase().startsWith(w.path.toLowerCase())) ?? store.state.workspaces[0];
  let cwd = focused?.cwd ?? workspace?.path ?? "";
  let carryOn = false;

  const options = el("div", "opts");
  const folder = el("select", "opt sel-ws");
  folder.setAttribute("aria-label", "Folder sesi");
  const fillFolders = () => {
    const rows: [string, string][] = store.state.workspaces.map((w) => [w.path, w.name]);
    if (cwd && !rows.some(([p]) => p === cwd)) rows.unshift([cwd, cwd]);
    folder.replaceChildren(
      ...rows.map(([path, name]) => {
        const opt = el("option", "", name);
        opt.value = path;
        opt.title = path;
        opt.selected = path === cwd;
        return opt;
      }),
      Object.assign(el("option", "", "Pilih folder lain…"), { value: "__pick" }),
    );
  };
  fillFolders();
  folder.addEventListener("change", () => {
    if (folder.value !== "__pick") {
      cwd = folder.value;
      workspace = store.state.workspaces.find((w) => w.path === cwd);
      return;
    }
    void store.backend.pickFolder().then((list) => {
      if (list) {
        store.update((s) => (s.workspaces = list));
        cwd = list[list.length - 1]?.path ?? cwd;
      }
      fillFolders();
    });
  });
  const carryToggle = toggle("Bawa konteks sesi terpilih", false, !focused);
  carryToggle.title = focused ? `Mulai dari ringkasan + transkrip "${focused.title}"` : "";
  carryToggle.addEventListener("click", () => {
    carryOn = !carryOn;
    carryToggle.querySelector(".tg")!.classList.toggle("on", carryOn);
  });
  options.append(folder, carryToggle);

  const items = (): PaletteItem[] =>
    store.state.agents
      .filter((a) => a.found && a.enabled)
      .sort((a, b) => Number(a.kind === "generic" || !!a.shell) - Number(b.kind === "generic" || !!b.shell))
      .map((agent) => ({
        group: agent.kind === "known" && !agent.shell ? "Agen" : "Lainnya",
        match: `${agent.name} ${agent.version} ${agent.runtime}`,
        render: () => agentRow(agent),
        run: (alt) => (carryOn && !agent.shell ? o.carry(agent) : startSession(o, agent, cwd, split ?? (alt ? "right" : undefined))),
      }));

  openPalette(o.modal, {
    icon: ICONS.agents,
    placeholder: "Agen apa? (claude, codex, opencode…)",
    scope: workspace?.name,
    items,
    options,
    hints: split ? [["↑↓", "pilih"], ["↵", split === "right" ? "pane kanan" : "pane bawah"], ["Esc", "tutup"]] : [["↑↓", "pilih"], ["↵", "tab baru"], ["Ctrl ↵", "bagi kanan"], ["Esc", "tutup"]],
    note: store.state.agents.some((a) => a.found && a.enabled) ? "Login memakai akun host" : "Belum ada agen aktif — buka Agen di host",
  });
}

export function openFindSession(modal: Modal, store: Store): void {
  openPalette(modal, {
    icon: ICONS.search,
    placeholder: "Cari sesi (judul, proyek, agen)…",
    items: () =>
      store.state.sessions.map((s) => {
        const agent = store.agent(s.agent);
        return {
          group: s.workspace,
          match: `${s.title} ${s.workspace} ${s.branch} ${agent?.name ?? ""}`,
          render: () => [badge(agent), el("span", "", s.title), el("span", "m", `${s.branch || "—"} · ${STATE_WORD[s.state]}`), el("span", `rt st-${s.state}`, ago(s.last_ms))],
          run: () => store.focus(s.id),
        };
      }),
    hints: [["↑↓", "pilih"], ["↵", "buka"], ["Esc", "tutup"]],
    note: `${store.state.sessions.length} sesi`,
  });
}

function agentRow(agent: AgentProfile): HTMLElement[] {
  const name = el("span", "pn");
  name.append(el("b", "", agent.name));
  const meta = el("span", "m");
  meta.append(`${agent.version} · `);
  meta.append(el("span", agent.login.state === "missing" ? "lo" : agent.login.state === "ok" ? "li" : "", agent.login.state === "ok" ? `✓ ${agent.login.label}` : agent.login.label));
  return [badge(agent), name, meta, el("span", `rt${agent.nvm ? " nvm" : ""}`, agent.nvm ? `${agent.runtime} · nvm` : agent.runtime)];
}

function toggle(label: string, on: boolean, disabled: boolean): HTMLButtonElement {
  const b = el("button", "opt");
  b.type = "button";
  b.disabled = disabled;
  b.append(el("span", `tg${on ? " on" : ""}`), label);
  return b;
}
