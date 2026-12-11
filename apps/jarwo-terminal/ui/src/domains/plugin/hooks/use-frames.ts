// The plugin pages on screen: the workspace they see, and what the backend
// says to them. No DOM.
import { createState } from "@shared/state";
import type { PluginApi } from "../api";
import type { ToFrame } from "../model/frame-protocol";

/** A page that is open. */
export interface OpenFrame {
  plugin: string;
  /** The panel's id, for a worker that answers only one. */
  id: string;
  hears(event: string): boolean;
  tell(message: ToFrame): void;
}

export const openFrames = new Set<OpenFrame>();

/** The workspace the window shows (a panel's `persist: 'workspace'` atoms). */
export const frameWorkspace = createState<{ path: string | null }>({ path: null });

/** The calls a page may make, once the backend said them. */
export const frameMethods: string[] = [];

export function startFrames(backend: PluginApi): void {
  const tell = (plugin: string | null, message: ToFrame, to: string | null = null): void => {
    for (const f of openFrames) if ((plugin === null || f.plugin === plugin) && (to === null || f.id === to)) f.tell(message);
  };
  backend.onPlugin("plugin-event", (e) => {
    for (const f of openFrames) if (f.hears(e.event)) f.tell({ orca: 1, t: "event", name: e.event, payload: e.payload });
  });
  backend.onPlugin("plugin-post", (e) => tell(e.plugin, { orca: 1, t: "post", event: e.event, payload: e.payload }, e.panel));
  backend.onPlugin("plugin-data", (e) => tell(e.plugin, { orca: 1, t: "change", what: e.what, key: e.key }));
  frameWorkspace.subscribe((s) => tell(null, { orca: 1, t: "workspace", id: s.path }));
  void backend.pluginMethods().then((list) => frameMethods.splice(0, frameMethods.length, ...list), (e: unknown) => console.warn("Plugin calls unknown", e));
}

/** A plugin's .ts and .tsx files are made plain JavaScript here, when its page asks for them. */
export function compileScripts(backend: PluginApi): void {
  backend.onPlugin("plugin-compile", ({ id, path, source }) => {
    void (async () => {
      try {
        const { transform } = await import("sucrase");
        const jsx = /\.[jt]sx$/.test(path);
        const typescript = /\.m?tsx?$/.test(path);
        const { code } = transform(source, {
          transforms: [...(typescript ? (["typescript"] as const) : []), ...(jsx ? (["jsx"] as const) : [])],
          jsxRuntime: "automatic",
          jsxImportSource: "orca",
          production: true,
          disableESTransforms: true,
          filePath: path,
        });
        await backend.pluginCompiled(id, code, null);
      } catch (e) {
        await backend.pluginCompiled(id, "", e instanceof Error ? e.message : String(e));
      }
    })();
  });
}
