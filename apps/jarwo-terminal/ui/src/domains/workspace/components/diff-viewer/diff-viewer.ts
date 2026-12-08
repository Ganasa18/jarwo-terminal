// The diff viewer (like GitKraken's, in the app's colours): a file's change
// as Hunk, Split or Inline, or the file itself (File view) with Blame. Its
// top and bar redraw with every read of git; the lines only when what they
// show changed, so the scroll stays where it was.
import { el } from "@shared/helpers/dom";
import { getLang } from "@shared/i18n/index";
import { changeStarts, parseDiff, type DiffFile } from "../../model/diff-rows";
import type { Drawn, ViewerCtx, ViewerInput } from "./context";
import { barRow } from "./parts/bar";
import { fileView } from "./parts/file-view";
import { headRow } from "./parts/head";
import { splitView } from "./parts/split";
import { hunkView, inlineView } from "./parts/unified";

/** Narrower than this, Split falls back to Inline and the top wraps. */
const SPLIT_MIN = 640;

export interface DiffViewer {
  root: HTMLElement;
  update(input: ViewerInput): void;
}

export function diffViewer(ctx: ViewerCtx): DiffViewer {
  const root = el("div", "dv");
  const head = el("div", "dv-head");
  const bar = el("div", "dv-bar");
  const body = el("div", "dv-body");
  root.append(head, bar, body);
  let input: ViewerInput | null = null;
  let parsed: { text: string; file: DiffFile; drawn: Drawn } | null = null;
  let drawn = "";
  /** What the lines were last drawn from (a new read of the same text keeps them). */
  let last: { text: string; blame: unknown } = { text: "", blame: null };
  let narrow = false;
  let at = 0;
  /** Unchanged runs opened in Split (by their first line). */
  const open = new Set<number>();

  new ResizeObserver(() => {
    const now = root.clientWidth > 0 && root.clientWidth < SPLIT_MIN;
    if (now === narrow) return;
    narrow = now;
    root.classList.toggle("narrow", narrow);
    paint();
  }).observe(root);

  function parse(text: string) {
    if (parsed?.text === text) return parsed;
    const file = parseDiff(text.startsWith("! ") ? "" : text);
    const starts = new Map(changeStarts(file.lines).map((i, n) => [file.lines[i], n] as const));
    open.clear();
    at = 0;
    parsed = { text, file, drawn: { lines: file.lines, starts } };
    return parsed;
  }

  function jump(change: number): void {
    const count = parsed?.drawn.starts.size ?? 0;
    if (!count) return;
    at = (change + count) % count;
    paint();
    body.querySelector(`[data-chg="${at}"]`)?.scrollIntoView({ block: "center" });
  }

  function lines(text: string, mode: string): HTMLElement {
    const v = ctx.view.state.value;
    const { file, drawn: d } = parse(text);
    if (input!.loading) return el("div", "dv-msg", "Memuat diff…");
    if (text.startsWith("! ")) return el("div", "dv-msg err no-i18n", text.slice(2));
    if (file.note) return el("div", "dv-msg no-i18n", file.note);
    if (!file.lines.length) return el("div", "dv-msg", "Tidak ada perbedaan teks.");
    if (v.look === "file") return fileView(ctx.store, d, v.blame && !v.past ? v.blameOf : null);
    if (mode === "split") {
      const labels: [string, string] = input!.commit ? [`Sebelum · ${input!.badge}^`, `Sesudah · ${input!.badge}`] : ["Sebelum · HEAD", "Sesudah · belum di-commit"];
      return splitView(d, labels, open, (from) => {
        open.add(from);
        drawn = "";
        paint();
      });
    }
    return mode === "hunk" ? hunkView(d) : inlineView(d, jump);
  }

  function paint(): void {
    if (!input) return;
    const v = ctx.view.state.value;
    const text = v.past ? v.pastDiff : input.diff;
    const shown: ViewerInput = v.past ? { ...input, diff: text, loading: !text, badge: v.past.slice(0, 7), commit: true, include: undefined } : input;
    const mode = narrow && v.mode === "split" ? "inline" : v.mode;
    const { file, drawn: d } = parse(text);
    const firstNew = d.lines.find((l) => l.kind === "add")?.new ?? 0;
    head.replaceChildren(...headRow(ctx, shown, v, firstNew));
    bar.replaceChildren(...barRow(ctx, v, file, { mode, narrow, at, count: d.starts.size, go: (step) => jump(at + step) }));
    const blame = v.look === "file" && v.blame && !v.past ? v.blameOf : null;
    const key = [shown.loading, v.look, mode, open.size, getLang()].join("|");
    if (key === drawn && last.text === text && last.blame === blame) return;
    drawn = key;
    last = { text, blame };
    body.replaceChildren(lines(text, mode));
  }

  return {
    root,
    update(next) {
      input = next;
      paint();
    },
  };
}
