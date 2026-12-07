// Markup → a tree of tags: names, attributes and children, nothing more.
// What the tags mean is attrs.ts and nodes.ts.
import { type DrawNode } from "../document";

export interface Tag {
  name: string;
  attrs: Record<string, string>;
  kids: (Tag | string)[];
}

export const BUILTIN: Record<string, DrawNode["type"]> = { frame: "frame", row: "frame", col: "frame", grid: "frame", group: "frame", rect: "rect", image: "rect", slice: "frame", ellipse: "ellipse", line: "line", text: "text", star: "star", polygon: "polygon", arrow: "arrow", vector: "vector" };
export const unescape = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
export const escape = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const isText = (stack: Tag[]) => /^(text|span)$/i.test(stack[stack.length - 1]?.name ?? "");

export function parseTags(src: string): Tag[] {
  const top: Tag[] = [];
  const stack: Tag[] = [];
  const add = (t: Tag | string) => (stack.length ? stack[stack.length - 1].kids.push(t) : typeof t === "string" ? undefined : top.push(t));
  const token = /<!--[\s\S]*?-->|<\/\s*([\w.-]+)\s*>|<\s*([\p{L}_][\p{L}\p{N}_.-]*)((?:\s+[^\s=<>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/gu;
  let at = 0;
  for (let m = token.exec(src); ; m = token.exec(src)) {
    const text = src.slice(at, m ? m.index : src.length);
    if (text.trim()) {
      if (/[<>]/.test(text)) throw new Error(`cannot read the markup near: ${text.trim().slice(0, 60)}`);
      if (!stack.length) throw new Error(`text outside a tag: ${text.trim().slice(0, 60)}`);
      // Inside a text the spaces beside a <Span> are words apart ("seduh <Span>apa</Span> hari"):
      // kept as one; the text's own ends are trimmed when it is built.
      add(unescape(isText(stack) ? text.replace(/\s+/g, " ") : text.trim()));
    } else if (text && isText(stack) && stack[stack.length - 1].kids.length) add(" ");
    if (!m) break;
    at = token.lastIndex;
    if (m[0].startsWith("<!--")) continue;
    if (m[1]) {
      const open = stack.pop();
      if (open?.name !== m[1]) throw new Error(`</${m[1]}> has no opening tag${open ? ` (open: <${open.name}>)` : ""}`);
      continue;
    }
    const attrs: Record<string, string> = {};
    // A bare attribute (<Text underline>, as in HTML) is "true": agents write it that way.
    for (const a of m[3].matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
      const v = a[2] ?? a[3];
      attrs[a[1]] = v === undefined ? "true" : unescape(v);
    }
    const tag: Tag = { name: m[2], attrs, kids: [] };
    add(tag);
    if (!m[4]) stack.push(tag);
  }
  if (stack.length) throw new Error(`<${stack[stack.length - 1].name}> is not closed`);
  return top;
}

export const number = (key: string, v: string) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${key}="${v}" is not a number`);
  return n;
};
export const oneOf = <T extends string>(key: string, v: string, options: readonly T[]): T => {
  if (!options.includes(v as T)) throw new Error(`${key}="${v}": choose ${options.join(" / ")}`);
  return v as T;
};
