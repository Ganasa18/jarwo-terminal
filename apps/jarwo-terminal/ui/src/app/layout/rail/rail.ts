// The activity rail on the far left (Koma's ActivityBar, aula-id/koma,
// Apache-2.0): Sesi is the terminal itself; the other items swap the side
// list and the middle for their own view, and the sessions keep running.
// Git is not a view: it opens the focused session's Git pane beside it.
import type { ViewTabs } from "../view-tabs/view-tabs";
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import type { Requests } from "@domains/session";
import type { Store } from "../../state/store";
import { viewTabId, viewTabKey } from "../../state/view-id";

export interface View {
  side: HTMLElement;
  main: HTMLElement;
  enter(): void;
  leave(): void;
  pairedChats?(sessions: readonly string[]): void;
}

interface Item {
  key: string;
  label: string;
  d: string;
  /** An action rather than a view (RailActions[key]). */
  action?: "git";
}

const ITEMS: Item[] = [
  { key: "sesi", label: "Sesi", d: "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5" },
  { key: "kode", label: "Kode", d: "M8 6l-6 6 6 6|M16 6l6 6-6 6" },
  { key: "diagram", label: "Diagram", d: "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9" },
  { key: "desain", label: "Desain", d: "M4 4h16v16H4z|M4 9h16|M9 9v11" },
  { key: "spec", label: "Spec", d: "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7" },
  { key: "pipeline", label: "Pipeline", d: "M4 5h5v5H4z|M15 14h5v5h-5z|M6.5 10v6.5H15|M11 5h9|M17 2l3 3-3 3" },
  { key: "orkestrasi", label: "Orkestrasi", d: "M12 3v4|M12 17v4|M3 12h4|M17 12h4|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z|M5.6 5.6l2.1 2.1|M16.3 16.3l2.1 2.1" },
  { key: "qa", label: "QA", d: "M9 3h6|M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3|M7.5 14h9" },
  { key: "git", label: "Git", d: "M6 3v12|M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6z|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9", action: "git" },
  { key: "pemakaian", label: "Pemakaian", d: "M4 19h16|M7 16v-5|M12 16V7|M17 16v-8" },
  { key: "remote", label: "Remote", d: "M3 5h18v11H3z|M8 20h8|M12 16v4" },
];

const BELL = "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z|M10 21h4";
const GEAR = "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z";
const VIEW_KEY = "jarwo.terminal.view";
const SIDE_KEY = "jarwo.terminal.side-hidden";
const PANEL = "M4 4h16v16H4z|M9 4v16";

/** The gear at the bottom: Setelan, a view like the items above. */
const SETTINGS = "setelan";

/** The rail's items' names, by key (app/layout/view-tabs/view-tabs.ts labels its tabs with them). */
export function railLabels(): Record<string, string> {
  return { ...Object.fromEntries(ITEMS.filter((i) => !i.action).map((i) => [i.key, i.label])), [SETTINGS]: "Setelan" };
}

interface RailActions {
  /** One row of tabs for sessions and views (app/layout/view-tabs/view-tabs.ts). */
  tabs: ViewTabs;
  /** Bell: bring the first session waiting for the owner forward. */
  waiting(): void;
  /** Git: the focused session's folder in a Git pane (Ctrl+Shift+G). */
  git(): void;
}

/** The rail, once it is there. */
export interface Rail {
  /** Shows a view ("sesi" for the sessions). */
  show(key: string): void;
  toggleSide(): void;
  /** A plugin's panel: a view of its own, under the window's. */
  add(key: string, label: string, picture: SVGElement, view: View): void;
  remove(key: string): void;
}

