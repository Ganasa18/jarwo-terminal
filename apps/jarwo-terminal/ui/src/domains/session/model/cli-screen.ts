// What a CLI's own command ("/usage") put on its screen, told apart from the
// conversation and the input box around it. Two shapes, seen in Claude Code
// 2.1.334, Codex 0.179.0 and Pi 0.85.1: a panel drawn in place of the input
// box until Esc, or lines printed above a box that stays. No DOM.

export interface CliScreen {
  /** A panel is open: the CLI's input box is gone and keys go to the panel. */
  open: boolean;
  /** What the command shows; "" when nothing (yet). */
  text: string;
}

/** A line across the screen; Claude and Pi may write a word in it. */
const RULE = /^─{2,}.*─{10,}$/;
/** The line Claude Code draws over its panel. */
const PANEL_TOP = /^▔{10,}$/;
/** The longest message drawn in the box, and the rows of status under it. */
const BOX_ROWS = 16;
const STATUS_ROWS = 6;

/** The row where the CLI's input box starts, or -1 when none is on screen. */
export function boxTop(rows: string[]): number {
  let bottom = rows.length - 1;
  for (let below = 0; bottom >= 0 && !RULE.test(rows[bottom].trim()); bottom--) {
    if (rows[bottom].trim() && ++below > STATUS_ROWS) return -1;
  }
  for (let top = bottom - 1; top >= 0 && bottom - top <= BOX_ROWS; top--) {
    if (RULE.test(rows[top].trim())) return top;
  }
  return -1;
}

/** Without the blank rows around, the rows that are only a line, and the shared indent. */
function tidy(rows: string[]): string {
  const lines = rows.map((r) => r.trimEnd()).map((r) => (RULE.test(r.trim()) || PANEL_TOP.test(r.trim()) ? "" : r));
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const indent = Math.min(...lines.filter(Boolean).map((l) => l.length - l.trimStart().length));
  return lines.map((l) => l.slice(indent)).join("\n").replace(/\n{3,}/g, "\n\n");
}

/** `before`: all rows when the command was sent; `rows`: all rows now, of which the last from `view` on are on screen. */
export function readScreen(before: string[], rows: string[], view: number): CliScreen {
  const box = boxTop(rows);
  const open = box < 0;
  const end = open ? rows.length : box;
  const known = boxTop(before);
  let start = 0;
  while (start < end && start < (known < 0 ? before.length : known) && rows[start] === before[start]) start++;
  // The CLI redrew everything (its history no longer lines up): only what is on screen.
  if (open || !start) start = Math.max(start, view);
  if (open) {
    const top = rows.map((r) => PANEL_TOP.test(r.trim())).lastIndexOf(true);
    if (top >= start) start = top + 1;
  }
  return { open, text: tidy(rows.slice(start, end)) };
}
