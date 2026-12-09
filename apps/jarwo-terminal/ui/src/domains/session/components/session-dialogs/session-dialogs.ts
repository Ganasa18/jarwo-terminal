// Starting sessions (Ctrl T) and finding one (Ctrl K). The list of agents
// is whatever the host scan found and the owner left on — not a fixed list.
// In a parent folder the session works across all its repos, or in one of
// them ("Bekerja di"); a repo can still get its own worktree.
import { ago } from "@shared/helpers/time";
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import { ICONS } from "@shared/ui/atoms/icon/icon";
import { STATE_WORD } from "../../model/state-text";
import { olderCopies } from "../../model/agent-copies";
import type { AgentProfile, Workspace } from "@shared/api/types";
import type { Modal } from "@shared/ui/organisms/modal/modal";
import { openPalette, type PaletteItem } from "@shared/ui/organisms/command-palette/command-palette";
import type { Split, Store } from "@app/state/store";
import { addFolder } from "@domains/workspace/components/add-folder";
import { placePicker } from "@domains/workspace/components/worktrees";

interface NewSessionOptions {
  modal: Modal;
  store: Store;
  size: () => { cols: number; rows: number };
  /** "Bawa konteks": the agent is picked here, the handoff dialog does the rest. */
  carry: (agent: AgentProfile) => void;
  split?: Split;
  toast: (text: string) => void;
}

/** In the folder, or first a worktree made for it ("Tempat kerja"). */
function startSession(o: NewSessionOptions, agent: AgentProfile, where: Promise<string>, split?: Split): void {
  const { cols, rows } = o.size();
  void where.then(
    (cwd) => o.store.backend.spawn(agent.id, cwd, cols, rows).then(
      (s) => o.store.place(s, split),
      (e) => o.toast(`${agent.name} tidak bisa dijalankan: ${e}`),
    ),
    (e) => o.toast(`Worktree tidak bisa dibuat: ${String(e).replace(/^Error: /, "")}`),
  );
}

export function openNewSession(o: NewSessionOptions): void {
  const { store, split } = o;
  const focused = store.focused();
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const holds = (dir: string, path: string) => norm(path) === norm(dir) || norm(path).startsWith(`${norm(dir)}/`);
  let workspace: Workspace | undefined = store.state.workspaces.find((w) => focused && holds(w.path, focused.cwd)) ?? store.state.workspaces[0];
  let cwd = focused?.cwd ?? workspace?.path ?? "";
  let carryOn = false;
  /** Where worktrees are offered: a plain workspace, or the repo picked in a parent folder ("" for all repos). */
  const placeRoot = () => (!workspace ? "" : workspace.repos?.length ? workspace.repos.find((r) => holds(r.path, cwd))?.path ?? "" : workspace.path);

  const options = el("div", "opts");
  const folder = el("select", "opt sel-ws");
  folder.setAttribute("aria-label", "Folder sesi");
  const fillFolders = () => {
    const rows: [string, string][] = store.state.workspaces.map((w) => [w.path, w.repos?.length ? `${w.name} · ${w.repos.length} repo` : w.name]);
    if (cwd && !store.state.workspaces.some((w) => holds(w.path, cwd))) rows.unshift([cwd, cwd]);
    folder.replaceChildren(
      ...rows.map(([path, name]) => {
        const opt = el("option", "", name);
        opt.value = path;
        opt.title = path;
        opt.selected = path === (workspace && holds(workspace.path, cwd) ? workspace.path : cwd);
        return opt;
      }),
      Object.assign(el("option", "", "Pilih folder lain…"), { value: "__pick" }),
    );
  };
  fillFolders();
  // Isolated worktrees are offered for a listed workspace (a repo).
  const place = placePicker(store, placeRoot(), o.toast);
  // A parent folder: all its repos, or one of them.
  const repos = el("div", "np-repos");
  const drawRepos = () => {
    const list = workspace?.repos ?? [];
    repos.hidden = !list.length;
    if (!list.length) return void repos.replaceChildren();
    const pick = (path: string, label: string, note: string, all = false) => {
      const b = el("button", `np-repo${norm(cwd) === norm(path) ? " on" : ""}`);
      b.type = "button";
      b.title = path;
      b.append(el("span", `radio${norm(cwd) === norm(path) ? " on" : ""}`), el("b", all ? "" : "no-i18n", label), el("small", "no-i18n", note));
      b.addEventListener("click", () => {
        cwd = path;
        place.setRoot(placeRoot());
        drawRepos();
      });
      return b;
    };
    repos.replaceChildren(el("span", "np-label", "Bekerja di"), pick(workspace!.path, "Semua repo", list.map((r) => r.name).join(", "), true), ...list.map((r) => pick(r.path, r.name, r.branch)));
  };
  drawRepos();
  folder.addEventListener("change", () => {
    if (folder.value !== "__pick") {
      cwd = folder.value;
      workspace = store.state.workspaces.find((w) => w.path === cwd);
      place.setRoot(placeRoot());
      drawRepos();
      return;
    }
    // The folder dialog (a folder of several repos asks how to add it), then this dialog again.
    void addFolder(o.modal, store, o.toast).then((list) => list && openNewSession(o));
  });
  const carryToggle = toggle("Bawa konteks sesi terpilih", false, !focused);
  carryToggle.title = focused ? `Mulai dari ringkasan + transkrip "${focused.title}"` : "";
  carryToggle.addEventListener("click", () => {
    carryOn = !carryOn;
    carryToggle.querySelector(".tg")!.classList.toggle("on", carryOn);
  });
  options.append(folder, carryToggle);
  const extra = el("div", "new-opts");
  extra.append(options, repos, place.el);

  // The same CLI in an older Node version: marked "lama", listed last.
  const older = olderCopies(store.state.agents);
  const items = (): PaletteItem[] =>
    store.state.agents
      .filter((a) => a.found && a.enabled)
      .sort((a, b) => Number(a.kind === "generic" || !!a.shell) - Number(b.kind === "generic" || !!b.shell) || Number(older.has(a.id)) - Number(older.has(b.id)))
      .map((agent) => ({
        group: agent.kind === "known" && !agent.shell ? "Agen" : "Lainnya",
        match: `${agent.name} ${agent.version} ${agent.runtime}`,
        render: () => agentRow(agent, older.has(agent.id)),
        run: (alt) => (carryOn && !agent.shell ? o.carry(agent) : startSession(o, agent, placeRoot() && norm(cwd) === norm(placeRoot()) ? place.resolve(agent.name) : Promise.resolve(cwd), split ?? (alt ? "right" : undefined))),
      }));

  openPalette(o.modal, {
    icon: ICONS.agents,
    placeholder: "Agen apa? (claude, codex, opencode…)",
    scope: workspace?.name,
    items,
    options: extra,
    hints: split ? [["↑↓", "pilih"], ["↵", split === "right" ? "pane kanan" : "pane bawah"], ["Esc", "tutup"]] : [["↑↓", "pilih"], ["↵", "tab baru"], ["Ctrl ↵", "bagi kanan"], ["Esc", "tutup"]],
    note: store.state.agents.some((a) => a.found && a.enabled) ? "Login memakai akun host" : "Belum ada agen aktif — buka Setelan → CLI di PC",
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

function agentRow(agent: AgentProfile, old = false): HTMLElement[] {
  const name = el("span", "pn");
  name.append(el("b", "", agent.name));
  if (old) {
    const tag = el("span", "old-copy", "lama");
    tag.title = "Ada versi lebih baru dari CLI ini di versi Node lain";
    name.append(tag);
  }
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
