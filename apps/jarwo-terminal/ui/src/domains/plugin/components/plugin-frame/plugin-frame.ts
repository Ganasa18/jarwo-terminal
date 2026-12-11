// A plugin's page (a panel or a file editor) in the window. The page itself
// lies in a layer over the window and follows `root`, the place it is shown
// in: a page taken off the window and put back would start over.
import { el } from "@shared/helpers/dom";
import { toBase64 } from "@shared/helpers/base64";
import { getLang, t } from "@shared/i18n";
import { button } from "@shared/ui/atoms/button/button";
import type { PluginApi } from "../../api";
import { frameMethods, frameWorkspace, openFrames, type OpenFrame } from "../../hooks/use-frames";
import { INIT, type DocContent, type FrameDoc, type FrameError, type FrameInit, type FromFrame, type ToFrame } from "../../model/frame-protocol";
import { frameTokens } from "../../model/frame-theme";

/** The document a file editor has open. */
export interface FrameFile {
  get(): FrameDoc;
  /** The new version; refuses with FrameError. */
  edit(baseVersion: number, content: DocContent): number;
}

export interface FrameOptions {
  backend: PluginApi;
  plugin: string;
  pluginName: string;
  origin: string;
  entry: string;
  /** The panel's or editor's id in its plugin. */
  id: string;
  title: string;
  file?: FrameFile;
}

const SLOW = 12_000;
const FLUSH = 3000;
/** Web hosts the owner let a plugin open, until the window closes. */
const allowed = new Set<string>();
let layer: HTMLElement | null = null;
let count = 0;

const scheme = (): "light" | "dark" => {
  const chosen = document.documentElement.dataset.theme;
  return chosen === "light" || chosen === "dark" ? chosen : matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
};
const tokens = (): Record<string, string> => {
  const style = getComputedStyle(document.documentElement);
  return frameTokens((name) => style.getPropertyValue(name));
};

const refuse = (code: string, message: string): FrameError => ({ code, message });
const asError = (e: unknown): FrameError => {
  const err = e as Partial<FrameError> | null;
  return err && typeof err.code === "string" ? { code: err.code, message: String(err.message ?? err.code) } : refuse("action_failed", e instanceof Error ? e.message : String(e));
};

export class PluginFrame implements OpenFrame {
  /** Where the page is shown. */
  readonly root = el("div", "plg-frame");
  readonly id = `f${++count}`;
  readonly plugin: string;
  private readonly frame = el("iframe", "plg-page-frame");
  private readonly note = el("div", "plg-frame-note");
  private readonly ask = el("div", "plg-frame-ask");
  private readonly events = new Set<string>();
  private readonly flushing = new Map<number, (error: string) => void>();
  private readonly watch = new ResizeObserver(() => this.place());
  private readonly look: MutationObserver;
  private readonly media = matchMedia("(prefers-color-scheme: light)");
  private ready = false;
  private timer = 0;
  private flushes = 0;

  constructor(private readonly o: FrameOptions) {
    this.plugin = o.plugin;
    this.frame.title = o.title;
    this.frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
    this.frame.allow = "clipboard-write";
    this.ask.hidden = true;
    this.root.append(this.note);
    if (!layer) {
      layer = el("div", "plg-layer");
      document.querySelector(".win")!.append(layer);
    }
    layer.append(this.frame, this.ask);
    window.addEventListener("message", this.heard);
    window.addEventListener("resize", this.place);
    this.look = new MutationObserver(this.paint);
    this.look.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-theme"] });
    this.media.addEventListener("change", this.paint);
    this.watch.observe(this.root);
    openFrames.add(this);
    this.load();
  }

  hears(event: string): boolean {
    return this.events.has(event);
  }

  tell(message: ToFrame): void {
    this.frame.contentWindow?.postMessage(message, this.o.origin);
  }

  /** The file changed outside the editor. */
  docChanged(): void {
    if (this.o.file) this.tell({ orca: 1, t: "doc", doc: this.o.file.get() });
  }

  /** The editor hands over what it has not yet; "" or why it could not. */
  flush(): Promise<string> {
    if (!this.ready) return Promise.resolve("");
    return new Promise((done) => {
      const id = ++this.flushes;
      const end = (error: string): void => {
        this.flushing.delete(id);
        clearTimeout(timer);
        done(error);
      };
      const timer = setTimeout(() => end(""), FLUSH);
      this.flushing.set(id, end);
      this.tell({ orca: 1, t: "flush", id });
    });
  }

  dispose(): void {
    openFrames.delete(this);
    clearTimeout(this.timer);
    this.watch.disconnect();
    this.look.disconnect();
    this.media.removeEventListener("change", this.paint);
    window.removeEventListener("message", this.heard);
    window.removeEventListener("resize", this.place);
    this.frame.remove();
    this.ask.remove();
    this.root.remove();
  }

