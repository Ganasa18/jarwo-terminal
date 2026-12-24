// The choice a CLI waits for on its screen: an agent's question, a permission,
// a trust prompt, a model picker. Read from the rows of the screen, since no
// CLI reports all of them another way. Made from the screens of Claude Code
// 2.1.334, Codex 0.179.0 and Pi 0.85.1; OpenCode marks its choice only with a
// background colour (opencode-menu.ts). The phone reads the same screens
// (jarwo-terminal-mobile, screen_reader.dart). No DOM.

export interface CliOption {
  name: string;
  about: string;
  tag: "" | "recommended" | "current";
  ticked: boolean;
  /** Rows the chat has another place for: its box, the send button, ×. */
  role: "" | "typed" | "submit" | "chat";
  /** What picks it, where that is not the cursor moved there and Enter. */
  keys?: string[];
  /** A typed answer is written only after Enter on its row. */
  opens?: boolean;
}

export interface CliMenu {
  /** `confirm`: whether to trust a folder, the "yes" at [yes]. */
  kind: "choice" | "multiple" | "confirm";
  title: string;
  about: string;
  options: CliOption[];
  /** The option the CLI's cursor is on. */
  selected: number;
  yes: number;
  /** The options stand beside each other: left and right move the cursor. */
  across?: boolean;
}

const OPTION = /^([❯›>▶]\s*)?(\d)[.)]\s+(.+)$/;
const RULE = /^[─━═╌▔]{2,}.*[─━═╌▔]{6,}$/;
/** Claude's lines around the command or the file a permission is about. */
const DASHES = /^╌{8,}$/;
/** What says that keys answer the screen. "esc to interrupt" is an agent at work. */
const HINT = /\benter\b\s+(?:to\s+)?(?:select|confirm|continue|submit|save|set|open)\b|\besc(?:ape)?\b[^·•]*\b(?:cancel|back|skip|exit)\b/i;
/** Claude's tabs over its questions. */
const TABS = /^(?:←\s+)?[☐☒]\s+\S/;
const TICK = /^\[([^\]])\]\s*/;
const SUBMIT = /^([❯›>▶]\s*)?Submit$/;
const CURSOR = /^[→❯›]\s+/;

const bare = (row: string) => row.replace(/^\s*[│┃]\s?|\s*[│┃]\s*$/g, "").trim();
const indent = (row: string) => row.length - row.trimStart().length;

function option(text: string, about = ""): CliOption {
  let name = text.trim();
  let ticked = false;
  const tick = TICK.exec(name);
  if (tick) {
    ticked = tick[1] !== " ";
    name = name.slice(tick[0].length).trim();
  }
  // The tick of the option in use stands after its name or its description.
  const current = /[✔✓]|\(current\)/i.test(name);
  name = name.replace(/\s*[✔✓]\s*$/, "").replace(/\s*[✔✓]\s*/g, "  ").trim();
  // A description beside the name, set off by a gap.
  const [first, ...beside] = name.split(/\s{2,}/);
  name = first;
  const tag = current ? "current" : /\(recommended\)/i.test(name) ? "recommended" : "";
  name = name.replace(/\s*\((?:recommended|current)\)/gi, "").trim();
  const role = /^Type something\.?$/.test(name) ? "typed" : name === "Chat about this" ? "chat" : "";
  return { name, about: [...beside, about].filter(Boolean).join(" "), tag, ticked, role };
}

/** What the dialog says over its options at [from]. */
function saying(rows: string[], from: number): { title: string; about: string } {
  const lines: string[] = [];
  /** How many of them stand together, nearest the options. */
  let near = 0;
  let rule = false;
  let dashes = false;
  for (let i = from - 1; i >= Math.max(0, from - (dashes ? 80 : 24)); i--) {
    const line = bare(rows[i]);
    if (DASHES.test(line)) {
      dashes = true;
      continue;
    }
    if ((rule = RULE.test(line))) break;
    if (TABS.test(line)) {
      // A long question wraps, and the last tab lists the answers given.
      const text = lines.reduce((a, l) => a + (a ? (/^[●→]/.test(l) ? "\n" : " ") : "") + l, "");
      const [title, ...about] = text.split("\n");
      return { title, about: about.join("\n") };
    }
    if (!line) near ||= lines.length;
    // A list's filter ("> gpt") is no title.
    else if (line !== "Security guide" && !line.startsWith(dashes ? "Tip: " : ">")) lines.unshift(line);
  }
  // Without a rule over it, only what stands nearest belongs to it.
  let asked = -1;
  lines.forEach((l, i) => { if (l.endsWith("?")) asked = i; });
  near ||= lines.length;
  // Taller than the screen, its top is gone: show all that is left of it.
  if (!rule && !dashes) return asked >= 0 && lines.length - asked <= 10 ? { title: lines[asked], about: lines.slice(asked + 1).join("\n") } : { title: lines[lines.length - near] ?? "", about: near > 1 ? lines.slice(1 - near).join("\n") : "" };
  if (lines[0]?.endsWith(":") && lines.length > 1) return { title: lines.slice(0, 2).join(" "), about: lines.slice(2).join("\n") };
  if (asked >= 0 && asked === lines.length - 1) return { title: lines[asked], about: lines.slice(0, -1).join("\n") };
  return { title: lines[0] ?? "", about: lines.slice(1).join("\n") };
}

