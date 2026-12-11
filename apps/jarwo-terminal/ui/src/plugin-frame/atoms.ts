// The state of a components panel: atoms, what they were last time, and the
// moment to draw again.
import type { Bridge } from "./bridge";
import { textOf } from "./bridge";
import type { facade } from "./facade";

type Persist = "memory" | "plugin" | "workspace" | "storage";
interface AtomOptions<T> {
  persist?: Persist;
  version?: number;
  migrate?: (stored: unknown, fromVersion: number) => T;
}

export interface Atom<T> {
  readonly __atom: true;
  key: string;
  initial: T;
  value: T;
  options: AtomOptions<T>;
  /** A derived one: how it is worked out. */
  from?: () => T;
  /** A save is on its way. */
  timer: number;
}

const kept = new Set<Atom<unknown>>();
let rendering = false;
let seen = new Set<Atom<unknown>>();
let changed: () => void = () => {};
let persister: ((atom: Atom<unknown>) => void) | null = null;
let loader: ((atoms: Atom<unknown>[]) => Promise<void>) | null = null;

export function atom<T>(first: string | T, initial?: T, options: AtomOptions<T> = {}): Atom<T> {
  const named = arguments.length > 1;
  const start = (named ? initial : first) as T;
  const made: Atom<T> = { __atom: true, key: named ? String(first) : "", initial: start, value: start, options: named ? options : {}, timer: 0 };
  const persist = made.options.persist ?? "memory";
  if (named && persist !== "memory") {
    kept.add(made as Atom<unknown>);
    // Made after the start: its value arrives a moment later.
    if (loader) void loader([made as Atom<unknown>]).then(changed);
  }
  return made;
}

export function derived<T>(from: () => T): Atom<T> {
  return { __atom: true, key: "", initial: undefined as T, value: undefined as T, options: {}, from, timer: 0 };
}

export function read<T>(a: Atom<T>): T {
  if (rendering) seen.add(a as Atom<unknown>);
  return a.from ? a.from() : a.value;
}

export function set<T>(a: Atom<T>, value: T): void {
  if (rendering) throw new Error("set() dan update() tidak boleh dipanggil saat menggambar");
  if (a.from) throw new Error("atom derived tidak bisa diubah");
  if (Object.is(a.value, value)) return;
  a.value = value;
  if (kept.has(a as Atom<unknown>)) persister?.(a as Atom<unknown>);
  if (seen.has(a as Atom<unknown>)) changed();
}

export function update<T>(a: Atom<T>, next: (previous: T) => T): void {
  set(a, next(a.value));
}

/** Draws, noting which atoms were read. */
export function drawing(run: () => void): void {
  seen = new Set();
  rendering = true;
  try {
    run();
  } finally {
    rendering = false;
  }
}

/** Anything drawn may be out of date: draw it again. */
export const redraw = (): void => changed();
export const onChange = (run: () => void): void => void (changed = run);

interface Stored {
  v: number;
  d: unknown;
}

function restore(a: Atom<unknown>, stored: Stored | undefined): void {
  const version = a.options.version ?? 0;
  if (!stored) a.value = a.initial;
  else if (stored.v === version) a.value = stored.d;
  else {
    try {
      a.value = a.options.migrate ? a.options.migrate(stored.d, stored.v) : a.initial;
    } catch {
      a.value = a.initial;
    }
  }
}

/** Brings back what the atoms held, and keeps them from here on. */
export async function keepAtoms(bridge: Bridge, orca: ReturnType<typeof facade>): Promise<void> {
  let workspace = bridge.init.workspace;
  const scopeOf = (a: Atom<unknown>): string | null => (a.options.persist === "workspace" ? workspace : "plugin");

  const save = (a: Atom<unknown>): void => {
    clearTimeout(a.timer);
    a.timer = 0;
    const scope = scopeOf(a);
    const done = a.options.persist === "storage" ? orca.storage.set(a.key, a.value) : scope ? bridge.call("atoms.set", { scope, key: a.key, value: { v: a.options.version ?? 0, d: a.value } }) : null;
    done?.catch((e) => bridge.fail(`${a.key}: ${textOf(e)}`));
  };
  persister = (a) => {
    clearTimeout(a.timer);
    a.timer = window.setTimeout(() => save(a), 250);
  };
  loader = async (atoms) => {
    const scopes = new Set(atoms.filter((a) => a.options.persist !== "storage").map(scopeOf).filter((s): s is string => !!s));
    const values = new Map<string, Record<string, Stored>>();
    await Promise.all([...scopes].map(async (scope) => values.set(scope, ((await bridge.call("atoms.get", { scope })) as { values: Record<string, Stored> }).values)));
    await Promise.all(
      atoms.map(async (a) => {
        if (a.options.persist === "storage") {
          const stored = await orca.storage.get(a.key);
          if (!a.timer) a.value = stored === null || stored === undefined ? a.initial : stored;
        } else if (!a.timer) restore(a, values.get(scopeOf(a) ?? "")?.[a.key]);
      }),
    );
  };
  const load = (atoms: Atom<unknown>[]): Promise<void> => loader!(atoms).catch((e) => bridge.fail(textOf(e)));

  bridge.hear("change:storage", ({ key }: { key: string }) => {
    const mine = [...kept].filter((a) => a.options.persist === "storage" && a.key === key && !a.timer);
    if (mine.length) void load(mine).then(redraw);
  });
  bridge.hear("workspace", (id: string | null) => {
    if (id === workspace) return;
    const mine = [...kept].filter((a) => a.options.persist === "workspace");
    for (const a of mine) if (a.timer) save(a);
    workspace = id;
    if (mine.length) void load(mine).then(redraw);
  });
  window.addEventListener("pagehide", () => kept.forEach((a) => a.timer && save(a)));
  if (kept.size) await load([...kept]);
}
