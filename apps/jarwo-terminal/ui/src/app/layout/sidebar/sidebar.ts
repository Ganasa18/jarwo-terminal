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

function readSet(key: string): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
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
  item(ICONS.search, "Cari sesi", actions.findSession);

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

  const folded = readSet(FOLDED);
  const prefix = store.state.sample ? "jarwo.sample." : "jarwo.sidebar.";
  const pins = readSet(prefix + "pins");
  const archived = readSet(prefix + "archived");
  const menu = el("div", "session-actions");
  menu.popover = "auto";
  document.body.append(menu);
  const toggle = (key: string, set: Set<string>, id: string) => {
    if (set.has(id)) set.delete(id);
    else set.add(id);
    try { localStorage.setItem(prefix + key, JSON.stringify([...set])); } catch { /* window only */ }
    menu.hidePopover();
    draw(store.state);
  };
  tree.addEventListener("contextmenu", e => {
    const row = (e.target as Element).closest<HTMLElement>("[data-session-drag]");
    const s = store.session(row?.dataset.sessionDrag ?? "");
    if (!row || !s) return;
    e.preventDefault();
    const action = (label: string, run: () => void) => {
      const b = el("button", "", label);
      b.onclick = run;
      menu.append(b);
    };
    menu.replaceChildren();
    action("Ganti nama", () => {
      const input = el("input");
      input.value = s.title;
      input.maxLength = 80;
      input.setAttribute("aria-label", "Nama sesi");
      menu.replaceChildren(input);
      const save = async () => {
        const title = input.value.trim();
        if (!title || input.disabled) return;
        input.disabled = true;
        try {
          await store.backend.rename(s.id, title);
          const updated = store.session(s.id);
          if (updated) store.upsert({ ...updated, title });
          if (input.isConnected) menu.hidePopover();
        } catch (error) {
          input.disabled = false;
          if (input.isConnected) menu.append(el("p", "", String(error)));
        }
      };
      action("Simpan", save);
      input.onkeydown = ev => { if (ev.key === "Enter" && !ev.isComposing) void save(); };
      input.select();
    });
    if (!archived.has(s.id)) action(pins.has(s.id) ? "Lepas sematan" : "Sematkan", () => toggle("pins", pins, s.id));
    if (!s.alive) action(archived.has(s.id) ? "Pulihkan" : "Arsipkan", () => toggle("archived", archived, s.id));
    menu.showPopover();
    menu.style.left = Math.max(0, Math.min(e.clientX || row.getBoundingClientRect().right, innerWidth - menu.offsetWidth)) + "px";
    menu.style.top = Math.max(0, Math.min(e.clientY || row.getBoundingClientRect().top, innerHeight - menu.offsetHeight)) + "px";
    menu.querySelector("button")?.focus();
  });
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
    const archive = state.sessions.filter(s => !s.alive && archived.has(s.id));
    const listed = state.sessions.filter(s => s.alive || !archived.has(s.id));
    const pinned = listed.filter(s => pins.has(s.id));
    if (pinned.length) {
      rows.push(el("strong", "sh", "Disematkan"));
      for (const s of pinned) rows.push(sessionRow(store, s, 1, s.id === state.focused, focus(s.id)));
    }
    for (const node of sessionTree(state.workspaces, listed.filter(s => !pins.has(s.id)), trees.of)) {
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
    if (archive.length) {
      const toggleArchive = el("button", "ni", "Arsip (" + archive.length + ")");
      toggleArchive.setAttribute("aria-expanded", String(folded.has("archive-open")));
      toggleArchive.onclick = () => fold("archive-open");
      rows.push(toggleArchive);
      if (folded.has("archive-open")) for (const s of archive) rows.push(sessionRow(store, s, 1, s.id === state.focused, focus(s.id)));
    }
    const active = document.activeElement;
    const id = active instanceof HTMLElement && tree.contains(active) ? active.dataset.sessionDrag : undefined;
    tree.replaceChildren(...rows);
    if (id) rows.find(row => row.dataset.sessionDrag === id)?.focus({ preventScroll: true });
  };
  // Times ("2m", "1j") age while nothing changes.
  window.setInterval(() => draw(store.state), 30_000);
  store.subscribe(draw);
  // A pull request opened or closed in a Git pane: the "#N" marks follow.
  window.addEventListener(PRS_CHANGED, () => draw(store.state));
}
