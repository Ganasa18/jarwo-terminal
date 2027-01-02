// Text written in place on the canvas, and back into parts: what is bold or italic, from the DOM.
import type { DrawCanvas } from "../canvas";

export function richRuns(root: HTMLElement): { text: string; bold?: boolean; italic?: boolean }[] {
  const out: { text: string; bold?: boolean; italic?: boolean }[] = [];
  const walkNode = (n: Node, bold: boolean, italic: boolean) => {
    if (n.nodeType === 3) {
      const text = n.textContent ?? "";
      if (!text) return;
      const last = out[out.length - 1];
      if (last && !!last.bold === bold && !!last.italic === italic) last.text += text;
      else out.push({ text, ...(bold ? { bold } : {}), ...(italic ? { italic } : {}) });
      return;
    }
    if (n.nodeType !== 1) return;
    const e = n as HTMLElement;
    const b = bold || e.tagName === "B" || e.tagName === "STRONG" || Number(e.style.fontWeight) >= 600;
    const i = italic || e.tagName === "I" || e.tagName === "EM" || e.style.fontStyle === "italic";
    e.childNodes.forEach((k) => walkNode(k, b, i));
  };
  root.childNodes.forEach((k) => walkNode(k, false, false));
  return out;
}

/** Writing in place: the text node itself becomes editable. */
export function editText(c: DrawCanvas, id: string): void {
  const elm = c.world.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
  const n = c.node(id);
  if (!elm || !n) return;
  c.editing = id;
  c.select(id);
  elm.contentEditable = "true";
  elm.classList.add("dw-editing");
  elm.focus();
  document.getSelection()?.selectAllChildren(elm);
  const done = (keep: boolean) => {
    elm.removeEventListener("blur", onBlur);
    elm.removeEventListener("keydown", onKey);
    c.editing = "";
    const text = elm.innerText.replace(/\n$/, "");
    const runs = richRuns(elm);
    const rich = runs.some((r) => r.bold || r.italic);
    if (keep && (text !== n.text || rich || n.runs)) {
      c.remember();
      n.text = text;
      n.runs = rich ? runs : undefined;
    }
    c.commit();
    c.root.focus();
  };
  const onBlur = () => done(true);
  const onKey = (ev: KeyboardEvent) => {
    ev.stopPropagation();
    if (ev.key === "Escape") done(false);
    else if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) elm.blur();
    // Part of the text: Ctrl+B / Ctrl+I.
    else if ((ev.ctrlKey || ev.metaKey) && (ev.key.toLowerCase() === "b" || ev.key.toLowerCase() === "i")) {
      ev.preventDefault();
      document.execCommand(ev.key.toLowerCase() === "b" ? "bold" : "italic");
    }
  };
  elm.addEventListener("blur", onBlur);
  elm.addEventListener("keydown", onKey);
}
