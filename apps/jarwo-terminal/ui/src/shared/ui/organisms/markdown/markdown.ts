// Markdown as the agents write it (Spec documents): headings, paragraphs,
// lists, tables, quotes, rules and fenced code, with `code`, **bold** and
// *italic* inline. Built as elements, never as HTML from the text, so a
// document cannot run anything in the window.
import { el } from "../../../helpers/dom";
import { t } from "../../../i18n";
import { icon } from "../../atoms/icon/icon";

/** A button that copies `text`, and shows it did. */
export function copyButton(text: string, title: string): HTMLButtonElement {
  const copy = el("button", "copy", "");
  copy.type = "button";
  copy.title = t(title);
  copy.setAttribute("aria-label", copy.title);
  copy.append(icon("M9 9h11v11H9z|M5 15V4h11"));
  copy.onclick = () => void navigator.clipboard.writeText(text).then(() => {
    copy.classList.add("done");
    setTimeout(() => copy.classList.remove("done"), 1200);
  });
  return copy;
}

export function markdown(text: string): HTMLElement {
  const root = el("div", "md");
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```\s*([\w-]*)/);
    if (fence) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) code.push(lines[i++]);
      i++;
      const pre = el("pre", "md-code");
      if (fence[1]) pre.dataset.lang = fence[1];
      pre.append(el("code", "", code.join("\n")), copyButton(code.join("\n"), "Salin kode"));
      root.append(pre);
      continue;
    }
    const head = line.match(/^(#{1,4})\s+(.*)$/);
    if (head) {
      const h = el(`h${head[1].length}` as "h1");
      inline(h, head[2]);
      root.append(h);
      i++;
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      root.append(el("hr"));
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("-")) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const table = el("table", "md-table");
      const tr = el("tr");
      for (const c of cells(line)) inline(tr.appendChild(el("th")), c);
      table.append(tr);
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        const row = el("tr");
        for (const c of cells(lines[i])) inline(row.appendChild(el("td")), c);
        table.append(row);
        i++;
      }
      const wrap = el("div", "md-tablewrap");
      wrap.append(table);
      root.append(wrap);
      continue;
    }
    const item = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      const ordered = /\d/.test(item[1]);
      const list = el(ordered ? "ol" : "ul");
      while (i < lines.length) {
        const m = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
        if (!m || /\d/.test(m[1]) !== ordered) break;
        inline(list.appendChild(el("li")), m[2]);
        i++;
      }
      root.append(list);
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) quote.push(lines[i++].replace(/^>\s?/, ""));
      inline(root.appendChild(el("blockquote")), quote.join(" "));
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*[-*+]\s|\s*\d+[.)]\s|>|\s*\|)/.test(lines[i])) para.push(lines[i++].trim());
    if (!para.length) para.push(lines[i++].trim());
    inline(root.appendChild(el("p")), para.join(" "));
  }
  return root;
}

/** `code`, **bold**, *italic*, and [text](url) shown as its text. */
function inline(into: HTMLElement, text: string): void {
  for (const part of text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)]+\))/)) {
    if (!part) continue;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) into.append(el("code", "", part.slice(1, -1)));
    else if (part.startsWith("**") && part.endsWith("**") && part.length > 4) into.append(el("b", "", part.slice(2, -2)));
    else if (part.startsWith("*") && part.endsWith("*") && part.length > 2) into.append(el("i", "", part.slice(1, -1)));
    else if (/^\[[^\]]+\]\([^)]+\)$/.test(part)) into.append(el("span", "md-link", part.slice(1, part.indexOf("]"))));
    else into.append(part);
  }
}
