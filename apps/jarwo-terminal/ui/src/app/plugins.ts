// What plugins add to the window itself: their panels on the rail, their
// items in the status bar, their commands (Ctrl+Shift+P and their own
// shortcuts), and what their code asks the window to do.
import { compileScripts, contributions, frameWorkspace, keyOf, loadPluginContent, pluginIcon, startFrames, statusChanged, type Panel, type PluginCommand, type StatusItem } from "@domains/plugin";
import { iconOf } from "@domains/plugin/components/plugin-icon";
import { panelView, type PanelView } from "@domains/plugin/components/plugin-panel";
import { el } from "@shared/helpers/dom";
import { errorMessage } from "@shared/helpers/error";
import { t } from "@shared/i18n";
import { openPalette } from "@shared/ui/organisms/command-palette/command-palette";
import type { Modal } from "@shared/ui/organisms/modal/modal";
import { toast } from "@shared/ui/organisms/toast/toast";
import type { Rail } from "./layout/rail/rail";
import type { Store } from "./state/store";

interface Window {
  store: Store;
  modal: Modal;
  rail: Rail;
  /** Opens a session in Sesi. */
  session(id: string): void;
  /** Opens a workspace's file in Kode, or the workspace itself ("" ). */
  code(workspace: string, path: string): void;
  git(): void;
  /** Setelan › Plugin. */
  manage(): void;
}

/** A panel's key among the rail's views. */
export const PANEL = "plugin:";

const norm = (p: string): string => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** The workspace the focused session works in, as the plugins know it. */
export function workspaceOf(store: Store, cwd: string | undefined): string | null {
  if (!cwd) return store.state.workspaces[0]?.path ?? null;
  const all = store.state.workspaces.flatMap((w) => [w.path, ...(w.repos ?? []).map((r) => r.path)]);
  const at = norm(cwd);
  const within = all.filter((p) => at === norm(p) || at.startsWith(`${norm(p)}/`));
  return within.sort((a, b) => b.length - a.length)[0] ?? cwd;
}

export function startPlugins(w: Window) {
  const { store } = w;
  const { backend } = store;
  startFrames(backend);
  compileScripts(backend);

  // ── Where the window is ──
  const follow = (): void => {
    const path = workspaceOf(store, store.focused()?.cwd);
    if (path === frameWorkspace.value.path) return;
    frameWorkspace.set({ path });
    void backend.pluginFocus(path).catch(() => {});
  };
  store.subscribe(follow);

  // ── Orca's built-in actions that have a counterpart here ──
  function action(name: string): void {
    if (name === "sidebar.left.toggle") w.rail.toggleSide();
    else if (name === "workspace.openBoard" || name === "view.tasks") w.rail.show("pipeline");
    else if (name.startsWith("sidebar.sourceControl")) w.git();
    else if (name.startsWith("sidebar.checks")) w.rail.show("qa");
    else if (/^sidebar\.(right|explorer|search)/.test(name)) w.rail.show("kode");
    else toast(`${t("Jarwo tidak punya perintah ini:")} ${name}`);
  }

  async function run(c: PluginCommand): Promise<void> {
    if (c.needsWorkspace && !frameWorkspace.value.path) return toast("Buka workspace dulu.");
    if (c.action) return action(c.action);
    try {
      const answer = await backend.pluginCommand(c.plugin, c.id, null);
      if (!answer.ok) toast(`${c.pluginName}: ${answer.error.message}`);
    } catch (e) {
      toast(`${c.pluginName}: ${errorMessage(e)}`);
    }
  }

  // ── The panels on the rail ──
  const views = new Map<string, { view: PanelView; made: string }>();
  let drawn = "";
  const panels = (): void => {
    const list = contributions.value.panels;
    const made = (p: Panel): string => JSON.stringify([p, contributions.value.versions[p.plugin]]);
    const now = list.map(made).join();
    if (now === drawn) return;
    drawn = now;
    const wanted = new Map(list.map((p) => [PANEL + p.key, p]));
    for (const [key, v] of views) {
      const p = wanted.get(key);
      if (p && made(p) === v.made) continue;
      w.rail.remove(key);
      v.view.dispose();
      views.delete(key);
    }
    for (const [key, p] of wanted) {
      if (views.has(key)) continue;
      const view = panelView(backend, p, { show: (k) => w.rail.show(PANEL + k), manage: w.manage });
      views.set(key, { view, made: made(p) });
      w.rail.add(key, p.title, iconOf(p.icon), view);
    }
  };
  contributions.subscribe(panels);

  // ── What their code asks for ──
  backend.onPlugin("plugin-status", (e) => statusChanged(e.item, e.now));
  backend.onPlugin("plugin-do", ({ name, method, params }) => {
    const workspace = String(params.workspaceId ?? "");
    if (method === "notifications.show") toast(`${name}: ${String(params.title)}${params.body ? ` — ${String(params.body)}` : ""}`);
    else if (method === "commands.run") action(String(params.action));
    else if (method === "terminal.focus") w.session(String(params.terminalId));
    else if (method === "editor.open") w.code(workspace, String(params.path));
    else if (method === "workspace.open") {
      const running = store.state.sessions.find((s) => s.alive && workspaceOf(store, s.cwd) === workspace);
      if (running) w.session(running.id);
      else w.code(workspace, "");
    }
  });

  return {
    /** The shortcut of a plugin's command, run. */
    key(e: KeyboardEvent): boolean {
      const pressed = keyOf(e);
      const c = contributions.value.commands.find((x) => x.shortcut === pressed);
      if (c) void run(c);
      return !!c;
    },
    /** Ctrl+Shift+P. */
    palette(): void {
      const { commands } = contributions.value;
      openPalette(w.modal, {
        icon: pluginIcon("puzzle").d,
        placeholder: "Cari perintah plugin…",
        items: () =>
          commands.map((c) => ({
            group: c.pluginName,
            match: `${c.title} ${c.pluginName}`,
            render: () => [el("span", "no-i18n", c.title), el("span", "rt no-i18n", c.shortcut)],
            run: () => void run(c),
          })),
        hints: [["↑↓", "pilih"], ["↵", "jalankan"], ["Esc", "tutup"]],
        note: commands.length ? `${commands.length} perintah` : "Belum ada plugin yang membawa perintah",
      });
    },
    /** The status bar's items of one side. */
    status(left: boolean): HTMLElement[] {
      return contributions.value.status.filter((i) => i.left === left).map((i) => statusItem(i, () => {
        const c = contributions.value.commands.find((x) => x.plugin === i.plugin && x.id === i.command);
        if (c) void run(c);
      }));
    },
    reload: () => loadPluginContent(backend),
  };
}

function statusItem(i: StatusItem, press: () => void): HTMLElement {
  const item = el(i.command ? "button" : "span", `plg-item no-i18n t-${i.tone}`);
  item.title = i.tooltip;
  if (i.icon) item.append(iconOf(i.icon));
  if (i.text) item.append(el("span", "", i.text));
  if (item instanceof HTMLButtonElement) {
    item.type = "button";
    item.addEventListener("click", press);
  }
  return item;
}
