// A unified diff as plain lines (added, removed, hunk heads; long ones are cut)
// for the editor's file history, and a changed file's row for a commit in the
// Git pane. The Git pane's own diffs go through components/diff-viewer.
import { el } from "@shared/helpers/dom";

const MAX_LINES = 1500;

export function diffBlock(text: string, empty = "Tidak ada perbedaan teks."): HTMLElement {
  const pre = el("pre", "gitp-diff no-i18n");
  if (!text.trim()) {
    pre.classList.remove("no-i18n");
    pre.append(el("span", "dim", empty));
    return pre;
  }
  if (text.startsWith("! ")) {
    pre.append(el("span", "del", text.slice(2)));
    return pre;
  }
  const lines = text.split("\n").filter((l) => !/^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode|similarity index|rename (from|to) )/.test(l));
  for (const line of lines.slice(0, MAX_LINES)) {
    const kind = line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "";
    pre.append(el("span", `ln ${kind}`, line || " "));
  }
  if (lines.length > MAX_LINES) pre.append(el("span", "dim", `… ${lines.length - MAX_LINES} baris lagi`));
  return pre;
}

/** A file's row: its status letter, path, and +/− counts. */
export function fileRow(f: { path: string; status: string; add: number; del: number }, on: boolean, pick: () => void): HTMLElement {
  const row = el("button", `gitp-file${on ? " on" : ""}`);
  row.type = "button";
  row.title = f.path;
  row.append(el("span", `fs ${f.status}`, f.status), el("span", "fp no-i18n", f.path), el("span", "add no-i18n", `+${f.add}`), el("span", "del no-i18n", `−${f.del}`));
  row.addEventListener("click", pick);
  return row;
}
