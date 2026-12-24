// Follows a session's screen for a choice its CLI waits for (model/cli-menu.ts)
// and answers it as a person would: the cursor moved there, then Enter. A
// terminal without a window draws the output, as in use-cli-command.ts. No DOM.
import type { Terminal } from "@xterm/xterm";
import type { Backend } from "@app/backend";
import type { Output } from "../api";
import { cliMenu, sameMenu, type CliMenu } from "../model/cli-menu";
import { opencodeMenu, type ColourRow } from "../model/opencode-menu";
import { followOutput } from "./output-feed";

/** A screen is read once its output pauses, or this long into a stream of it. */
const SETTLE_MS = 120;
const LATEST_MS = 600;
/** Keys sent in one go reach a CLI as one unknown key. */
const KEY_MS = 45;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const write = (term: Terminal, data: string) => new Promise<void>((done) => term.write(data, done));

function screenOf(term: Terminal): string[] {
  const buffer = term.buffer.active;
  return Array.from({ length: term.rows }, (_, y) => buffer.getLine(buffer.baseY + y)?.translateToString(true) ?? "");
}

function coloursOf(term: Terminal): ColourRow[] {
  const buffer = term.buffer.active;
  return Array.from({ length: term.rows }, (_, y) => {
    const line = buffer.getLine(buffer.baseY + y);
    const cells = Array.from({ length: term.cols }, (_, x) => line?.getCell(x));
    return { text: cells.map((c) => c?.getChars() || " "), bg: cells.map((c) => (c ? `${c.getBgColorMode()}:${c.getBgColor()}` : "")) };
  });
}

/** OpenCode's first: its rows hold arrows the other reader could take for a cursor. */
const menuOn = (term: Terminal) => opencodeMenu(coloursOf(term)) ?? cliMenu(screenOf(term));

/** [open]: a terminal of this size, never shown. */
export function useCliMenu(backend: Pick<Backend, "snapshot" | "write">, id: string, changed: () => void, open: (cols: number, rows: number) => Terminal) {
  let shown: CliMenu | null = null;
  let key = "";
  let run = 0;
  let stop: () => void = () => undefined;
  let answering = false;

  const show = (menu: CliMenu | null) => {
    const next = menu ? JSON.stringify(menu) : "";
    if (next === key) return;
    key = next;
    shown = menu;
    changed();
  };

  const fresh = async () => {
    const snap = await backend.snapshot(id);
    const term = open(snap.cols || 120, snap.rows || 30);
    await write(term, snap.data);
    return { term, seq: snap.seq };
  };

  async function start(): Promise<void> {
    stop();
    const mine = ++run;
    const early: Output[] = [];
    let term: Terminal | null = null;
    let seq = -1;
    let timer = 0;
    let since = 0;
    const read = () => {
      since = 0;
      if (term) show(menuOn(term));
    };
    const later = () => {
      since ||= Date.now();
      clearTimeout(timer);
      timer = setTimeout(read, Math.max(0, Math.min(SETTLE_MS, since + LATEST_MS - Date.now()))) as unknown as number;
    };
    const feed = (o: Output) => {
      if (o.id !== id) return;
      if (!term) return void early.push(o);
      if (o.seq <= seq) return;
      seq = o.seq;
      term.write(o.data, later);
    };
    const unfollow = followOutput(feed);
    stop = () => {
      run++;
      unfollow();
      clearTimeout(timer);
      term?.dispose();
      term = null;
      stop = () => undefined;
    };
    try {
      const first = await fresh();
      if (run !== mine) return first.term.dispose();
      ({ term, seq } = first);
      early.forEach(feed);
      later();
    } catch {
      // Not running: nothing to answer.
      if (run === mine) stop();
    }
  }

  /** The screen as it is now still shows [menu]: with its cursor, or null. */
  async function still(menu: CliMenu): Promise<CliMenu | null> {
    const { term } = await fresh();
    const now = menuOn(term);
    term.dispose();
    if (now && sameMenu(now, menu)) return now;
    show(now);
    return null;
  }

  /** Never keys into a screen that moved on: an Enter there could answer something else. */
  async function answer(to: (now: CliMenu) => string[]): Promise<boolean> {
    const menu = shown;
    if (!menu || answering) return false;
    answering = true;
    try {
      const now = await still(menu);
      if (!now) return false;
      const keys = to(now);
      for (const [i, data] of keys.entries()) {
        if (i) await wait(KEY_MS);
        await backend.write(id, data);
      }
      return true;
    } finally {
      answering = false;
    }
  }

  const steps = (now: CliMenu, to: number) => {
    const [back, on] = now.across ? ["\x1b[D", "\x1b[C"] : ["\x1b[A", "\x1b[B"];
    return Array<string>(Math.abs(to - now.selected)).fill(to > now.selected ? on : back);
  };

  return {
    get shown() { return shown; },
    start,
    stop() {
      stop();
      show(null);
    },
    /** Picks an option, or ticks it in a multiple choice. */
    choose: (index: number) => answer((now) => now.options[index].keys ?? [...steps(now, index), "\r"]),
    /** Only moves the CLI's cursor. */
    move: (index: number) => answer((now) => (now.options[index].keys ? [] : steps(now, index))),
    /** An answer in the owner's words. In a multiple choice typing ticks the
     *  row and Enter would untick it; on an empty row Enter drops the question. */
    say(text: string): Promise<boolean> {
      const words = text.replace(/\s*\n\s*/g, " ").trim();
      const at = shown?.options.findIndex((o) => o.role === "typed") ?? -1;
      if (!words || at < 0) return Promise.resolve(false);
      return answer((now) => {
        const opens = now.options[at].opens;
        return [...steps(now, at), ...(opens ? ["\r"] : []), words, ...(now.kind === "multiple" && !opens ? [] : ["\r"])];
      });
    },
    cancel: () => answer(() => ["\x1b"]),
    /** Whether a menu opens soon (after "/model"). */
    async opens(ms: number): Promise<boolean> {
      for (const until = Date.now() + ms; Date.now() < until; await wait(80)) if (shown) return true;
      return !!shown;
    },
  };
}
