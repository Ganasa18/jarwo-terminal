// The theme of a plugin in use, put on the window: its colours as CSS
// variables over the window's own, and the window's light or dark to match.
// The code editor takes its colours itself (ide/editor/plugin-code.ts).
import { hex, loadPluginContent, pluginContent, themeVars } from "@domains/plugin";
import type { Backend } from "./backend";

/** A CSS colour as #rrggbb, read by the browser itself; "" when it is none or see-through. */
function resolve(color: string): string {
  const plain = hex(color);
  if (plain || !CSS.supports("color", color)) return plain;
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!c) return "";
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
  return a === 255 ? `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}` : "";
}

/** Follows the theme in use; `repaint` after each change (the terminals read the colours). */
export function followPluginTheme(backend: Backend, repaint: () => void): void {
  const root = document.documentElement;
  let set: string[] = [];
  let last = "null";
  const apply = () => {
    const { theme } = pluginContent.value;
    const now = JSON.stringify(theme);
    if (now === last) return;
    last = now;
    for (const name of set) root.style.removeProperty(name);
    const vars = theme ? themeVars(theme, resolve) : {};
    set = Object.keys(vars);
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    // A terminal palette alone leaves the window as Windows has it.
    const base = vars["--surface"] ? theme!.base : "";
    if (base) root.dataset.theme = base;
    else delete root.dataset.theme;
    root.style.colorScheme = base;
    void backend.windowTheme(base).catch((e: unknown) => console.warn("Window theme not set", e));
    repaint();
  };
  pluginContent.subscribe(apply);
  void loadPluginContent(backend).catch((e: unknown) => console.warn("Unable to load the plugins", e));
}
