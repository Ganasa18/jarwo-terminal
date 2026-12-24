// The choice OpenCode waits for on its screen: a permission, its questions and
// the review of their answers. It draws them in a panel of its own colour behind
// a bar, with its cursor as a background only, so this reads colours too. Made
// from the screens of OpenCode 1.19.6; its pickers (/models) are not read. No DOM.
import type { CliMenu, CliOption } from "./cli-menu";

/** A row of the screen: a character and a background colour for every column. */
export interface ColourRow {
  text: string[];
  bg: string[];
}

const HINT = /\benter\s+(?:confirm|submit|toggle)\b/;
const NUMBERED = /^(\d+)\.\s+(?:\[([^\]])\]\s+)?(.+)$/;
const OWN = "Type your own answer";

interface Line { text: string; at: number; row: ColourRow }

/** The lines of the lowest panel, its bar and what stands beside it left out. */
function panel(rows: ColourRow[]): Line[] {
  const lines: Line[] = [];
  for (let y = rows.length - 1; y >= 0; y--) {
    const row = rows[y];
    const bar = row.text.findIndex((c) => c.trim());
    // The owner's messages have the bar too, on the screen's own colour.
    if (bar < 0 || row.text[bar] !== "┃" || row.bg[bar] === row.bg[0]) {
      if (lines.length) break;
      continue;
    }
    let end = bar + 1;
    while (end < row.text.length && row.bg[end] !== row.bg[0]) end++;
    const inside = row.text.slice(bar + 1, end).join("");
    lines.unshift({ text: inside.trim(), at: bar + 1 + (inside.length - inside.trimStart().length), row });
  }
  return lines;
}

const option = (name: string, more: Partial<CliOption> = {}): CliOption => ({ name, about: "", tag: "", ticked: false, role: "", ...more });

/** "Allow once   Allow always   Reject", the one the cursor is on in another colour. */
function buttons(line: Line, title: string, about: string): CliMenu | null {
  const words = line.text.split(/\s+(?:ctrl\+f|⇆)\s/)[0];
  const parts = [...words.matchAll(/\S+(?: \S+)*/g)];
  const colours = parts.map((p) => line.row.bg[line.at + p.index]);
  const selected = colours.findIndex((c) => colours.filter((o) => o === c).length === 1 && c !== line.row.bg[line.at + line.text.length - 1]);
  if (parts.length < 2 || selected < 0) return null;
  return { kind: "choice", title, about, options: parts.map((p) => option(p[0])), selected, yes: -1, across: true };
}

/** The menu open on the screen's [rows], or null. */
export function opencodeMenu(rows: ColourRow[]): CliMenu | null {
  const all = panel(rows);
  let foot = all.length - 1;
  while (foot > 0 && !all[foot].text) foot--;
  if (foot < 1 || !HINT.test(all[foot].text)) return null;
  const lines = all.slice(0, foot).filter((l) => l.text);
  if (!lines.length) return null;
  const first = lines[0].text;

  if (first.startsWith("△")) {
    const title = first.slice(1).trim();
    const body = lines.slice(1).map((l) => l.text);
    // Narrow, the keys stand under the buttons.
    if (/^(?:ctrl\+f|⇆)\s/.test(all[foot].text)) return buttons(lines[lines.length - 1], title, body.slice(0, -1).join("\n"));
    return buttons(all[foot], title, body.join("\n"));
  }

  const review = lines.findIndex((l) => l.text === "Review");
  if (review >= 0 && !/↑↓/.test(all[foot].text)) {
    const about = lines.slice(review + 1).map((l) => l.text).join("\n");
    return { kind: "choice", title: "Review your answers", about, options: [option("Submit answers", { keys: ["\r"] }), option("Cancel", { keys: ["\x1b"] })], selected: 0, yes: -1 };
  }

  const tabs = /⇆/.test(all[foot].text);
  const from = lines.findIndex((l) => NUMBERED.test(l.text) && l.text.startsWith("1."));
  if (from < (tabs ? 2 : 1)) return null;
  const multiple = /\benter\s+toggle\b/.test(all[foot].text);
  const options: CliOption[] = [];
  let selected = -1;
  for (const line of lines.slice(from)) {
    const m = NUMBERED.exec(line.text);
    if (m && Number(m[1]) === options.length + 1) {
      // The bar's column has the panel's colour.
      if (line.row.bg[line.at] !== line.row.bg[line.at - 1]) selected = options.length;
      const name = m[3].replace(/\s*\(recommended\)/i, "");
      options.push(option(name, { ticked: !!m[2]?.trim(), role: name === OWN ? "typed" : "", tag: name === m[3] ? "" : "recommended" }));
    } else if (options.length) {
      const last = options[options.length - 1];
      // An agent often repeats the option as its description.
      if (last.role !== "typed" && line.text !== last.name) last.about = [last.about, line.text].filter(Boolean).join(" ");
    }
  }
  if (selected < 0) return null;
  // Its own answer is opened with Enter, then written.
  for (const o of options) if (o.role === "typed") o.opens = true;
  if (multiple) options.push(option("Submit", { role: "submit", keys: ["\t"] }));
  const title = lines.slice(tabs ? 1 : 0, from).map((l) => l.text).join(" ").replace(/\s*\(select all that apply\)$/, "");
  return { kind: multiple ? "multiple" : "choice", title, about: "", options, selected, yes: -1 };
}
