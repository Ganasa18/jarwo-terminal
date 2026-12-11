// One session's terminal: xterm.js sized to its box, fed from Buddy. On
// attach it draws the session's last output (snapshot), then appends live
// output by sequence number so nothing is drawn twice or lost in between.
// Keys go to the session's pseudo console; the size follows the box. A
// picture pasted (Ctrl+V with a screenshot on the clipboard) becomes the CLI's
// own paste-image key: xterm alone pastes only text.
import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal, type ITheme } from "@xterm/xterm";
import type { Backend } from "@app/backend";
import type { Output } from "../../api";
import { onlyPicture } from "../../model/image-paste";

const FONT = '"Cascadia Code", "Cascadia Mono", "JetBrains Mono", Consolas, monospace';
// UTF-16 units: at most 2 MiB of text, plus bounded per-event overhead.
const EARLY_LIMIT = 1024 * 1024;
const EARLY_EVENTS = 2048;
const SNAPSHOT_TIMEOUT_MS = 5000;

/** xterm's theme comes from the CSS tokens. */
const ANSI = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"].flatMap((c) => [c, `bright${c[0].toUpperCase()}${c.slice(1)}`]);

export function themeFromCss(): ITheme {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  // --xterm-*: a plugin's terminal palette (app/plugin-theme.ts).
  const background = v("--xterm-background") || v("--term-bg");
  const foreground = v("--xterm-foreground") || v("--term-text");
  const ansi = ANSI.map((name) => [name, v(`--xterm-${name}`)]).filter(([, color]) => color);
  return {
    background,
    foreground,
    cursor: v("--xterm-cursor") || foreground,
    cursorAccent: background,
    selectionBackground: v("--xterm-selection") || v("--term-select"),
    ...Object.fromEntries(ansi),
  };
}

export class TermView {
  readonly host: HTMLElement;
  private term: Terminal;
  private fit = new FitAddon();
  private observer: ResizeObserver;
  /** Output up to here is on screen; -1 until the snapshot arrived. */
  private seq = -1;
  private early: Output[] = [];
  private earlyLength = 0;
  private droppedThrough = 0;
  private attaching = false;
  private disposed = false;
  private generation = 0;
  private snapshotTimer?: ReturnType<typeof setTimeout>;
  /** History is being drawn: what xterm answers meanwhile is not sent (see onData). */
  private replaying = 0;
  private resizeFrame = 0;
  private notice: HTMLElement;
  /** null until the first state is known (no "dilanjutkan" on open). */
  private alive: boolean | null = null;
  private sentSize = "";

