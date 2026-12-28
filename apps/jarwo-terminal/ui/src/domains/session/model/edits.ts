// What an agent changed, waiting for the owner to accept it or put it back
// (backend: routes/ws/review/edits.rs): the shapes, a patch cut into its
// parts, and the colours of a line of code. No DOM.

export type EditAct = "keep" | "revert" | "undo";

export interface AgentEdit {
  path: string;
  state: "new" | "edit" | "gone";
  add: number;
  del: number;
  /** Places in the file that changed. */
  parts: number;
  /** Names the change as it is now: a decision goes with it. */
  stamp: string;
  did: "" | "kept" | "reverted";
  can_revert: boolean;
  /** The file is not as the agent left it. */
  changed: boolean;
  /** Outside the session's folder. */
  outside: boolean;
  /** A part of it was decided: that can be undone. */
  touched: boolean;
  /** Made by the turn that still runs. */
  running?: boolean;
}

export interface EditList {
  files: AgentEdit[];
  /** A card's worker: the board decides, here it is only read. */
  locked: boolean;
  /** Changed files Git sees that no record names. */
  others?: number;
  /** Files "all" left alone, because they changed since. */
  left?: number;
}

export interface EditDiff {
  patch: string;
  stamp: string;
  truncated?: boolean;
  /** Its parts can be decided one by one. */
  parts: boolean;
  /** A file with secrets: only its name shows. */
  hidden?: boolean;
  /** What changed since the agent left it. */
  newer?: string;
}

export interface PatchLine { kind: "+" | "-" | " "; no: number; text: string }
export interface PatchPart { line: number; title: string; lines: PatchLine[] }

export const editKey = (e: Pick<AgentEdit, "path" | "running">): string => (e.running ? "~" : "") + e.path;
export const waiting = (list: EditList): AgentEdit[] => list.files.filter((f) => !f.did && !f.running);

export function patchParts(patch: string): PatchPart[] {
  const out: PatchPart[] = [];
  let old = 0, now = 0;
  for (const row of patch.split("\n")) {
    const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(row);
    if (head) {
      old = Number(head[1]);
      now = Number(head[2]);
      out.push({ line: now || old || 1, title: head[3].trim(), lines: [] });
      continue;
    }
    const kind = row[0];
    if (!out.length || (kind !== "+" && kind !== "-" && kind !== " ")) continue;
    out[out.length - 1].lines.push({ kind, no: kind === "-" ? old : now, text: row.slice(1).replace(/\r$/, "") });
    if (kind !== "+") old++;
    if (kind !== "-") now++;
  }
  return out;
}

/** The edit a path of the transcript means: that one is absolute, the list's is relative to the session's folder. */
export function editOf(list: EditList, path: string, root: string): AgentEdit | undefined {
  const flat = (p: string) => p.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
  const wanted = flat(path), folder = flat(root).replace(/\/$/, "") + "/";
  return list.files.find((f) => wanted === flat(f.path) || (!f.outside && wanted === folder + flat(f.path)));
}

export interface Token { text: string; as: "" | "word" | "text" | "num" | "note" | "type" | "call" }

const WORDS = new Set(("abstract as async await break case catch class const continue crate def default del delete do dyn elif else enum export extends extern False final finally fn for from func function get if impl implements import in instanceof interface is lambda late let loop match mod move mut namespace new None not null or and pass package private protected pub public raise ref required return self set static struct super switch this throw trait True true false try type typeof use using val var void where while with yield select insert update create table begin end then fi echo").split(" "));
const TYPES = new Set("str string bool boolean int double float num number any object never unknown char byte usize isize u8 u16 u32 u64 i8 i16 i32 i64 f32 f64 dynamic".split(" "));
const HASH = new Set("py rb sh bash ps1 psm1 yml yaml toml ini conf env cfg mk dockerfile makefile gitignore r pl".split(" "));
const DASH = new Set("sql lua hs elm".split(" "));
const PLAIN = new Set("md mdx txt log csv svg".split(" "));

/** A line in colours, near enough for reading a change: strings and comments over several lines are not followed. */
export function paint(text: string, path: string): Token[] {
  const name = path.split("/").pop()!.toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop()! : name;
  if (PLAIN.has(ext) || text.length > 2000) return [{ text, as: "" }];
  const note = HASH.has(ext) ? "#.*" : DASH.has(ext) ? "--.*" : "//.*|/\\*.*?(?:\\*/|$)|^\\s*\\*(?:\\s.*|/)?$|<!--.*?(?:-->|$)";
  const token = new RegExp(`(${note})|("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)`, "g");
  const out: Token[] = [];
  const put = (part: string, as: Token["as"]) => {
    const last = out[out.length - 1];
    if (!part) return;
    if (last && last.as === as) last.text += part;
    else out.push({ text: part, as });
  };
  let at = 0;
  for (const m of text.matchAll(token)) {
    put(text.slice(at, m.index), "");
    at = m.index + m[0].length;
    const word = m[0];
    put(word, m[1] !== undefined ? "note" : m[2] !== undefined ? "text" : m[3] !== undefined ? "num"
      : WORDS.has(word) ? "word" : TYPES.has(word) || /^[A-Z]/.test(word) ? "type" : /^!?\(/.test(text.slice(at)) ? "call" : "");
  }
  put(text.slice(at), "");
  return out;
}
