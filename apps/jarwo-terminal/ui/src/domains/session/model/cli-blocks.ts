// The text of a CLI's command ("/usage") as things to draw: limits, names with
// values, choices, headings and prose. Made from the screens of Claude Code
// 2.1.334, Codex 0.179.0 and Pi 0.85.1; what fits none stays as it was drawn.
// No DOM.

export type CliBlock =
  | { kind: "meter"; label: string; percent: number; left: boolean; note: string }
  | { kind: "rows"; rows: [string, string][] }
  | { kind: "choices"; choices: { name: string; about: string; on: boolean }[] }
  | { kind: "head"; text: string }
  | { kind: "text"; text: string }
  | { kind: "pre"; text: string };

export interface CliBlocks {
  blocks: CliBlock[];
  /** The CLI has more than fits its screen. */
  more: boolean;
}

/** The CLI's own tabs, title and echo of the command: the panel has a title. */
const CHROME = /^(?:(?:Settings\s+Status|Help\s+General|Overview\s+Configuration)\b.*|>_ .*|[❯›>]\s*\/\S+)$/;
/** Its key hints, which the panel's own controls replace. */
const HINT = /\besc\b.*\b(?:close|back|cancel|skip)\b/i;
/** Claude's drawing of the context, left of its numbers. */
const GRID = /^(?:[⛀⛁⛂⛶⛝]\s+){5,}(?:[⛀⛁⛂⛶⛝]$)?/;
const BAR = /^[█▉▊▋▌▍▎▏░▒▓\s]*\s(\d+)% (used|left)$/;
const LIMIT = /^(\S[^:]*):\s+\[[^\]]*\]\s+(\d+)% (used|left)(?:\s+\((.+)\))?$/;
const CONTEXT = /^([\d.]+[kM]?\/[\d.]+[kM]?) tokens \((\d+)%\)$/;
const CHOICE = /^([›❯→])?\s*\d\.\s+(\S.*)$/;
const ROW = /^(\S[^:]{0,27}):\s+(\S.*)$/;
const SHARE = /^(\S.*?)\s{3,}(\d+%|% of usage)$/;
const POINT = /^(\d+%)\s{2,}(\S.*)$/;

/** "Resets 11:30am (Asia/Jakarta)" and "resets 12:12": when. */
const when = (text: string) => text.replace(/^resets?\s+/i, "").replace(/\s*\([A-Z]\w+\/[\w/]+\)$/, "");

export function cliBlocks(text: string): CliBlocks {
  const blocks: CliBlock[] = [];
  let more = false;
  const lines = text.split("\n").flatMap((raw) => {
    const line = raw.replace(/^(\s*)⎿/, "$1 ").trimEnd();
    const words = line.trim();
    if (words === "↓" || words === "↑") more = true;
    return CHROME.test(words) || HINT.test(words) || words === "↓" || words === "↑" ? [] : [line];
  });
  const chosen = lines.some((l) => CHOICE.exec(l.trim())?.[1]);

  let blank = true;
  lines.forEach((line, i) => {
    const words = line.trim().replace(GRID, "").replace(/^[⛀⛁⛂⛶⛝]\s+/, "");
    if (!words || /^[⛀⛁⛂⛶⛝\s]+$/.test(words)) {
      // The drawing beside Claude's list is no gap in it.
      blank ||= !line.trim();
      return;
    }
    const last = blocks[blocks.length - 1];
    const gap = blank;
    blank = false;
    const row = (name: string, value: string) => {
      if (last?.kind === "rows" && !gap) last.rows.push([name, value]);
      else blocks.push({ kind: "rows", rows: [[name, value]] });
    };

    let m: RegExpExecArray | null;
    if ((m = LIMIT.exec(words))) {
      blocks.push({ kind: "meter", label: m[1], percent: Number(m[2]), left: m[3] === "left", note: when(m[4] ?? "") });
    } else if ((m = BAR.exec(line)) || (m = BAR.exec(` ${words}`))) {
      const named = (last?.kind === "head" || last?.kind === "text") && !gap;
      if (named) blocks.pop();
      blocks.push({ kind: "meter", label: named ? last.text : "", percent: Number(m[1]), left: m[2] === "left", note: "" });
    } else if ((m = CONTEXT.exec(words))) {
      blocks.push({ kind: "meter", label: m[1], percent: Number(m[2]), left: false, note: "" });
    } else if (last?.kind === "meter" && !gap && /^resets?\s/i.test(words)) {
      last.note = when(words);
    } else if (chosen && (m = CHOICE.exec(words))) {
      const [name, ...about] = m[2].split(/\s{2,}/);
      const choice = { name, about: about.join(" "), on: !!m[1] };
      if (last?.kind === "choices") last.choices.push(choice);
      else blocks.push({ kind: "choices", choices: [choice] });
    } else if ((m = POINT.exec(words)) || (m = SHARE.exec(words)) || (m = ROW.exec(words))) {
      row(m[1], m[2]);
    } else if (last?.kind === "rows" && !gap && /^\s{4,}/.test(line)) {
      const wrapped = last.rows[last.rows.length - 1];
      wrapped[1] += ` ${words}`;
    } else if (/\S\s{3,}\S/.test(words)) {
      // Columns only read right in the CLI's own spacing.
      if (last?.kind === "pre" && !gap) last.text += `\n${line}`;
      else blocks.push({ kind: "pre", text: line });
    } else if (last?.kind === "pre" && !gap) {
      last.text += `\n${line}`;
    } else if (gap && words.length <= 40 && !/[.!]$/.test(words) && lines[i + 1]?.trim()) {
      blocks.push({ kind: "head", text: words });
    } else if (last?.kind === "text" && !gap) {
      // A line that filled the screen's width goes on in the next one.
      const before = last.text.slice(last.text.lastIndexOf("\n") + 1);
      last.text += `${before.length > 70 ? " " : "\n"}${words}`;
    } else blocks.push({ kind: "text", text: words });
  });
  for (const block of blocks) {
    if (block.kind !== "pre") continue;
    const rows = block.text.split("\n");
    const indent = Math.min(...rows.map((l) => l.length - l.trimStart().length));
    block.text = rows.map((l) => l.slice(indent)).join("\n");
  }
  return { blocks, more };
}
