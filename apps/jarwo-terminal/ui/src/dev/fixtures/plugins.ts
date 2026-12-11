// The browser preview's plugins: a team's repo, Orca's list in small, and a
// theme that really changes the window. Nothing is fetched.
import type { InstalledPlugin, NewPlugin, PluginCatalog, PluginContent, PluginDetails, PluginItem, PluginOverview, RawContributions } from "@domains/plugin";

const orca = (id: string, name: string, description: string, kinds: string[], over: Partial<PluginItem> = {}): PluginItem => ({
  id: `stablyai.orca-${id}`, name, description, version: "1.0.0", origin: "orca", source: "https://github.com/stablyai/orca-plugins.git", kinds, capabilities: [], runs_code: false, missing: [], support: "ok", cover: false, ...over,
});

const CATALOG: PluginItem[] = [
  orca("tokyo-night-theme", "Tokyo Night for Orca", "Tokyo Night, Storm and Light app themes with matching code and terminal colors.", ["themes", "terminalThemes"]),
  orca("material-icons", "Material Icon Theme for Orca", "Colorful Material file icons for about 450 file types and names, with a variant for light themes.", ["iconThemes"]),
  orca("prisma", "Prisma Syntax", "Prisma-aware highlighting for .prisma schema files.", ["syntaxes"]),
  orca("excalidraw", "Excalidraw", "Draw and edit .excalidraw diagrams right in the editor.", ["customEditors", "newFiles"]),
  orca("agents", "Agent Board", "Every agent chat across all your projects in one sidebar list.", ["panels", "commands"], { id: "acme.agent-board", origin: "community", runs_code: true, capabilities: ["agent:read", "workspace:read", "notifications:show"] }),
  orca("jetbrains", "JetBrains Themes", "The JetBrains themes, with a command to switch between them.", ["themes", "commands"], { id: "acme.jetbrains-themes", origin: "community", support: "part", missing: ["languagePacks"] }),
];

const TEAM = "https://github.com/tim-kita/jarwo-plugins";
const team = (id: string, name: string, kinds: string[], over: Partial<PluginItem> = {}): PluginItem => orca(id, name, "", kinds, { id: `tim-kita.${id}`, origin: "git", source: TEAM, ...over });

const TOKYO = {
  name: "Tokyo Night", base: "dark" as const,
  app: {
    tokens: { "--background": "#1a1b26", "--editor-surface": "#1a1b26", "--card": "#16161e", "--primary": "#385191", "--primary-foreground": "#ffffff", "--sidebar": "#16161e", "--foreground": "#a9b1d6", "--muted-foreground": "#808497" },
    tokenColors: [{ scope: "comment", settings: { foreground: "#5d6589", fontStyle: "italic" } }, { scope: ["string"], settings: { foreground: "#9ece6a" } }, { scope: "keyword", settings: { foreground: "#bb9af7" } }],
  },
  terminal: { terminal: { background: "#16161e", foreground: "#787c99", red: "#f7768e", green: "#73daca", blue: "#7aa2f7" } },
};

export class SamplePlugins {
  private installed: InstalledPlugin[] = [this.mine(team("tema-kantor", "Tema Kantor", ["themes"]), { update: "1.1.0" })];
  private offered = [team("sql-kita", "SQL Kita", ["syntaxes"]), team("jira-tim", "Jira Tim", ["panels", "statusBarItems", "settings", "mcpServers"], { runs_code: true, capabilities: ["workspace:read", "terminal:send", "secrets:own", "settings:own"] })];
  private sources = [TEAM];
  private theme = "";
  private icons = "";

  private mine(p: PluginItem, over: Partial<InstalledPlugin> = {}): InstalledPlugin {
    return { ...p, enabled: true, asks: false, update: "", error: "", themes: p.kinds.includes("themes") ? [["app:main", p.name]] : [], icons: p.kinds.includes("iconThemes") ? [["main", p.name]] : [], ...over };
  }

  overview = async (): Promise<PluginOverview> => structuredClone({
    installed: this.installed,
    places: this.sources.map((source) => ({ origin: "git" as const, source, error: "", plugins: this.offered.filter((p) => !this.installed.some((x) => x.id === p.id)) })),
    theme: this.theme,
    icons: this.icons,
  });
  catalog = async (): Promise<PluginCatalog> => ({ plugins: structuredClone(CATALOG), at: Date.now(), error: "" });
  content = async (): Promise<PluginContent> => ({ theme: this.theme ? structuredClone(TOKYO) : null, icons: null, syntaxes: [] });
  install = async (id: string) => {
    const p = [...CATALOG, ...this.offered, ...this.installed].find((x) => x.id === id)!;
    this.installed = [...this.installed.filter((x) => x.id !== id), this.mine(p, { version: "1.1.0" })];
    return this.overview();
  };
  remove = async (id: string) => {
    this.installed = this.installed.filter((p) => p.id !== id);
    return this.drop(id);
  };
  enable = async (id: string, on: boolean) => {
    this.installed.find((p) => p.id === id)!.enabled = on;
    return on ? this.overview() : this.drop(id);
  };
  choose = async (what: "theme" | "icons", choice: string) => {
    this[what] = choice;
    return this.overview();
  };
  addSource = async (url: string) => {
    if (!url.startsWith("https://")) throw new Error("Tulis alamat Git yang diawali https:// atau git@, tanpa kata sandi di dalamnya.");
    this.sources.push(url);
    return this.overview();
  };
  removeSource = async (source: string) => {
    this.sources = this.sources.filter((s) => s !== source);
    return this.overview();
  };

  contributions = async (): Promise<RawContributions> => ({ plugins: [], status: {} });
  details = async (id: string): Promise<PluginDetails> => {
    const item = this.installed.find((p) => p.id === id)!;
    return structuredClone({
      item, enabled: item.enabled, asks: item.asks, dir: "C:\\Plugin",
      brings: Object.fromEntries(item.kinds.map((k) => [k, [item.name]])),
      settings: item.kinds.includes("settings") ? { fields: [{ key: "url", title: "Alamat Jira", type: "string" as const, placeholder: "https://tim.atlassian.net" }, { key: "mine", title: "Hanya tiket saya", type: "boolean" as const }], values: { mine: true } } : null,
      servers: item.kinds.includes("mcpServers") ? [{ name: "tools", what: "node mcp/server.mjs", agents: [{ id: "claude", name: "Claude Code", found: true, on: true }, { id: "codex", name: "Codex", found: true, on: false }] }] : [],
      log: item.runs_code ? [{ at: Date.now(), level: "info", text: "6 tiket dibaca" }] : [],
    });
  };
  create = async (p: NewPlugin) => {
    const item = team(p.name.toLowerCase().replace(/\W+/g, "-"), p.name, ["panels"], { origin: "folder", source: p.folder });
    this.installed = [...this.installed, this.mine(item)];
    return { dir: p.folder };
  };

  private drop(id: string): Promise<PluginOverview> {
    if (this.theme.startsWith(`${id}/`)) this.theme = "";
    if (this.icons.startsWith(`${id}/`)) this.icons = "";
    return this.overview();
  }
}
