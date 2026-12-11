// Plugins (backend: routes/ipc/plugins.rs).
import type { ApiClient } from "@shared/api";
import { on } from "@shared/api/events";
import type { Session } from "@shared/api/types";

/** Orca's official catalog, its community catalog, a team's Git repo, a folder on this PC. */
export type PluginOrigin = "orca" | "community" | "git" | "folder";
/** All of it works here, some of it, nothing of it. */
export type PluginSupport = "ok" | "part" | "no";

export interface PluginItem {
  id: string;
  name: string;
  description: string;
  version: string;
  origin: PluginOrigin;
  /** The repo's URL or the folder. */
  source: string;
  /** What it brings ("themes", "panels"…). */
  kinds: string[];
  /** The permissions it asks for ("agent:read"…). */
  capabilities: string[];
  /** It runs code on this PC, outside the window. */
  runs_code: boolean;
  /** The part of both Jarwo cannot use. */
  missing: string[];
  support: PluginSupport;
  /** It has a picture (pluginCover). */
  cover: boolean;
}

export interface InstalledPlugin extends PluginItem {
  enabled: boolean;
  /** It waits for the owner's permission. */
  asks: boolean;
  /** A newer version, "" when there is none. */
  update: string;
  /** Its files cannot be read. */
  error: string;
  /** What can be chosen of it: [id, title]. */
  themes: [string, string][];
  icons: [string, string][];
}

/** A team's repo or a folder, and the plugins in it that are not installed. */
export interface PluginPlace {
  origin: PluginOrigin;
  source: string;
  error: string;
  plugins: PluginItem[];
}

export interface PluginOverview {
  installed: InstalledPlugin[];
  places: PluginPlace[];
  /** The theme in use ("<plugin>/app:<id>"), "" for Jarwo's own. */
  theme: string;
  icons: string;
}

export interface PluginCatalog {
  plugins: PluginItem[];
  /** When the lists were fetched (ms). */
  at: number;
  /** Why a list could not be fetched; an older copy is shown then. */
  error: string;
}

/** An app theme file of Orca's (docs/reference/plugin-themes.md there). */
export interface AppThemeFile {
  tokens?: Record<string, string>;
  tokenColors?: { scope?: string | string[]; settings?: { foreground?: string; fontStyle?: string } }[];
}

export interface PluginTheme {
  name: string;
  base: "light" | "dark";
  app: AppThemeFile | null;
  terminal: { terminal?: Record<string, string> } | null;
}

export interface PluginIcons {
  map: {
    icons?: Record<string, string>;
    fileNames?: Record<string, string>;
    fileExtensions?: Record<string, string>;
    folderNames?: Record<string, string>;
    folderNamesExpanded?: Record<string, string>;
  };
  /** SVG path → its text. */
  files: Record<string, string>;
}

export interface PluginSyntax {
  id: string;
  /** Its plugin: a grammar includes only those of the same plugin. */
  plugin: string;
  title: string;
  scope: string;
  grammar: unknown;
  configuration: unknown;
  extensions: string[];
  filenames: string[];
}

/** What the plugins in use put into the window. */
export interface PluginContent {
  theme: PluginTheme | null;
  icons: PluginIcons | null;
  syntaxes: PluginSyntax[];
}

/** A list of a manifest's `contributes`, as it was written (model/contributions.ts reads it). */
type RawList = Record<string, unknown>[];

/** A plugin in use and what it adds to the window. */
export interface RawContribution {
  id: string;
  name: string;
  version: string;
  /** Where its pages are served from. */
  origin: string;
  /** It has a worker. */
  worker: boolean;
  /** It looks at files being saved. */
  savesHook: boolean;
  contributes: Record<string, RawList>;
}

export interface RawContributions {
  plugins: RawContribution[];
  /** "<plugin>/<status bar item>" → what it shows now instead of the manifest's. */
  status: Record<string, Record<string, unknown>>;
}

