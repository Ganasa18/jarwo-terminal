// Setelan › Plugin's state: what is installed, Orca's list with its filters,
// and the changes. Every change answers with the page as it is now, and the
// window takes what the plugins in use put into it. No DOM.
import type { Backend } from "@app/backend";
import { errorMessage } from "@shared/helpers/error";
import { createState } from "@shared/state";
import type { Session } from "@shared/api/types";
import type { PluginCatalog, PluginDetails, PluginItem, PluginOverview } from "../api";
import type { PluginFilter } from "../model/listing";
import { mustAsk } from "../model/permissions";
import { loadPluginContent } from "./use-plugin-content";

export interface PluginsState {
  tab: "mine" | "orca" | "scan" | "ask" | "detail" | "new" | "preview";
  preview: PluginItem | null;
  /** The plugin whose permissions are asked for. */
  asked: { item: PluginItem; installed: boolean } | null;
  /** The plugin whose page is open (null: being read). */
  detail: PluginDetails | null;
  /** The plugin being made. */
  draft: PluginDraft;
  overview: PluginOverview | null;
  catalog: PluginCatalog | null;
  /** The catalog is being fetched, or the team's repos read. */
  scanning: boolean;
  /** Plugins being installed, removed or changed, by id; "+" while a source is added. */
  busy: Set<string>;
  error: string;
  filter: PluginFilter;
  /** What the search on Plugin saya holds. */
  mineQuery: string;
  /** Cards of the Orca tab drawn so far. */
  shown: number;
  /** The box for a Git address is open. */
  adding: boolean;
}

export interface PluginDraft {
  name: string;
  folder: string;
  parts: string[];
  wish: string;
  agent: string;
}

export const PLUGIN_PAGE = 24;

