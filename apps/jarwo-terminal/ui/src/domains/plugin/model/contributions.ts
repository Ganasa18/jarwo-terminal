// What the plugins in use add to the window, read from their manifests with
// care: a plugin wrote it, so anything missing or odd is left out.
import type { RawContribution, RawContributions } from "../api";

/** An icon by name, or its own outline. */
export type IconSpec = string | { path: string; viewBox: string; fill: boolean };

interface Owned {
  /** Its plugin's id, name and page address. */
  plugin: string;
  pluginName: string;
  origin: string;
}

export interface Panel extends Owned {
  /** "<plugin>/<panel>". */
  key: string;
  id: string;
  title: string;
  icon: IconSpec;
  entry: string;
  /** Its page goes on while another view is on screen. */
  keep: boolean;
}

export interface PluginCommand extends Owned {
  id: string;
  title: string;
  /** Only with a workspace open. */
  needsWorkspace: boolean;
  /** A built-in action instead of the plugin's own code. */
  action: string;
  /** "ctrl+shift+k", "" for none. */
  shortcut: string;
}

export interface StatusItem extends Owned {
  key: string;
  text: string;
  icon: IconSpec | "";
  tone: "neutral" | "accent" | "success" | "warning" | "danger";
  tooltip: string;
  left: boolean;
  command: string;
}

export interface CustomEditor extends Owned {
  id: string;
  title: string;
  extensions: string[];
  filenames: string[];
  entry: string;
  /** Files open in it by themselves; otherwise it is only offered. */
  first: boolean;
  bytes: boolean;
}

export interface NewFile extends Owned {
  id: string;
  title: string;
  extension: string;
  template: string;
}

export interface Contributions {
  panels: Panel[];
  commands: PluginCommand[];
  status: StatusItem[];
  editors: CustomEditor[];
  newFiles: NewFile[];
  /** Plugins that look at files being saved. */
  savesHook: boolean;
  /** Plugin id → its version. */
  versions: Record<string, string>;
}