/** A setting a plugin declares. */
export interface PluginField {
  key: string;
  title?: string;
  description?: string;
  type?: "string" | "number" | "integer" | "boolean";
  enum?: (string | number)[];
  enumLabels?: string[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  multiline?: boolean;
  placeholder?: string;
}

export interface PluginServer {
  name: string;
  /** Its address or command. */
  what: string;
  agents: { id: string; name: string; found: boolean; on: boolean }[];
}

/** A plugin's own page. */
export interface PluginDetails {
  item: PluginItem;
  enabled: boolean;
  asks: boolean;
  dir: string;
  /** What it brings: kind → the names. */
  brings: Record<string, string[]>;
  settings: { fields: PluginField[]; values: Record<string, unknown> } | null;
  servers: PluginServer[];
  log: { at: number; level: string; text: string }[];
}

export interface PluginError {
  code: string;
  message: string;
}

export type PluginAnswer = { ok: true; value: unknown } | { ok: false; error: PluginError };

/** What the owner was shown that a plugin asks for, and allowed. */
export interface PluginShown {
  runs_code: boolean;
  capabilities: string[];
}

export interface NewPlugin {
  name: string;
  folder: string;
  parts: string[];
}

/** Something a plugin wants the window to do. */
export interface PluginWish {
  plugin: string;
  /** The plugin's name. */
  name: string;
  method: string;
  params: Record<string, unknown>;
}

/** What the backend tells the window about plugins. */
export interface PluginEvents {
  "plugin-do": PluginWish;
  "plugin-status": { item: string; now: Record<string, unknown> };
  "plugin-event": { event: string; payload: unknown };
  "plugin-post": { plugin: string; event: string; payload: unknown; panel: string | null };
  "plugin-data": { plugin: string; what: string; key: string };
  "plugin-compile": { id: number; path: string; source: string };
}

export interface PluginApi {
  /** What is installed and what the team's repos and folders hold; `again` reads the repos anew. */
  plugins(again: boolean): Promise<PluginOverview>;
  pluginCatalog(again: boolean): Promise<PluginCatalog>;
  /** Its picture, as a data URL. */
  pluginCover(origin: PluginOrigin, id: string): Promise<string>;
  pluginContent(): Promise<PluginContent>;
  /** Installs it, or brings it to its newest version. */
  pluginInstall(origin: PluginOrigin, id: string, source: string, shown: PluginShown | null): Promise<PluginOverview>;
  /** The owner allows what it asks for. */
  pluginAllow(id: string): Promise<PluginOverview>;
  pluginRemove(id: string): Promise<PluginOverview>;
  pluginEnable(id: string, on: boolean): Promise<PluginOverview>;
  /** The theme or the file icons to use; "" goes back to Jarwo's own. */
  pluginChoose(what: "theme" | "icons", choice: string): Promise<PluginOverview>;
  pluginSourceAdd(url: string): Promise<PluginOverview>;
  /** The folder dialog; null when it was closed. */
  pluginFolderPick(for_?: "save" | "new"): Promise<string | null>;
  pluginFolderAdd(path: string): Promise<PluginOverview>;
  pluginSourceRemove(source: string): Promise<PluginOverview>;
  /** The window's light or dark, "" to follow Windows. */
  windowTheme(theme: "light" | "dark" | ""): Promise<void>;
  pluginContributions(): Promise<RawContributions>;
  pluginDetails(id: string): Promise<PluginDetails>;
  pluginSettingSet(id: string, key: string, value: unknown): Promise<PluginDetails>;
  pluginServerSet(id: string, server: string, agent: string, on: boolean): Promise<PluginDetails>;
  /** A panel's call to Jarwo. */
  pluginCall(id: string, method: string, params: unknown): Promise<PluginAnswer>;
  /** The calls a panel may make. */
  pluginMethods(): Promise<string[]>;
  pluginCommand(id: string, command: string, input: unknown): Promise<PluginAnswer>;
  pluginRestart(id: string): Promise<void>;
  pluginCompiled(id: number, code: string, error: string | null): Promise<void>;
  /** The workspace the window shows now. */
  pluginFocus(workspace: string | null): Promise<void>;
  /** A file's text as the plugins want it saved. */
  pluginSave(workspace: string, path: string, text: string): Promise<string>;
  /** What a new file starts with, as base64. */
  pluginTemplate(id: string, path: string): Promise<string>;
  pluginOpenUrl(url: string): Promise<void>;
  /** Saves a file into the folder the owner picked; where it went. */
  pluginSaveAs(folder: string, name: string, data: string): Promise<string>;
  pluginCreate(plugin: NewPlugin, agent: string, wish: string): Promise<{ dir: string; session?: Session }>;
  onPlugin<E extends keyof PluginEvents>(event: E, handler: (payload: PluginEvents[E]) => void): void;
}

export function createPluginApi(client: ApiClient): PluginApi {
  return {
    plugins: (again) => client.call("plugins", { again }),
    pluginCatalog: (again) => client.call("plugin_catalog", { again }),
    pluginCover: (origin, id) => client.call("plugin_cover", { origin, id }),
    pluginContent: () => client.call("plugin_content"),
    pluginInstall: (origin, id, source, shown) => client.call("plugin_install", { origin, id, source, shown }),
    pluginAllow: (id) => client.call("plugin_allow", { id }),
    pluginRemove: (id) => client.call("plugin_remove", { id }),
    pluginEnable: (id, on) => client.call("plugin_enable", { id, on }),
    pluginChoose: (what, choice) => client.call("plugin_choose", { what, choice }),
    pluginSourceAdd: (url) => client.call("plugin_source_add", { url }),
    pluginFolderPick: (for_) => client.call("plugin_folder_pick", { for: for_ ?? "" }),
    pluginFolderAdd: (path) => client.call("plugin_folder_add", { path }),
    pluginSourceRemove: (source) => client.call("plugin_source_remove", { source }),
    windowTheme: (theme) => client.call("window_theme", { theme }),
    pluginContributions: () => client.call("plugin_contributions"),
    pluginDetails: (id) => client.call("plugin_details", { id }),
    pluginSettingSet: (id, key, value) => client.call("plugin_setting_set", { id, key, value }),
    pluginServerSet: (id, server, agent, on) => client.call("plugin_server_set", { id, server, agent, on }),
    pluginCall: (id, method, params) => client.call("plugin_call", { id, method, params }),
    pluginMethods: () => client.call("plugin_methods"),
    pluginCommand: (id, command, input) => client.call("plugin_command", { id, command, input }),
    pluginRestart: (id) => client.call("plugin_restart", { id }),
    pluginCompiled: (id, code, error) => client.call("plugin_compiled", { id, code, error }),
    pluginFocus: (workspace) => client.call("plugin_focus", { workspace }),
    pluginSave: (workspace, path, text) => client.call("plugin_save", { workspace, path, text }),
    pluginTemplate: (id, path) => client.call("plugin_template", { id, path }),
    pluginOpenUrl: (url) => client.call("plugin_open_url", { url }),
    pluginSaveAs: (folder, name, data) => client.call("plugin_save_as", { folder, name, data }),
    pluginCreate: (plugin, agent, wish) => client.call("plugin_create", { plugin, agent, wish }),
    onPlugin: (event, handler) => on(event, handler),
  };
}
