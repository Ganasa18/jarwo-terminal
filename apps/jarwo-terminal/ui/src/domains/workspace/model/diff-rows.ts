// A unified diff as rows for the Git pane's viewer (components/diff-viewer):
// each line with its old and new number, the words that changed inside a
// changed line, the parts around the changes (hunks) and the rows side by
// side. git is asked for the whole file as context, so every mode (Hunk,
// Split, Inline, File) comes from one diff. No DOM.

export type LineKind = "same" | "add" | "del";

export interface DiffLine {
  kind: LineKind;
  /** 0 where the line is not on that side. */
  old: number;
  new: number;
  text: string;
  /** [from, to) character ranges of the words that changed (a changed line only). */
  words?: [number, number][];
  /** An added line that replaces a removed one (File view marks it "changed"). */
  paired?: boolean;
}

export interface DiffFile {
  lines: DiffLine[];
  add: number;
  del: number;
  /** "Binary files differ" and other notes git gives instead of lines. */
  note: string;
}

const META = /^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode|similarity index|rename (from|to) |copy (from|to) )/;
const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseDiff(text: string): DiffFile {
  const lines: DiffLine[] = [];
  let note = "";
  let [o, n] = [1, 1];
  for (const raw of text.split("\n")) {
    const at = HUNK.exec(raw);
    if (at) {
      [o, n] = [Number(at[1]), Number(at[2])];
      continue;
    }
    if (META.test(raw) || raw.startsWith("\\ ")) continue;
    if (raw.startsWith("Binary files")) {
      note = raw;
      continue;
    }
    const sign = raw[0];
    const body = raw.slice(1).replace(/\r$/, "");
    if (sign === "+") lines.push({ kind: "add", old: 0, new: n++, text: body });
    else if (sign === "-") lines.push({ kind: "del", old: o++, new: 0, text: body });
    else if (sign === " " || (raw === "" && lines.length)) lines.push({ kind: "same", old: o++, new: n++, text: body });
  }
  // git ends with a newline: the empty last "line" is not one.
  const last = lines[lines.length - 1];
  if (last && last.kind === "same" && last.text === "" && !text.endsWith("\n ")) lines.pop();
  markWords(lines);
  return { lines, add: lines.filter((l) => l.kind === "add").length, del: lines.filter((l) => l.kind === "del").length, note };
}

/** Removed lines followed by added ones: the n-th of each is one line changed. */
export function pairs(lines: DiffLine[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < lines.length; ) {
    if (lines[i].kind !== "del") {
      i++;
      continue;
    }
    const from = i;
    while (i < lines.length && lines[i].kind === "del") i++;
    const at = i;
    while (i < lines.length && lines[i].kind === "add") i++;
    for (let k = 0; k < Math.min(at - from, i - at); k++) out.push([from + k, at + k]);
  }
  return out;
}

function markWords(lines: DiffLine[]): void {
  for (const [a, b] of pairs(lines)) {
    lines[b].paired = true;
    const marks = wordMarks(lines[a].text, lines[b].text);
    if (!marks) continue;
    lines[a].words = marks[0];
    lines[b].words = marks[1];
  }
}

const TOKEN = /\w+|\s+|[^\w\s]/g;
/** Longer lines are marked whole: the comparison grows with the square. */
const MAX_TOKENS = 400;

