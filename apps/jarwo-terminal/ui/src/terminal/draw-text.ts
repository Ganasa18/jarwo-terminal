// Text edited in place, back into parts: what is bold or italic, from the DOM.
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
