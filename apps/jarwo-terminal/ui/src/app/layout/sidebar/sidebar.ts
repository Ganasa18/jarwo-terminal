// Left column: actions, workspaces and the sessions as cards (status,
// project/branch, the chain of agents the work went through). Running
// sessions first; ended ones stay listed for "Lanjutkan" until removed.
import { ago } from "@shared/helpers/time";
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import { kbd } from "@shared/ui/atoms/kbd/kbd";
import { stateText } from "@domains/session";
import { t } from "@shared/i18n/index";
import type { Session, TerminalState } from "@shared/api/types";
import type { Store } from "../../state/store";

interface SidebarActions {
  newSession(): void;
  agents(): void;
  findSession(): void;
  remote(): void;
  toast(text: string): void;
  focusTerminal(): void;
}

export function initSidebar(root: HTMLElement, store: Store, actions: SidebarActions): void {
  const nav = el("nav", "nav");
  const item = (d: string, label: string, run: () => void, trail?: HTMLElement) => {
    const b = el("button", "ni");
    b.type = "button";
    b.append(icon(d), el("span", "", label));
    if (trail) b.append(trail);
    b.addEventListener("click", run);
    nav.append(b);
    return b;
  };
  item(ICONS.plus, "Sesi baru", actions.newSession, kbd("Ctrl T")).classList.add("strong");
  item(ICONS.agents, "Agen di host", actions.agents);
  item(ICONS.search, "Cari sesi", actions.findSession, kbd("Ctrl K"));
  const remote = item(ICONS.phone, "Remote HP", actions.remote, el("span", "later", "Tailscale"));
  remote.title = "Pantau dan kendalikan sesi dari HP lewat Tailscale";

  const workspaces = el("div", "ws");
  const runningHead = el("div", "sh");
  const list = el("div", "cards");
  root.append(nav, workspaces, runningHead, list);

  // Times ("2m", "1j") age while nothing changes.
  window.setInterval(() => draw(store.state), 30_000);
  const draw = (state: TerminalState) => {
    renderWorkspaces(workspaces, store, actions);
    const running = state.sessions.filter((s) => s.alive).length;
    runningHead.replaceChildren(icon(ICONS.clock, "icon run-ico"), el("span", "", "Sesi"), el("span", "n", `${running} jalan`));
    const ordered = [...state.sessions].sort((a, b) => Number(b.alive) - Number(a.alive) || b.last_ms - a.last_ms);
    list.replaceChildren(...ordered.map((s) => card(s, state, store, actions.focusTerminal)));
    if (!ordered.length) list.append(el("p", "none", "Belum ada sesi. Ctrl T untuk mulai."));
  };
  store.subscribe(draw);
}

function renderWorkspaces(root: HTMLElement, store: Store, actions: SidebarActions): void {
  const head = el("div", "sh", "Workspace");
  const add = el("button", "sh-btn", "+");
  add.type = "button";
  add.title = "Tambah folder proyek";
  add.addEventListener("click", () =>
    void store.backend.pickFolder().then(
      (list) => list && store.update((s) => (s.workspaces = list)),
      (e) => actions.toast(String(e)),
    ),
  );
  head.append(add);
  root.replaceChildren(
    head,
    ...store.state.workspaces.map((w) => {
      const row = el("div", "pinned");
      row.title = w.path;
      const remove = el("button", "rm", "✕");
      remove.type = "button";
      remove.title = "Lepas dari daftar (folder tidak dihapus)";
      remove.addEventListener("click", () => void store.backend.removeWorkspace(w.path).then((list) => store.update((s) => (s.workspaces = list))));
      row.append(el("span", "st done"), el("b", "", w.name));
      if (w.branch) row.append(el("span", "chip", w.branch));
      row.append(remove);
      return row;
    }),
  );
}

function card(session: Session, state: TerminalState, store: Store, focusTerminal: () => void): HTMLElement {
  const c = el("div", `wc${session.id === state.focused ? " on" : ""}${session.alive ? "" : " ended"}`);
  c.tabIndex = 0;
  c.setAttribute("role", "button");
  const title = el("span", "t");
  title.append(el("span", `st ${session.state}`), el("span", "tt", session.title));
  const where = el("span", "m");
  where.append(el("span", "repo", session.workspace));
  if (session.branch) where.append(el("span", "no-i18n", session.branch));
  const what = el("span", "m");
  what.append(el("span", session.state, stateText(session.state, session.detail)), el("span", "ago", ago(session.last_ms)));
  const agents = el("span", "agents");
  session.chain.forEach((id, i) => {
    if (i) agents.append(el("span", "arrow", "›"));
    agents.append(badge(store.agent(id), true));
  });
  agents.title = session.chain.length > 1 ? "Konteks dioper antar agen (paling kanan = sekarang)" : "";

  const act = el("button", "card-act", session.alive ? "■" : "✕");
  act.type = "button";
  act.title = session.alive ? "Hentikan sesi" : "Hapus dari daftar";
  act.addEventListener("click", (e) => {
    e.stopPropagation();
    if (session.alive) {
      if (window.confirm(t(`Hentikan "${session.title}"? Prosesnya diakhiri; bisa dilanjutkan lagi nanti.`))) void store.backend.stop(session.id);
    } else {
      void store.backend.forget(session.id).then(() => store.removed(session.id));
    }
  });
  c.append(title, where, what, agents, act);
  const open = () => {
    store.focus(session.id);
    focusTerminal();
  };
  c.addEventListener("click", open);
  c.addEventListener("keydown", (e) => e.key === "Enter" && open());
  return c;
}
