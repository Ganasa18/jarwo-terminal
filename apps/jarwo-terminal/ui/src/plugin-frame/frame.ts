// The first script of every plugin page (served as /__orca/frame.js): the
// `orca` object, the window's colours, and the keys Jarwo acts on.
import { BRIDGE, connect, paint, textOf } from "./bridge";
import { documentApi } from "./document";
import { facade } from "./facade";

// Nothing of the app's own window is for a plugin.
for (const name of ["__TAURI_INTERNALS__", "__TAURI__", "__TAURI_EVENT_PLUGIN_INTERNALS__", "ipc", "chrome"]) {
  try {
    Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false });
  } catch {
    // Already fixed; the app refuses calls from this address anyway.
  }
}

const bridge = connect();
Object.defineProperty(window, BRIDGE, { value: bridge });
const shared = facade(bridge);
const orca = { ...shared, locale: bridge.init.locale, ...(bridge.init.editor ? { document: Object.freeze(documentApi(bridge)) } : {}) };
Object.defineProperty(window, "orca", { value: Object.freeze(orca), writable: false, configurable: false });

const style = document.createElement("style");
style.textContent = ":where(html){background:var(--orca-background);color:var(--orca-foreground);font:13px/1.5 'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif}:where(body){margin:0}";
document.head.prepend(style);
paint(bridge.init.scheme, bridge.init.tokens);

window.addEventListener("error", (e) => bridge.fail(e.message));
window.addEventListener("unhandledrejection", (e) => bridge.fail(textOf(e.reason)));
window.addEventListener("load", () => bridge.send({ orca: 1, t: "ready" }));
window.addEventListener("pointerdown", () => bridge.send({ orca: 1, t: "press" }), true);

// A link to the web opens in the browser, never inside the panel.
document.addEventListener("click", (e) => {
  const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!link || e.defaultPrevented || !/^(https?:|mailto:)/.test(link.href) || link.origin === location.origin) return;
  e.preventDefault();
  void bridge.call("shell.openExternal", { url: link.href }).catch(() => {});
});
// A form has nowhere to go.
document.addEventListener("submit", (e) => e.preventDefault());

/** Keys a text field needs for itself. */
const TYPING = new Set(["a", "c", "v", "x", "y", "z", "b", "i", "u", "arrowleft", "arrowright", "arrowup", "arrowdown", "home", "end", "backspace", "delete", "enter"]);
window.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (e.defaultPrevented || !(mod || e.altKey || /^F\d{1,2}$/.test(e.key))) return;
  if (mod && !e.shiftKey && !e.altKey && TYPING.has(e.key.toLowerCase())) return;
  e.preventDefault();
  const { key, code, ctrlKey, metaKey, altKey, shiftKey } = e;
  bridge.send({ orca: 1, t: "key", key, code, ctrlKey, metaKey, altKey, shiftKey });
});