  /** `imageKey`: the key the session's CLI reads a clipboard picture on (null: a shell). */
  constructor(private id: string, private backend: Backend, className = "", private imageKey: () => string | null = () => null) {
    this.host = document.createElement("div");
    this.host.className = `term ${className}`.trim();
    this.notice = document.createElement("div");
    this.notice.className = "term-notice";
    this.notice.setAttribute("role", "status");
    this.notice.hidden = true;
    this.host.append(this.notice);
    this.term = new Terminal({
      fontFamily: FONT,
      fontSize: 12.5,
      lineHeight: 1.25,
      cursorBlink: true,
      cursorStyle: "block",
      scrollback: 2_000,
      allowProposedApi: false,
      theme: themeFromCss(),
    });
    this.term.loadAddon(this.fit);
    this.term.onData((data) => {
      if (!this.alive || this.disposed) return;
      // xterm answers the queries inside replayed history (Codex asks the
      // terminal's colours at start: OSC 10/11). The CLI stopped waiting long
      // ago, so the answer would arrive as typing, and its leading ESC
      // interrupts the agent's turn. Only live output gets answered.
      if (this.replaying) return;
      void this.backend.write(this.id, data).catch(() => {
        if (!this.disposed) this.warn("Input gagal dikirim. Periksa sesi dan tunggu terminal merespons sebelum mengetik lagi.");
      });
    });
    this.term.onResize(({ cols, rows }) => this.sendSize(cols, rows));
    // Before xterm's own paste (capture): a picture goes to the CLI as its paste-image key.
    this.host.addEventListener("paste", (e) => {
      const key = onlyPicture(e.clipboardData) ? this.imageKey() : null;
      if (!key) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.alive && !this.disposed) void this.backend.write(this.id, key).catch(() => this.warn("Gambar gagal dikirim ke sesi."));
    }, true);
    this.observer = new ResizeObserver(() => this.resize());
  }

  /** Called once the host is in the document (xterm measures its box). */
  mount(): void {
    if (this.disposed) return;
    if (this.term.element) {
      // A hidden session may have resumed while its host had no measurable
      // size. Even a same-size reattachment must resize that new process.
      if (this.alive && !this.sentSize) this.resize();
      return;
    }
    this.term.open(this.host);
    this.loadWebgl();
    this.observer.observe(this.host);
    this.resize();
  }

  private loadWebgl(): void {
    let webgl: WebglAddon | undefined;
    try {
      webgl = new WebglAddon();
      this.term.loadAddon(webgl);
    } catch {
      // WebGL2 may be disabled or unavailable. xterm keeps its DOM renderer.
      webgl?.dispose();
      return;
    }
    const renderer = webgl;
    renderer.onContextLoss(() => renderer.dispose());
  }

  /** Draws what the session shows now, once; live output follows. */
  attach(retry = true): void {
    if (this.disposed || this.seq >= 0 || this.attaching) return;
    this.attaching = true;
    const generation = ++this.generation;
    const current = () => !this.disposed && this.generation === generation;
    const fallback = () => {
      if (!current()) return;
      // Never retain a growing queue behind a failed/hung snapshot request.
      this.generation++;
      clearTimeout(this.snapshotTimer);
      this.attaching = false;
      this.warn("Riwayat terminal belum termuat. Output baru tetap ditampilkan; buka ulang tab untuk mencoba lagi.");
      this.finishAttach(0);
    };
    this.snapshotTimer = setTimeout(fallback, SNAPSHOT_TIMEOUT_MS);
    void this.backend.snapshot(this.id).then(
      (snap) => {
        if (!current()) return;
        clearTimeout(this.snapshotTimer);
        this.attaching = false;
        if (this.droppedThrough > snap.seq && retry) {
          // The queue overflowed after this snapshot was taken. Ask once for
          // a newer ring; retry is bounded even under continuous output.
          this.attach(false);
          return;
        }
        if (this.droppedThrough > snap.seq) this.warn("Sebagian output awal terlewat. Buka ulang tab untuk memuat riwayat terbaru.");
        this.replaying++;
        this.term.write(snap.data, () => { this.replaying--; });
        this.finishAttach(snap.seq);
      },
      fallback,
    );
  }

  feed(o: Output): void {
    if (this.disposed) return;
    if (this.seq < 0) {
      this.early.push(o);
      this.earlyLength += o.data.length;
      while (this.earlyLength > EARLY_LIMIT || this.early.length > EARLY_EVENTS) {
        const dropped = this.early.shift()!;
        this.earlyLength -= dropped.data.length;
        this.droppedThrough = Math.max(this.droppedThrough, dropped.seq);
      }
      return;
    }
    // A resumed session restarts its count: everything new is shown.
    if (o.seq > this.seq || o.seq < this.seq - 4 * 1024 * 1024) {
      this.term.write(o.data);
      this.seq = o.seq;
    }
  }

  setAlive(alive: boolean): void {
    if (this.disposed || this.alive === alive) return;
    if (alive && this.alive === false) {
      // A late snapshot from the previous process must not replace this one.
      this.generation++;
      clearTimeout(this.snapshotTimer);
      this.attaching = false;
      this.clearEarly();
      this.term.write("\r\n\x1b[2m— dilanjutkan —\x1b[22m\r\n");
      this.seq = 0;
    }
    this.alive = alive;
    this.term.options.cursorBlink = alive;
    if (alive) {
      this.sentSize = "";
      this.resize();
    }
  }

  /** Text put into the CLI's input as a paste (files dropped or picked: their paths). */
  paste(text: string): void {
    if (this.disposed || !this.alive || !text) return;
    this.term.paste(text);
    this.term.focus();
  }

  setTheme(theme: ITheme): void {
    this.term.options.theme = theme;
  }

  focus(): void {
    if (!this.disposed && this.host.isConnected) this.term.focus();
  }

  size(): { cols: number; rows: number } {
    return { cols: this.term.cols, rows: this.term.rows };
  }

  dispose(): void {
    this.disposed = true;
    this.generation++;
    clearTimeout(this.snapshotTimer);
    cancelAnimationFrame(this.resizeFrame);
    this.clearEarly();
    this.observer.disconnect();
    this.term.dispose();
  }

  private sendSize(cols: number, rows: number): void {
    const key = `${cols}x${rows}`;
    if (this.disposed || !this.alive || !this.host.isConnected || !this.host.clientWidth || key === this.sentSize) return;
    this.sentSize = key;
    void this.backend.resize(this.id, cols, rows).catch(() => {
      if (this.sentSize === key) this.sentSize = "";
    });
  }

  private resize(): void {
    if (this.disposed || this.resizeFrame) return;
    this.resizeFrame = requestAnimationFrame(() => {
      this.resizeFrame = 0;
      if (this.disposed || !this.host.isConnected || !this.host.clientWidth || !this.host.clientHeight) return;
      try {
        this.fit.fit();
        this.sendSize(this.term.cols, this.term.rows);
      } catch {
        // Not laid out yet; the observer calls again.
      }
    });
  }

  private finishAttach(seq: number): void {
    this.seq = seq;
    const early = this.early;
    this.clearEarly();
    for (const o of early) this.feed(o);
  }

  private clearEarly(): void {
    this.early = [];
    this.earlyLength = 0;
    this.droppedThrough = 0;
  }

  private warn(text: string): void {
    this.notice.textContent = text;
    this.notice.hidden = false;
  }

}
