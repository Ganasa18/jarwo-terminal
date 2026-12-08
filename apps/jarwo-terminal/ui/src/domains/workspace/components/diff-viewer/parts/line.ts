// One line of code in the viewer: its numbers, its sign and its text, the
// changed words marked. Shared by the Hunk, Split, Inline and File views.
import { el } from "@shared/helpers/dom";
import type { DiffLine } from "../../../model/diff-rows";
import type { Drawn } from "../context";

export function num(n: number): HTMLElement {
  return el("span", "dv-no", n ? String(n) : "");
}

export function sign(l: DiffLine | null): HTMLElement {
  return el("span", "dv-sg", l?.kind === "add" ? "+" : l?.kind === "del" ? "−" : "");
}

/** The text, with <mark> around the words that changed. */
export function code(l: DiffLine): HTMLElement {
  const c = el("code", "");
  if (!l.words?.length) {
    c.textContent = l.text || " ";
    return c;
  }
  let at = 0;
  for (const [from, to] of l.words) {
    if (from > at) c.append(l.text.slice(at, from));
    c.append(el("mark", "", l.text.slice(from, to)));
    at = to;
  }
  if (at < l.text.length) c.append(l.text.slice(at));
  return c;
}

/** The row's class for its kind, and its change number when it starts one. */
export function row(cls: string, l: DiffLine | null, d: Drawn): HTMLElement {
  const r = el("div", `${cls}${l && l.kind !== "same" ? ` ${l.kind}` : ""}${l ? "" : " none"}`);
  const start = l ? d.starts.get(l) : undefined;
  if (start !== undefined) r.dataset.chg = String(start);
  return r;
}

/** A unified line: old number, new number, sign, text. */
export function unifiedLine(l: DiffLine, d: Drawn): HTMLElement {
  const r = row("dv-l", l, d);
  r.append(num(l.old), num(l.new), sign(l), code(l));
  return r;
}

/** "⇕ 22 baris sama": a fold; `open` shows them (null = it only says so). */
export function fold(count: number, open: (() => void) | null, cls = ""): HTMLElement {
  const b = el(open ? "button" : "div", `dv-fold${cls ? ` ${cls}` : ""}`);
  if (open) {
    (b as HTMLButtonElement).type = "button";
    b.title = "Tampilkan baris ini";
    b.addEventListener("click", open);
  }
  b.append(el("span", "ic", "⇕"), el("span", "", count === 1 ? "1 baris sama" : `${count} baris sama`));
  return b;
}