type Raw = Record<string, unknown>;
const text = (v: unknown, max = 80): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const words = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "").map((x) => x.toLowerCase()).slice(0, 32) : []);
/** A file of the plugin: relative, nothing climbing out. */
const file = (v: unknown): string => {
  const path = text(v, 300).replace(/^\.\//, "");
  return path && !/^[/\\]|[\\:?#]|(^|\/)\.\.(\/|$)/.test(path) ? path : "";
};

function icon(v: unknown): IconSpec {
  if (v && typeof v === "object") {
    const { path, viewBox, mode } = v as Raw;
    if (typeof path === "string" && /^\s*M[\d\s.,+\-a-z]{1,4096}$/i.test(path)) {
      return { path, viewBox: typeof viewBox === "string" && /^0 0 [\d.]+ [\d.]+$/.test(viewBox) ? viewBox : "0 0 24 24", fill: mode === "fill" };
    }
    return "puzzle";
  }
  return text(v) || "puzzle";
}

/** "Mod+Shift+K" as "ctrl+shift+k" ("" when it cannot be one): a letter alone would take typing away. */
export function shortcut(v: unknown): string {
  const parts = text(v).toLowerCase().split("+").map((p) => p.trim()).filter(Boolean);
  const key = parts.pop() ?? "";
  const mods = new Set(parts.map((p) => (["mod", "cmd", "command", "control", "cmdorctrl", "meta"].includes(p) ? "ctrl" : p === "option" ? "alt" : p)));
  if (!key || [...mods].some((m) => !["ctrl", "alt", "shift"].includes(m))) return "";
  if (!mods.has("ctrl") && !mods.has("alt") && !/^f\d{1,2}$/.test(key)) return "";
  return [...["ctrl", "alt", "shift"].filter((m) => mods.has(m)), key].join("+");
}

/** A key press as `shortcut` writes it. */
export function keyOf(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "code">): string {
  // With Shift or Alt the key is another sign: the key cap's own.
  const cap = /^(?:Key|Digit)(.)$/.exec(e.code)?.[1] ?? e.key;
  return [...((e.ctrlKey || e.metaKey) ? ["ctrl"] : []), ...(e.altKey ? ["alt"] : []), ...(e.shiftKey ? ["shift"] : []), cap.toLowerCase()].join("+");
}

/** A setting or update of a status bar item over the manifest's. */
function statusItem(owner: Owned, raw: Raw, now: Raw): StatusItem | null {
  const all: Raw = { ...raw, ...now };
  const id = text(raw.id);
  if (!id || all.visible === false) return null;
  const item: StatusItem = {
    ...owner,
    key: `${owner.plugin}/${id}`,
    text: text(all.text, 60),
    icon: all.icon ? icon(all.icon) : "",
    tone: (["accent", "success", "warning", "danger"] as const).find((t) => t === all.tone) ?? "neutral",
    tooltip: text(all.tooltip, 200) || owner.pluginName,
    left: all.alignment === "left",
    command: text(raw.command),
  };
  return item.text || item.icon ? item : null;
}

function pages(p: RawContribution): Owned {
  return { plugin: p.id, pluginName: p.name, origin: p.origin };
}

export function readContributions(raw: RawContributions): Contributions {
  const out: Contributions = { panels: [], commands: [], status: [], editors: [], newFiles: [], savesHook: raw.plugins.some((p) => p.savesHook), versions: {} };
  for (const p of raw.plugins) {
    const owner = pages(p);
    const list = (kind: string): Raw[] => (p.contributes[kind] ?? []).filter((x) => x && typeof x === "object");
    out.versions[p.id] = p.version;
    for (const x of list("panels")) {
      const [id, entry] = [text(x.id), file(x.entry)];
      if (id && entry) out.panels.push({ ...owner, key: `${p.id}/${id}`, id, title: text(x.title) || p.name, icon: icon(x.icon), entry, keep: x.whenHidden === "keep" });
    }
    const keys = new Map(list("keybindings").map((k) => [text(k.command), shortcut(k.key)]));
    for (const x of list("commands")) {
      const id = text(x.id);
      const action = text(x.action);
      if (id && (action || p.worker)) out.commands.push({ ...owner, id, title: text(x.title) || id, needsWorkspace: x.when === "workspace", action, shortcut: keys.get(id) ?? "" });
    }
    for (const x of list("statusBarItems")) {
      const item = statusItem(owner, x, raw.status[`${p.id}/${text(x.id)}`] ?? {});
      if (item) out.status.push(item);
    }
    for (const x of list("customEditors")) {
      const [id, entry, extensions, filenames] = [text(x.id), file(x.entry), words(x.extensions), words(x.filenames)];
      if (id && entry && extensions.length + filenames.length) {
        out.editors.push({ ...owner, id, title: text(x.title) || p.name, extensions, filenames, entry, first: x.priority !== "option", bytes: x.contentKind === "bytes" });
      }
    }
    for (const x of list("newFiles")) {
      const [id, extension] = [text(x.id), text(x.extension, 40)];
      if (id && /^\.[\w.-]+$/.test(extension)) out.newFiles.push({ ...owner, id, title: text(x.title) || extension, extension, template: file(x.template) });
    }
  }
  return out;
}

/** Files Jarwo opens as text by itself: a plugin's editor is offered, not used first. */
const OWN = /\.(json|jsonc|[cm]?[jt]sx?|md|mdx|csv|tsv|ya?ml|toml|lock|env|html?|css|scss|rs|py|go|java|sql|sh|txt|xml)$/i;

/** The editors for a file, the closest match first, and whether it opens in that one by itself. */
export function editorsFor(editors: readonly CustomEditor[], path: string): { list: CustomEditor[]; first: boolean } {
  const name = path.split("/").pop()!.toLowerCase();
  const fit = (e: CustomEditor): number => {
    if (e.filenames.includes(name)) return 1000;
    return Math.max(0, ...e.extensions.filter((x) => name.length > x.length && name.endsWith(x)).map((x) => x.length));
  };
  const scored = editors.map((e) => ({ e, n: fit(e) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const best = scored[0];
  if (!best) return { list: [], first: false };
  const ownLength = OWN.exec(name)?.[0].length ?? 0;
  return { list: scored.map((x) => x.e), first: best.e.first && (best.n > ownLength) };
}