/** `opened`: an agent began on a new plugin. */
export function usePlugins(backend: Backend, opened: (s: Session) => void) {
  const state = createState<PluginsState>({
    tab: "mine", preview: null, asked: null, detail: null, draft: { name: "", folder: "", parts: ["panel"], wish: "", agent: "" }, overview: null, catalog: null, scanning: false, busy: new Set(), error: "", mineQuery: "", shown: PLUGIN_PAGE, adding: false,
    filter: { support: "ok", kind: "", origin: "all", query: "" },
  });
  const s = state.value;

  /** A change: its plugin busy meanwhile, the answer taken, the window brought along. */
  async function change(id: string, run: () => Promise<PluginOverview | null>): Promise<boolean> {
    if (s.busy.has(id)) return false;
    s.busy.add(id);
    state.set({ error: "" });
    try {
      const overview = await run();
      if (overview) {
        state.set({ overview });
        await loadPluginContent(backend);
      }
      return overview !== null;
    } catch (e) {
      state.set({ error: errorMessage(e) });
      return false;
    } finally {
      s.busy.delete(id);
      state.notify();
    }
  }

  async function loadMine(again = false): Promise<void> {
    if (again) state.set({ scanning: true, error: "" });
    try {
      state.set({ overview: await backend.plugins(again) });
      if (again) await loadPluginContent(backend);
    } catch (e) {
      state.set({ error: errorMessage(e) });
    } finally {
      if (again) state.set({ scanning: false });
    }
  }

  async function loadCatalog(again = false): Promise<void> {
    if (s.scanning) return;
    state.set({ scanning: true, error: "" });
    try {
      const catalog = await backend.pluginCatalog(again);
      state.set({ catalog, error: catalog.error });
    } catch (e) {
      state.set({ error: errorMessage(e) });
    } finally {
      state.set({ scanning: false });
    }
  }

  /** The list to go back to. */
  let before: "mine" | "orca" | "preview" = "mine";
  const leaveList = () => {
    if (s.tab === "mine" || s.tab === "orca" || s.tab === "preview") before = s.tab;
  };

  function ask(item: PluginItem, installed: boolean): void {
    leaveList();
    state.set({ tab: "ask", asked: { item, installed }, error: "" });
  }

  /** The open plugin's page, read or changed. */
  async function details(run: () => Promise<PluginDetails>): Promise<void> {
    try {
      const detail = await run();
      if (s.tab === "detail") state.set({ detail, error: "" });
    } catch (e) {
      state.set({ error: errorMessage(e) });
    }
  }
  const ofOpen = (run: (id: string) => Promise<PluginDetails>): void => {
    const id = s.detail?.item.id;
    if (id) void details(() => run(id));
  };

  const shownOf = (p: PluginItem) => ({ runs_code: p.runs_code, capabilities: p.capabilities });

  return {
    state,
    enter: () => void loadMine(),
    show(tab: PluginsState["tab"]) {
      state.set({ tab, error: "" });
      if (tab !== "mine" && !s.catalog) void loadCatalog();
    },
    rescan: () => void (s.tab === "mine" ? loadMine(true) : loadCatalog(true)),
    filter: (patch: Partial<PluginFilter>) => state.set({ filter: { ...s.filter, ...patch }, shown: PLUGIN_PAGE }),
    searchMine: (mineQuery: string) => state.set({ mineQuery }),
    more: () => state.set({ shown: s.shown + PLUGIN_PAGE }),
    preview: (item: PluginItem) => state.set({ tab: "preview", preview: item, error: "" }),
    /** Installs it, after asking when it asks for something. */
    install(p: PluginItem): void {
      if (mustAsk(p)) ask(p, false);
      else void change(p.id, () => backend.pluginInstall(p.origin, p.id, p.source, shownOf(p)));
    },
    /** Its newest version; one that asks for more waits for the owner again. */
    renew: (p: PluginItem) => void change(p.id, () => backend.pluginInstall(p.origin, p.id, p.source, null)),
    askFor: (p: PluginItem) => ask(p, true),
    async allow(): Promise<void> {
      if (!s.asked) return;
      const { item, installed } = s.asked;
      const done = await change(item.id, () => (installed ? backend.pluginAllow(item.id) : backend.pluginInstall(item.origin, item.id, item.source, shownOf(item))));
      if (done && s.asked?.item.id === item.id) state.set({ tab: "mine", asked: null });
    },
    openSource: (p: PluginItem) => void backend.pluginOpenUrl(p.source).catch((e: unknown) => state.set({ error: errorMessage(e) })),
    back: () => state.set({ tab: before, asked: null, error: "" }),
    open(id: string): void {
      leaveList();
      state.set({ tab: "detail", detail: s.detail?.item.id === id ? s.detail : null, error: "" });
      void details(() => backend.pluginDetails(id));
    },
    restart: () => ofOpen(async (id) => {
      await backend.pluginRestart(id);
      await loadPluginContent(backend);
      return backend.pluginDetails(id);
    }),
    setSetting: (key: string, value: unknown) => ofOpen((id) => backend.pluginSettingSet(id, key, value)),
    setServer: (server: string, agent: string, on: boolean) => ofOpen((id) => backend.pluginServerSet(id, server, agent, on)),
    startNew(): void {
      before = "mine";
      state.set({ tab: "new", error: "" });
    },
    draft: (patch: Partial<PluginDraft>) => state.set({ draft: { ...s.draft, ...patch } }),
    /** Typed into a box that shows it already: kept, nothing drawn anew. */
    typed: (patch: Partial<PluginDraft>) => void Object.assign(s.draft, patch),
    pickFolder: () => void change("+", async () => {
      const folder = await backend.pluginFolderPick("new");
      if (folder) s.draft.folder = folder;
      return null;
    }),
    async create(agent: string): Promise<void> {
      const { name, folder, parts, wish } = s.draft;
      let session: Session | undefined;
      const done = await change("+", async () => {
        session = (await backend.pluginCreate({ name, folder, parts }, agent, wish)).session;
        return backend.plugins(false);
      });
      if (!done) return;
      state.set({ tab: "mine", draft: { ...s.draft, name: "", wish: "" } });
      if (session) opened(session);
    },
    remove: (id: string) => void change(id, () => backend.pluginRemove(id)),
    enable: (id: string, on: boolean) => void change(id, () => backend.pluginEnable(id, on)),
    choose: (id: string, what: "theme" | "icons", choice: string) => void change(id, () => backend.pluginChoose(what, choice)),
    openAdd: (adding: boolean) => state.set({ adding, error: "" }),
    async addSource(url: string) {
      if (await change("+", () => backend.pluginSourceAdd(url))) state.set({ adding: false });
    },
    addFolder: () => void change("+", async () => {
      const path = await backend.pluginFolderPick();
      return path ? backend.pluginFolderAdd(path) : null;
    }),
    removeSource: (source: string) => void change(source, () => backend.pluginSourceRemove(source)),
  };
}

export type PluginsHook = ReturnType<typeof usePlugins>;
