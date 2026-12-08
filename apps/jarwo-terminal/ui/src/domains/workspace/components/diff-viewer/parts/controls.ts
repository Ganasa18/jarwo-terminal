// The viewer's small controls: a tool button (icon + words, on or off) and a
// segment of choices.
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";

export function tool(path: string, label: string, run: () => void, opts: { on?: boolean; off?: boolean; title?: string; cls?: string } = {}): HTMLButtonElement {
  const b = el("button", `dv-tool${opts.on ? " on" : ""}${opts.cls ? ` ${opts.cls}` : ""}`);
  b.type = "button";
  if (path) b.append(icon(path));
  if (label) b.append(el("span", "", label));
  b.disabled = !!opts.off;
  if (opts.title) b.title = opts.title;
  b.setAttribute("aria-pressed", String(!!opts.on));
  b.addEventListener("click", run);
  return b;
}

export interface Choice {
  label: string;
  path?: string;
  on: boolean;
  off?: boolean;
  title?: string;
  run(): void;
}

export function segment(choices: Choice[], cls = ""): HTMLElement {
  const seg = el("div", `dv-seg${cls ? ` ${cls}` : ""}`);
  seg.setAttribute("role", "group");
  for (const c of choices) {
    const b = el("button", c.on ? "on" : "");
    b.type = "button";
    b.disabled = !!c.off;
    if (c.title) b.title = c.title;
    if (c.path) b.append(icon(c.path));
    b.append(el("span", "", c.label));
    b.setAttribute("aria-pressed", String(c.on));
    b.addEventListener("click", c.run);
    seg.append(b);
  }
  return seg;
}
