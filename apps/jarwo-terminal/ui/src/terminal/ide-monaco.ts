// Monaco (the VS Code editor, as Koma uses it), loaded only when the Kode
// view first opens so the Terminal window stays light otherwise. Its
// workers come from Buddy's own files; nothing is fetched from the internet.
// Two themes follow the window's light / dark.
import type * as Monaco from "monaco-editor";

export type MonacoApi = typeof Monaco;

let loading: Promise<MonacoApi> | null = null;

export function loadMonaco(): Promise<MonacoApi> {
  loading ??= (async () => {
    const [monaco, editorWorker, jsonWorker, cssWorker, htmlWorker, tsWorker] = await Promise.all([
      import("monaco-editor"),
      import("monaco-editor/editor/editor.worker.js?worker"),
      import("monaco-editor/languages/features/json/json.worker.js?worker"),
      import("monaco-editor/languages/features/css/css.worker.js?worker"),
      import("monaco-editor/languages/features/html/html.worker.js?worker"),
      import("monaco-editor/languages/features/typescript/ts.worker.js?worker"),
    ]);
    (self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
      getWorker(_: string, label: string): Worker {
        if (label === "json") return new jsonWorker.default();
        if (label === "css" || label === "scss" || label === "less") return new cssWorker.default();
        if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker.default();
        if (label === "typescript" || label === "javascript") return new tsWorker.default();
        return new editorWorker.default();
      },
    };
    monaco.editor.defineTheme("jarwo-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [],
      colors: { "editor.background": "#0d0d10", "editor.lineHighlightBackground": "#ffffff08", "editorGutter.background": "#0d0d10", "minimap.background": "#0d0d10" },
    });
    monaco.editor.defineTheme("jarwo-light", { base: "vs", inherit: true, rules: [], colors: { "editor.background": "#fbfbfc" } });
    return monaco;
  })();
  return loading;
}

export function themeName(): string {
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "jarwo-light" : "jarwo-dark";
}

/** The Monaco language of a file, from its name. */
export function languageOf(monaco: MonacoApi, path: string): string {
  const name = path.split("/").pop()!.toLowerCase();
  const special: Record<string, string> = { "dockerfile": "dockerfile", "makefile": "plaintext", "cargo.lock": "ini" };
  if (special[name]) return special[name];
  const ext = name.includes(".") ? `.${name.split(".").pop()}` : "";
  const extra: Record<string, string> = { ".toml": "ini", ".jsonc": "json", ".mjs": "javascript", ".cjs": "javascript", ".svelte": "html", ".vue": "html" };
  if (extra[ext]) return extra[ext];
  return monaco.languages.getLanguages().find((l) => l.extensions?.includes(ext))?.id ?? "plaintext";
}
