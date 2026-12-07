// Left column: actions, then one tree — workspace › repo (a parent folder's)
// or branch › sessions (domains/workspace/model/session-tree.ts). A session
// in a parent folder itself works across its repos. Running sessions first;
// ended ones stay listed for "Lanjutkan" until removed. Folded nodes are
// remembered.
import { kbd } from "@shared/ui/atoms/kbd/kbd";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import { PRS_CHANGED, sessionTree, useWorktrees } from "@domains/workspace";
import type { TerminalState, Worktree } from "@shared/api/types";
import type { Store } from "../../state/store";
import { childRow, sessionRow, workspaceRow } from "./tree-rows";

interface SidebarActions {
  newSession(): void;
  findSession(): void;
  /** "+": the folder dialog (a folder of several repos asks how to add it). */
  addFolder(): void;
  focusTerminal(): void;
  /** A worktree's row: review it, then merge, open a PR or throw it away. */
  worktree(wt: Worktree): void;
}

const FOLDED = "jarwo.sidebar.folded";

function readFolded(): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(FOLDED) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((k) => typeof k === "string") : []);
  } catch {
    return new Set();
  }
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
  item(ICONS.search, "Cari sesi", actions.findSession, kbd("Ctrl K"));

  const head = el("div", "sh");
  const add = el("button", "sh-btn", "+");
  add.type = "button";
  add.title = "Tambah folder proyek (atau folder berisi beberapa repo)";
  add.addEventListener("click", actions.addFolder);
  const count = el("span", "n");
  head.append(el("span", "", "Workspace"), count, add);
  const tree = el("div", "tree");
  tree.setAttribute("role", "tree");
  root.append(nav, head, tree);

  const folded = readFolded();
  const fold = (key: string) => {
    if (folded.has(key)) folded.delete(key);
    else folded.add(key);
    try {
      localStorage.setItem(FOLDED, JSON.stringify([...folded]));
    } catch {
      // Only the folding is lost.
    }
    draw(store.state);
  };

  // Each workspace's worktrees, under it as branches.
  const trees = useWorktrees(store.backend, () => store.state.workspaces.filter((w) => !w.repos?.length).map((w) => w.path), () => draw(store.state));
  const draw = (state: TerminalState) => {
    const running = state.sessions.filter((s) => s.alive).length;
    count.textContent = running ? `${running} sesi jalan` : "";
    count.hidden = !running;
    const focus = (id: string) => () => {
      store.focus(id);
      actions.focusTerminal();
    };
    const rows: HTMLElement[] = [];
    for (const node of sessionTree(state.workspaces, state.sessions, trees.of)) {
      const open = !folded.has(node.key);
      const ws = node.ws;
      rows.push(workspaceRow(ws, open, () => fold(node.key), ws ? () => void store.backend.removeWorkspace(ws.path).then((list) => store.update((s) => (s.workspaces = list))) : null));
      if (!open) continue;
      for (const s of node.sessions) rows.push(sessionRow(store, s, 1, s.id === state.focused, focus(s.id)));
      for (const c of node.children) {
        const childOpen = !folded.has(c.key);
        rows.push(childRow(c, childOpen, () => fold(c.key), () => c.worktree && actions.worktree(c.worktree)));
        if (childOpen) for (const s of c.sessions) rows.push(sessionRow(store, s, 2, s.id === state.focused, focus(s.id)));
      }
    }
    if (!state.workspaces.length && !state.sessions.length) rows.push(el("p", "none", "Belum ada workspace. Klik + untuk menambah folder proyek."));
    tree.replaceChildren(...rows);
  };
  // Times ("2m", "1j") age while nothing changes.
  window.setInterval(() => draw(store.state), 30_000);
  store.subscribe(draw);
  // A pull request opened or closed in a Git pane: the "#N" marks follow.
  window.addEventListener(PRS_CHANGED, () => draw(store.state));
}