interface Found { options: CliOption[]; selected: number; start: number; multiple: boolean; models?: boolean }

/** Numbered options; descriptions and a rule may stand between them. */
function numbered(rows: string[]): Found | null {
  const options: CliOption[] = [];
  let details: string[] = [];
  let selected = -1;
  let start = -1;
  let next = 0;
  let multiple = false;
  let hinted = false;
  const add = (o: CliOption, cursor: boolean) => {
    options.unshift(o);
    if (selected >= 0) selected++;
    if (cursor) selected = 0;
  };
  for (let i = rows.length - 1; i >= 0; i--) {
    const line = bare(rows[i]);
    const m = OPTION.exec(line);
    if (!m) {
      if (!options.length) continue;
      const submit = SUBMIT.exec(line);
      if (!hinted) break;
      if (submit && TICK.test(OPTION.exec(bare(rows[i - 1] ?? ""))?.[3] ?? "")) add({ name: "Submit", about: "", tag: "", ticked: false, role: "submit" }, !!submit[1]);
      else if (line && !RULE.test(line)) {
        if (indent(rows[i]) < 4) break;
        details.unshift(line);
      }
      continue;
    }
    const number = Number(m[2]);
    if (options.length && number !== next - 1) break;
    if (!options.length) hinted = rows.slice(i + 1).some((r) => HINT.test(r));
    multiple ||= TICK.test(m[3]);
    // A long answer to a permission wraps; it has no description.
    if (/^(?:Yes|No),/.test(m[3])) add(option([m[3], ...details].join(" ")), !!m[1]);
    else add(option(m[3], details.join(" ")), !!m[1]);
    details = [];
    next = number;
    start = i;
    if (number === 1) break;
  }
  if (options.length < 2 || selected < 0 || next !== 1) return null;
  // Without a hint it may be a numbered message of the owner's.
  const known = hinted || /^yes\b/i.test(options[0].name) || options[0].name === "Submit answers";
  return known ? { options, selected, start, multiple } : null;
}

/** Options without numbers, a cursor before one of them. */
function pointed(rows: string[]): Found | null {
  let at = rows.length - 1;
  while (at >= 0 && (!CURSOR.test(rows[at].trim()) || OPTION.test(bare(rows[at])))) at--;
  if (at < 0) return null;
  const ends = (r: string | undefined) => r === undefined || !r.trim() || RULE.test(r.trim()) || /^(?:\(\d+\/\d+\)|>.*)$/.test(r.trim());
  let first = at;
  let last = at;
  while (!ends(rows[first - 1])) first--;
  while (!ends(rows[last + 1])) last++;
  if (!rows.slice(last + 1, last + 9).some((r) => HINT.test(r))) return null;
  const lines: string[] = [];
  let selected = 0;
  for (let i = first; i <= last; i++) {
    // Options stand right of the cursor; a long one wraps back under it.
    if (i !== at && indent(rows[i]) <= indent(rows[at])) {
      if (!lines.length) return null;
      lines[lines.length - 1] += ` ${rows[i].trim()}`;
      continue;
    }
    if (i === at) selected = lines.length;
    lines.push(rows[i].trim().replace(CURSOR, ""));
  }
  if (lines.length < 2) return null;
  // Pi lists models with their provider, under a line that names no question.
  const models = lines.every((l) => /\[[^\]]+\]/.test(l));
  return { models, options: lines.map((l) => option(l.replace(/\s*\[([^\]]+)\]/, "  $1").replace(/\s+·\s+/g, " · "))), selected, start: first, multiple: false };
}

/** The menu open on the screen's [rows], or null. */
export function cliMenu(rows: string[]): CliMenu | null {
  const found = numbered(rows) ?? pointed(rows);
  if (!found) return null;
  const { options, selected, start, multiple } = found;
  const { title, about } = found.models ? { title: "Select model", about: "" } : saying(rows, start);
  const yes = options.findIndex((o) => /^yes\b/i.test(o.name));
  const all = [title, about, ...options.map((o) => o.name)].join(" ");
  if (options.length === 2 && yes >= 0 && /\btrust\b/i.test(all)) return { kind: "confirm", title, about, options, selected, yes };
  return { kind: multiple ? "multiple" : "choice", title, about, options, selected, yes: -1 };
}

/** The same question with the same options, wherever its cursor and ticks are. */
export const sameMenu = (a: CliMenu, b: CliMenu) =>
  a.kind === b.kind && a.title === b.title && a.options.length === b.options.length && a.options.every((o, i) => o.name === b.options[i].name);