  private load(): void {
    const { o } = this;
    if (!o.origin) return this.say("Halaman plugin tidak bisa dibuka: server kecil di PC ini tidak menyala.");
    const init: FrameInit = {
      locale: getLang(), scheme: scheme(), tokens: tokens(), editor: !!o.file, methods: frameMethods, workspace: frameWorkspace.value.path,
      panel: { id: this.id, surface: o.file ? "editor" : "panel", contributionId: o.id },
    };
    this.ready = false;
    this.events.clear();
    this.note.hidden = false;
    this.note.replaceChildren(el("span", "", "Memuat…"));
    const path = o.entry.split("/").map(encodeURIComponent).join("/");
    const page = /\.html?$/i.test(o.entry) ? path : `__page/${path}`;
    this.frame.src = `${o.origin}/${page}?${INIT}=${encodeURIComponent(JSON.stringify(init))}`;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => !this.ready && this.say("Halaman plugin ini tidak terbuka."), SLOW);
    this.place();
  }

  private say(text: string): void {
    this.note.hidden = false;
    this.note.replaceChildren(el("span", "", text), button("Coba lagi", () => this.load()));
    this.place();
  }

  /** Over its place in the window, or out of sight when that is not on it. */
  private readonly place = (): void => {
    const r = this.root.getBoundingClientRect();
    const shown = this.root.isConnected && r.width > 0 && r.height > 0;
    const was = this.frame.classList.contains("on");
    this.frame.classList.toggle("on", shown && this.note.hidden);
    for (const box of [this.frame, this.ask]) Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px` });
    this.frame.style.height = `${r.height}px`;
    this.ask.classList.toggle("on", shown);
    if (was !== this.frame.classList.contains("on")) this.tell({ orca: 1, t: "visible", on: !was });
  };

  private readonly paint = (): void => this.tell({ orca: 1, t: "theme", scheme: scheme(), tokens: tokens() });

  private readonly heard = (e: MessageEvent): void => {
    if (e.source !== this.frame.contentWindow || e.origin !== this.o.origin) return;
    const m = e.data as FromFrame | null;
    if (m?.orca !== 1) return;
    switch (m.t) {
      case "ready":
        this.ready = true;
        clearTimeout(this.timer);
        this.note.hidden = true;
        this.place();
        break;
      case "call":
        this.call(String(m.method), (m.params ?? {}) as Record<string, unknown>).then(
          (value) => this.tell({ orca: 1, t: "res", id: m.id, ok: true, value }),
          (err: unknown) => this.tell({ orca: 1, t: "res", id: m.id, ok: false, error: asError(err) }),
        );
        break;
      case "key":
        this.frame.dispatchEvent(new KeyboardEvent("keydown", { key: m.key, code: m.code, ctrlKey: m.ctrlKey, metaKey: m.metaKey, altKey: m.altKey, shiftKey: m.shiftKey, bubbles: true, cancelable: true }));
        break;
      case "press":
        // A menu open in the window closes, as for a click anywhere else.
        this.frame.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        this.frame.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        break;
      case "error":
        console.warn(`[plugin ${this.plugin}]`, m.message);
        break;
      case "flushed":
        this.flushing.get(m.id)?.(String(m.error ?? ""));
    }
  };

  private async call(method: string, params: Record<string, unknown>): Promise<unknown> {
    const { o } = this;
    switch (method) {
      case "document.get":
        if (!o.file) throw refuse("not_permitted", "bukan editor file");
        return o.file.get();
      case "document.applyEdit":
        if (!o.file) throw refuse("not_permitted", "bukan editor file");
        return { version: o.file.edit(Number(params.baseVersion), params.content as DocContent) };
      case "shell.openExternal":
        return this.openExternal(String(params.url ?? ""));
      case "files.saveAs":
        return this.saveAs(params);
    }
    const answer = await o.backend.pluginCall(o.plugin, method, params);
    if (!answer.ok) throw answer.error;
    if (method === "events.subscribe") this.events.add(String(params.event));
    return answer.value;
  }

  private async openExternal(address: string): Promise<unknown> {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      throw refuse("invalid_params", "alamat tidak sah");
    }
    if (!["https:", "http:", "mailto:"].includes(url.protocol)) throw refuse("invalid_params", "alamat ini tidak bisa dibuka");
    const key = `${this.plugin} ${url.host || url.protocol}`;
    if (!allowed.has(key)) {
      if (!(await this.confirm(url))) return { opened: false, reason: "cancelled" };
      allowed.add(key);
    }
    await this.o.backend.pluginOpenUrl(url.href);
    return { opened: true };
  }

  /** "Plugin ingin membuka …": a strip over the page. */
  private confirm(url: URL): Promise<boolean> {
    return new Promise((done) => {
      const answer = (yes: boolean) => () => {
        this.ask.hidden = true;
        done(yes);
      };
      const text = el("span", "no-i18n", `${this.o.pluginName} ${t("ingin membuka di browser:")} ${url.host || url.pathname}`);
      text.title = url.href;
      this.ask.replaceChildren(text, button("Buka", answer(true), { primary: true }), button("Batal", answer(false)));
      this.ask.hidden = false;
      this.place();
    });
  }

  private async saveAs(params: Record<string, unknown>): Promise<unknown> {
    const { data } = params;
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new TextEncoder().encode(String(data ?? ""));
    if (bytes.length > 64 * 1024 * 1024) throw refuse("too_large", "lebih dari 64 MB");
    const folder = await this.o.backend.pluginFolderPick("save");
    if (!folder) return { status: "cancelled" };
    await this.o.backend.pluginSaveAs(folder, String(params.suggestedName || "file.txt"), toBase64(bytes));
    return { status: "saved" };
  }
}

