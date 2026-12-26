// Interface language: Bahasa Indonesia (the default) or English.
//
// The UI is written in both: the Kanvas in English, the rest in Indonesian.
// Rather than every view asking for its words, the page is translated where
// the words land: text, title, placeholder and aria-label, looked up whole in
// the dictionary of the chosen language (shared/i18n/dict.ts), with patterns for
// words around a number or a name. A view keeps writing its own words; what
// it writes is translated as it appears, and translated back on a switch.
//
// What people wrote is never touched: terminals, designs on the canvas,
// documents, chat messages, code, diagrams (SKIP). t() is for words that
// never reach the page as text, such as confirm() and alert().
import { EN, ID } from "./dict";

export type Lang = "id" | "en";
/** Who the agents are instructed in: the interface's language, or one of the two. */
export type AgentLang = "follow" | "id" | "en";

const KEY = "jarwo.terminal.lang";
const AGENT_KEY = "jarwo.terminal.agent-lang";
const ATTRS = ["title", "placeholder", "aria-label", "data-tip"] as const;
/** Where people's own words are: never translated. */
const SKIP = [
  ".xterm", ".dw-world", ".md", ".sp-doc", ".you", ".msg-you .bub", ".answer", ".out", ".chat-tool-items", ".ci",
  ".monaco-editor", "pre", "code", "svg", "script", "style", "[contenteditable]", "[data-no-i18n]", "textarea",
  ".no-i18n",
  ".dmg-text b", ".dws-name", ".dws-lay-name .l", ".pu-need-name", ".pu-code",
  ".sp-qt", ".sp-chip", ".dw-note > p",
].join(",");

function stored<T extends string>(key: string, ok: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && ok.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

let lang: Lang = stored<Lang>(KEY, ["id", "en"], "id");
let agentLang: AgentLang = stored<AgentLang>(AGENT_KEY, ["follow", "id", "en"], "follow");

export const getLang = (): Lang => lang;
export const getAgentLang = (): AgentLang => agentLang;

/** A dictionary key with {0}, {1}… where a number or a name goes, as a pattern. */
type Compiled = { re: RegExp; to: string; hint: string; specificity: number };
const compiled = new Map<Record<string, string>, Compiled[]>();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function patternsOf(words: Record<string, string>): Compiled[] {
  let list = compiled.get(words);
  if (list) return list;
  list = [];
  for (const [key, to] of Object.entries(words)) {
    if (!/\{\d\}/.test(key)) continue;
    const pieces = key.split(/\{\d\}/);
    const hint = pieces.reduce((a, b) => (b.trim().length > a.length ? b.trim() : a), "");
    // Only words around the values: "{0} · {1}" alone would match anything.
    if (!/[A-Za-z]{2}/.test(hint)) continue;
    const order = [...key.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]));
    if (new Set(order).size !== order.length) continue;
    let src = "^";
    pieces.forEach((piece, i) => {
      src += escape(piece);
      if (i < order.length) src += `(?<v${order[i]}>[\\s\\S]*?)`;
    });
    list.push({ re: new RegExp(src + "$"), to, hint, specificity: pieces.join("").length });
  }
  // The most words first: "Hapus desain \"{0}\"?" before "Hapus {0}".
  list.sort((a, b) => b.specificity - a.specificity);
  compiled.set(words, list);
  return list;
}

function table(): Record<string, string> {
  return lang === "en" ? EN : ID;
}

