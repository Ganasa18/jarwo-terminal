// Runs one of the CLI's own commands ("/usage") from the chat and follows what
// it shows: a terminal without a window draws the session's output, and
// model/cli-screen.ts reads the command's part from it. No DOM.
import { Terminal } from "@xterm/xterm";
import type { Backend } from "@app/backend";
import type { Output } from "../api";
import { readScreen } from "../model/cli-screen";

/** Output comes in bursts: read once it pauses. */
const SETTLE_MS = 120;
/** The command list some CLIs show under the box is gone this long after Enter. */
const STARTED_MS = 350;
/** Printed lines are complete by now; what follows belongs to the conversation. */
const PRINTED_MS = 3000;
/** A command that showed nothing by now shows nothing. */
const SILENT_MS = 8000;
/** A panel inside a panel takes one Esc each. */
const MAX_ESC = 3;

const feeds = new Set<(o: Output) => void>();

/** Every session's output, for the command that is being followed (app/bootstrap.ts). */
export function feedCliCommands(o: Output): void {
  for (const feed of feeds) feed(o);
}

export interface CliCommand {
  name: string;
  text: string;
  /** Its panel takes keys, and must be closed before the CLI takes a message. */
  open: boolean;
  /** It ended without showing anything. */
  silent: boolean;
}

export function useCliCommand(backend: Pick<Backend, "snapshot" | "submit" | "write">, id: string, changed: () => void) {
  let shown: CliCommand | null = null;
  let stop: () => void = () => undefined;
  let look: () => boolean = () => false;
  let appKeys: () => boolean = () => false;

  const drop = () => {
    stop();
    shown = null;
  };

  async function run(command: string): Promise<void> {
    await close();
    const mine: CliCommand = { name: command, text: "", open: false, silent: false };
    shown = mine;
    changed();
    const early: Output[] = [];
    let seq = -1;
    let term: Terminal | null = null;
    let timer = 0;
    let silence = 0;
    let before: string[] = [];
    let sentAt = 0;
    let openAt = 0;
    const feed = (o: Output) => {
      if (o.id !== id) return;
      if (seq < 0) return void early.push(o);
      if (o.seq <= seq) return;
      seq = o.seq;
      term?.write(o.data, later);
    };
    const end = () => {
      feeds.delete(feed);
      clearTimeout(timer);
      clearTimeout(silence);
      term?.dispose();
      term = null;
      stop = () => undefined;
      look = () => false;
      appKeys = () => false;
    };
    const rows = () => {
      const buffer = term!.buffer.active;
      return Array.from({ length: buffer.length }, (_, y) => buffer.getLine(y)?.translateToString(true) ?? "");
    };
    const read = () => {
      if (!term || !sentAt) return;
      const wait = sentAt + STARTED_MS - Date.now();
      if (wait > 0) return later(wait);
      const screen = readScreen(before, rows(), term.buffer.active.baseY);
      // Closed from the panel itself, or in Terminal.
      if (openAt && !screen.open) {
        drop();
        return changed();
      }
      if (screen.open && screen.text) openAt ||= Date.now();
      if (screen.text !== mine.text || screen.open !== mine.open) {
        mine.text = screen.text;
        mine.open = screen.open;
        changed();
      }
      if (!screen.open && Date.now() - sentAt > PRINTED_MS) return mine.text ? end() : undefined;
      if (!screen.open) later(PRINTED_MS);
    };
    function later(ms: unknown = SETTLE_MS): void {
      clearTimeout(timer);
      timer = setTimeout(read, typeof ms === "number" ? ms : SETTLE_MS) as unknown as number;
    }
    stop = end;
    look = () => !!term && readScreen(before, rows(), term.buffer.active.baseY).open;
    appKeys = () => !!term?.modes.applicationCursorKeysMode;
    feeds.add(feed);
    try {
      const snap = await backend.snapshot(id);
      if (shown !== mine) return;
      term = new Terminal({ cols: snap.cols || 120, rows: snap.rows || 30, scrollback: 10_000 });
      await new Promise<void>((done) => term!.write(snap.data, done));
      seq = snap.seq;
      if (shown !== mine) return;
      for (const o of early) feed(o);
      await new Promise<void>((done) => term!.write("", done));
      if (shown !== mine) return;
      before = rows();
      await backend.submit(id, command);
      if (shown !== mine) return;
      sentAt = Date.now();
      silence = setTimeout(() => {
        if (mine.text) return;
        end();
        mine.silent = true;
        changed();
      }, SILENT_MS) as unknown as number;
      later(STARTED_MS);
    } catch (error) {
      if (shown === mine) drop();
      changed();
      throw error;
    }
  }

  /** Esc for as long as the CLI shows the panel; never one more, which would stop the agent's turn. */
  async function close(): Promise<void> {
    if (!shown) return;
    const mine = shown;
    for (let n = 0; mine.open && n < MAX_ESC && shown === mine && look(); n++) {
      await backend.write(id, "\x1b");
      for (let i = 0; i < 10 && shown === mine && look(); i++) await new Promise((r) => setTimeout(r, 100));
    }
    if (shown === mine) {
      drop();
      changed();
    }
  }

  return {
    get shown() { return shown; },
    run,
    close,
    /** A key for the open panel (its tabs, list or scrolling): whether it was taken. */
    key(name: string): boolean {
      const arrow = { ArrowUp: "A", ArrowDown: "B", ArrowRight: "C", ArrowLeft: "D" }[name];
      const data = arrow ? `\x1b${appKeys() ? "O" : "["}${arrow}` : { Enter: "\r", PageUp: "\x1b[5~", PageDown: "\x1b[6~" }[name];
      if (!data || !shown?.open || !look()) return false;
      void backend.write(id, data).catch(() => undefined);
      return true;
    },
    /** Leaves the CLI as it is (the owner goes on in Terminal, or the view closes). */
    leave() {
      if (!shown) return;
      drop();
      changed();
    },
  };
}
