// A spec document's first page for the Chat card's picture, as plain blocks
// (no DOM): the title, headings, paragraphs, list items and table rows, with
// Markdown's marks taken off. components/doc-picture draws them.

export type PageBlock =
  | { t: "title" | "heading" | "text" | "item" | "quote" | "row"; text: string }
  | { t: "diagram" }
  | { t: "gap" };

/** `**a**`, `` `a` ``, `[a](b)`, `_a_` → `a`. */
export function plain(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/<[^>]+>/g, "")
    .trim();
}

/** The blocks in order; a fenced block is one `diagram` (mermaid) or left out. */
export function pageBlocks(markdown: string): PageBlock[] {
  const out: PageBlock[] = [];
  const lines = markdown.replace(/\r\n?/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "").split("\n");
  let fence = "";
  for (const raw of lines) {
    const line = raw.trimEnd();
    const open = /^\s*(```|~~~)\s*(\S*)/.exec(line);
    if (open) {
      if (!fence) {
        fence = open[1];
        if (open[2].toLowerCase() === "mermaid") out.push({ t: "diagram" });
      } else if (line.trim().startsWith(fence)) fence = "";
      continue;
    }
    if (fence) continue;
    const text = line.trim();
    if (!text) {
      if (out.length && out[out.length - 1].t !== "gap") out.push({ t: "gap" });
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = /^#\s+(.+)/.exec(text))) out.push({ t: out.some((b) => b.t === "title") ? "heading" : "title", text: plain(m[1]) });
    else if ((m = /^#{2,6}\s+(.+)/.exec(text))) out.push({ t: "heading", text: plain(m[1]) });
    else if (/^\|?\s*:?-{2,}/.test(text)) continue;
    else if (text.startsWith("|")) out.push({ t: "row", text: text.replace(/^\||\|$/g, "").split("|").map(plain).filter(Boolean).join(" · ") });
    else if ((m = /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)/.exec(text))) out.push({ t: "item", text: plain(m[1]) });
    else if ((m = /^>\s?(.*)/.exec(text))) out.push({ t: "quote", text: plain(m[1]) });
    else if (/^(-{3,}|\*{3,})$/.test(text)) continue;
    else out.push({ t: "text", text: plain(text) });
  }
  while (out.length && out[out.length - 1].t === "gap") out.pop();
  return out.filter((b) => b.t === "gap" || b.t === "diagram" || b.text);
}