/** The words that differ between two lines; null when too little is alike to mark. */
export function wordMarks(a: string, b: string): [[number, number][], [number, number][]] | null {
  const ta = a.match(TOKEN) ?? [];
  const tb = b.match(TOKEN) ?? [];
  if (!ta.length || !tb.length || ta.length > MAX_TOKENS || tb.length > MAX_TOKENS) return null;
  // Longest common subsequence of tokens, then the ones outside it.
  const w = tb.length + 1;
  const len = new Uint16Array((ta.length + 1) * w);
  for (let i = ta.length - 1; i >= 0; i--)
    for (let j = tb.length - 1; j >= 0; j--)
      len[i * w + j] = ta[i] === tb[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
  const keepA = new Array<boolean>(ta.length).fill(false);
  const keepB = new Array<boolean>(tb.length).fill(false);
  for (let i = 0, j = 0; i < ta.length && j < tb.length; ) {
    if (ta[i] === tb[j]) {
      keepA[i++] = true;
      keepB[j++] = true;
    } else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
    else j++;
  }
  const alike = keepA.reduce((s, k, i) => s + (k && /\S/.test(ta[i]) ? ta[i].length : 0), 0);
  const size = a.replace(/\s/g, "").length + b.replace(/\s/g, "").length;
  if (!size || (alike * 2) / size < 0.4) return null;
  return [ranges(ta, keepA), ranges(tb, keepB)];
}

/** The changed tokens as character ranges; spaces between two changed tokens join them. */
function ranges(tokens: string[], keep: boolean[]): [number, number][] {
  const out: [number, number][] = [];
  let at = 0;
  tokens.forEach((t, i) => {
    const changed = !keep[i] || (/^\s+$/.test(t) && !keep[i - 1] && !keep[i + 1] && i > 0 && i < tokens.length - 1);
    if (changed && !/^\s+$/.test(t)) {
      const prev = out[out.length - 1];
      if (prev && prev[1] === at) prev[1] = at + t.length;
      else out.push([at, at + t.length]);
    } else if (changed && out.length && out[out.length - 1][1] === at) out[out.length - 1][1] = at + t.length;
    at += t.length;
  });
  return out;
}

/** Where each change starts (the index of its first line). */
export function changeStarts(lines: DiffLine[]): number[] {
  return lines.flatMap((l, i) => (l.kind !== "same" && (i === 0 || lines[i - 1].kind === "same") ? [i] : []));
}

export interface Hunk {
  /** [from, to) indexes into the lines. */
  from: number;
  to: number;
  /** "@@ -28,8 +28,11 @@ pub fn save(entry: &Entry)". */
  head: string;
  add: number;
  del: number;
}

/** The changes with `context` lines around them; close ones join. */
export function hunks(lines: DiffLine[], context = 3): Hunk[] {
  const out: Hunk[] = [];
  for (const start of changeStarts(lines)) {
    let end = start;
    while (end < lines.length && lines[end].kind !== "same") end++;
    const from = Math.max(0, start - context);
    const to = Math.min(lines.length, end + context);
    const prev = out[out.length - 1];
    if (prev && from <= prev.to) prev.to = to;
    else out.push({ from, to, head: "", add: 0, del: 0 });
  }
  for (const h of out) {
    const part = lines.slice(h.from, h.to);
    h.add = part.filter((l) => l.kind === "add").length;
    h.del = part.filter((l) => l.kind === "del").length;
    const oldStart = part.find((l) => l.old)?.old ?? 0;
    const newStart = part.find((l) => l.new)?.new ?? 0;
    const where = scope(lines, h.from + part.findIndex((l) => l.kind !== "same"));
    h.head = `@@ -${oldStart},${part.length - h.add} +${newStart},${part.length - h.del} @@${where ? ` ${where}` : ""}`;
  }
  return out;
}

/** The nearest line above a change that starts a block (a function, a class). */
function scope(lines: DiffLine[], at: number): string {
  for (let i = at - 1; i >= 0; i--) {
    const t = lines[i].text;
    if (lines[i].kind !== "del" && /^[A-Za-z_$@#]/.test(t) && !/^(\/\/|#\s|import |use |from )/.test(t)) return t.replace(/\s*\{?\s*$/, "").slice(0, 80);
  }
  return "";
}

export interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

/** Side by side: same lines on both sides, a removed line beside the line that replaced it. */
export function splitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    if (l.kind === "same") {
      rows.push({ left: l, right: l });
      i++;
      continue;
    }
    const dels: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (i < lines.length && lines[i].kind === "del") dels.push(lines[i++]);
    while (i < lines.length && lines[i].kind === "add") adds.push(lines[i++]);
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push({ left: dels[k] ?? null, right: adds[k] ?? null });
  }
  return rows;
}

/** The file in pieces: each hunk, and the unchanged runs between (hunk null). */
export function pieces(lines: DiffLine[], context = 3): { from: number; to: number; hunk: Hunk | null }[] {
  const out: { from: number; to: number; hunk: Hunk | null }[] = [];
  let at = 0;
  for (const h of hunks(lines, context)) {
    if (h.from > at) out.push({ from: at, to: h.from, hunk: null });
    out.push({ from: h.from, to: h.to, hunk: h });
    at = h.to;
  }
  if (at < lines.length) out.push({ from: at, to: lines.length, hunk: null });
  return out;
}