export function initRail(root: HTMLElement, store: Store, requests: Requests, views: Record<string, View>, actions: RailActions): Rail {
  const win = root.closest<HTMLElement>(".win")!;
  const side = document.getElementById("side")!;
  const buttons = new Map<string, HTMLButtonElement>();
  let current = "sesi";
  let shownSide: HTMLElement | null = null;
  // The side column folds away (like VS Code): the active item clicked again,
  // the panel button, or Ctrl+Shift+B. Another item opens it again.
  let hidden = false;
  const panel = el("button", "ri sp");
  panel.type = "button";
  panel.append(icon(PANEL));
  const setSide = (hide: boolean) => {
    hidden = hide;
    win.classList.toggle("side-hidden", hide);
    panel.classList.toggle("on", !hide);
    panel.title = `${hide ? "Tampilkan" : "Sembunyikan"} panel samping (Ctrl+Shift+B)`;
    panel.setAttribute("aria-label", panel.title);
    try {
      localStorage.setItem(SIDE_KEY, hide ? "1" : "0");
    } catch {
      // Only the choice is lost.
    }
  };
  panel.addEventListener("click", () => setSide(!hidden));
  document.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || !e.shiftKey || e.altKey || e.key.toLowerCase() !== "b") return;
    e.preventDefault();
    e.stopPropagation();
    setSide(!hidden);
  }, true);

  /** The view of last time, until a plugin brings it or another is chosen. */
  let awaited = "";
  const show = (key: string) => {
    awaited = "";
    if (views[key]) return store.focus(viewTabId(key));
    if (key !== "sesi" || current === key) return;
    const session = store.focused() ?? store.state.sessions.find((s) => store.groupOf(s.id)) ?? store.state.sessions[0];
    if (session) store.focus(session.id);
    else {
      store.update((state) => {
        state.focused = "";
        const group = state.groups.find((g) => !g.slot);
        if (group) group.active = "";
      });
    }
  };

  function reflectFocus(): void {
    const selected = viewTabKey(store.state.focused);
    const view = views[selected];
    current = view ? selected : "sesi";
    for (const [key, button] of buttons) {
      button.classList.toggle("on", key === current);
      button.setAttribute("aria-pressed", String(key === current));
    }
    const next = view?.side ?? null;
    if (shownSide !== next) {
      shownSide?.remove();
      shownSide = next;
      if (next) {
        next.classList.add("vside");
        side.append(next);
      }
    }
    if (view) win.dataset.view = current;
    else delete win.dataset.view;
    try {
      localStorage.setItem(VIEW_KEY, current);
    } catch {
      // Only the choice is lost.
    }
  }

  const open = (key: string) => () => {
    if (key === current) return setSide(!hidden);
    if (hidden) setSide(false);
    show(key);
  };
  for (const item of ITEMS) {
    const b = el("button", "ri");
    b.type = "button";
    b.title = item.action ? "Git — pane Git sesi ini, di sampingnya (Ctrl+Shift+G)" : item.label;
    b.setAttribute("aria-label", b.title);
    b.append(icon(item.d));
    if (!["sesi", "git", "kode", "remote"].includes(item.key)) b.classList.add("secondary");
    if (item.action) b.addEventListener("click", () => actions[item.action!]());
    else b.addEventListener("click", open(item.key));
    buttons.set(item.key, b);
    root.append(b);
  }
  const sesi = buttons.get("sesi")!;
  sesi.append(el("i", "dot"));

  const bell = el("button", "ri");
  bell.type = "button";
  bell.append(icon(BELL), el("i", "n"));
  bell.addEventListener("click", () => {
    show("sesi");
    actions.waiting();
  });
  const gear = el("button", "ri");
  gear.type = "button";
  gear.title = "Setelan";
  gear.setAttribute("aria-label", gear.title);
  gear.append(icon(GEAR));
  gear.addEventListener("click", open(SETTINGS));
  buttons.set(SETTINGS, gear);
  root.append(panel, bell, gear);

  // The bell counts sessions waiting for the owner; Sesi's dot: something runs.
  const badge = () => {
    const live = store.state.sessions.filter((s) => s.alive);
    const waiting = new Set([...live.filter((s) => s.state === "ask").map((s) => s.id), ...live.filter((s) => requests.of(s.id)).map((s) => s.id)]).size;
    const n = bell.querySelector<HTMLElement>(".n")!;
    n.textContent = waiting ? String(waiting) : "";
    n.hidden = !waiting;
    bell.title = waiting ? `${waiting} sesi menunggu jawabanmu` : "Tidak ada yang menunggu";
    bell.setAttribute("aria-label", bell.title);
    sesi.querySelector<HTMLElement>(".dot")!.hidden = !live.some((s) => s.state === "busy");
  };
  store.subscribe(badge);
  requests.subscribe(badge);

  let saved = "sesi";
  try {
    saved = localStorage.getItem(VIEW_KEY) ?? "sesi";
  } catch {
    // Sesi.
  }
  actions.tabs.register(views);
  const savedFocus = viewTabKey(store.state.focused) || saved;
  if (views[savedFocus]) show(savedFocus);
  else if (savedFocus !== "sesi") awaited = savedFocus;
  store.subscribe(reflectFocus);
  try {
    setSide(localStorage.getItem(SIDE_KEY) === "1");
  } catch {
    setSide(false);
  }
  return {
    show,
    toggleSide: () => setSide(!hidden),
    add(key, label, picture, view) {
      views[key] = view;
      actions.tabs.register({ [key]: view }, { [key]: label });
      const b = el("button", "ri no-i18n");
      b.type = "button";
      b.title = label;
      b.setAttribute("aria-label", label);
      b.append(picture);
      b.addEventListener("click", open(key));
      buttons.set(key, b);
      panel.before(b);
      if (key === awaited) show(key);
      else reflectFocus();
    },
    remove(key) {
      if (current === key) awaited = key;
      delete views[key];
      buttons.get(key)?.remove();
      buttons.delete(key);
      actions.tabs.forget(key);
    },
  };
}