const own = (words: Record<string, string>, key: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(words, key) ? words[key] : undefined;

/**
 * t() with a context: `ctx` picks a meaning where one word has several: the key
 * "ctx|word" wins over "word" ("usulan|Simpan" is "Keep", "Simpan" is "Save").
 * On the page an element says it with data-i18n-ctx.
 */
export function tIn(ctx: string, source: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(source);
  if (!m || !m[2]) return source;
  const words = table();
  const core = m[2];
  const hit = (ctx ? own(words, `${ctx}|${core}`) : undefined) ?? own(words, core);
  if (hit !== undefined) return m[1] + hit + m[3];
  for (const { re, to, hint } of patternsOf(words)) {
    if (!core.includes(hint)) continue;
    const found = re.exec(core);
    if (!found) continue;
    const values = found.groups ?? {};
    const out = to.replace(/\{(\d)\}/g, (_, n: string) => {
      return values[`v${n}`] ?? "";
    });
    return m[1] + out + m[3];
  }
  return source;
}

/** A string in the interface's language (the same string when it has no translation). */
export function t(source: string): string {
  return tIn("", source);
}

// ── Translating the page ──────────────────────────────────────────────

/** A node's own words, and what was written in their place. */
const textSource = new WeakMap<Text, string>();
const textShown = new WeakMap<Text, string>();
const attrSource = new WeakMap<Element, Map<string, string>>();
const attrShown = new WeakMap<Element, Map<string, string>>();

const skipped = (el: Element | null) => !!el?.closest(SKIP);
const ctxOf = (el: Element | null) => el?.closest("[data-i18n-ctx]")?.getAttribute("data-i18n-ctx") ?? "";

function text(node: Text): void {
  if (skipped(node.parentElement)) return;
  const now = node.data;
  // Our own write coming back as a mutation: nothing new.
  const source = textShown.get(node) === now ? textSource.get(node)! : now;
  if (!/[A-Za-z]/.test(source)) return;
  textSource.set(node, source);
  const shown = tIn(ctxOf(node.parentElement), source);
  textShown.set(node, shown);
  if (shown !== now) node.data = shown;
}

function attr(el: Element, name: string): void {
  const now = el.getAttribute(name);
  if (now === null || !/[A-Za-z]/.test(now)) return;
  // A textarea's placeholder is ours even though what is typed in it is not.
  if (!(name === "placeholder" && el.matches("textarea")) && skipped(el)) return;
  let sources = attrSource.get(el);
  let shownMap = attrShown.get(el);
  if (!sources) attrSource.set(el, (sources = new Map()));
  if (!shownMap) attrShown.set(el, (shownMap = new Map()));
  const source = shownMap.get(name) === now ? sources.get(name)! : now;
  sources.set(name, source);
  const shown = tIn(ctxOf(el), source);
  shownMap.set(name, shown);
  if (shown !== now) el.setAttribute(name, shown);
}

function walk(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) return text(root as Text);
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root instanceof Element) {
    // A textarea's placeholder is ours even though its text is not.
    if (root.matches("textarea")) return attr(root, "placeholder");
    if (skipped(root)) return;
    for (const a of ATTRS) attr(root, a);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n instanceof Element && n.matches(SKIP) && !n.matches("textarea") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) text(n as Text);
    else if ((n as Element).matches("textarea")) attr(n as Element, "placeholder");
    else for (const a of ATTRS) attr(n as Element, a);
  }
}

let observer: MutationObserver | null = null;

/** Translates the page now and whatever is added to it later. */
export function startTranslating(): void {
  if (observer) return;
  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "characterData") text(r.target as Text);
      else if (r.type === "attributes") attr(r.target as Element, r.attributeName!);
      else for (const n of r.addedNodes) walk(n);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  walk(document.body);
  document.documentElement.lang = lang;
}

/** Another language: the whole page again, and the views told (some redraw). */
export function setLang(next: Lang): void {
  if (next === lang) return;
  lang = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Chosen for this window only.
  }
  document.documentElement.lang = next;
  walk(document.body);
}

export function setAgentLang(next: AgentLang): void {
  agentLang = next;
  try {
    localStorage.setItem(AGENT_KEY, next);
  } catch {
    // Chosen for this window only.
  }
}

// ── Words that are missing, for filling the dictionary ────────────────

/** Strings on the page with no translation (in the browser preview: window.jarwoMissing()). */
export function missing(root: Node = document.body): string[] {
  const out = new Set<string>();
  const words = table();
  const check = (s: string | null) => {
    const v = s?.trim();
    if (v && /[A-Za-z]{2}/.test(v) && own(words, v) === undefined && t(v) === v) out.add(v);
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n instanceof Element && n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) check(textSource.get(n as Text) ?? (n as Text).data);
    else for (const a of ATTRS) check(attrSource.get(n as Element)?.get(a) ?? (n as Element).getAttribute(a));
  }
  return [...out];
}
