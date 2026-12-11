// What plugins give the code editor: a theme's colours, and languages from
// TextMate grammars (vscode-textmate with the Oniguruma engine, both loaded
// only when a plugin brings a language). Follows the plugins in use live.
import type * as Monaco from "monaco-editor";
import type { IGrammar, IRawGrammar, StateStack } from "vscode-textmate";
import { codeRules, hex, pluginContent, type CodeRule, type PluginSyntax, type PluginTheme } from "@domains/plugin";
import { CODE_COLORS, languageOf, themeName, PLUGIN_THEME, type MonacoApi } from "./monaco";

const MAX_LINE = 1000;
const LINE_MS = 50;

/** The rules of the theme in use, for picking which of a token's scopes to colour by. */
let colored = new Set<string>();

function scopeIsColored(scope: string): boolean {
  for (let s = scope; s; s = s.slice(0, Math.max(0, s.lastIndexOf(".")))) if (colored.has(s)) return true;
  return false;
}

/** A token's deepest scope the theme colours. */
function scopeOf(scopes: string[]): string {
  for (let i = scopes.length - 1; i > 0; i--) if (scopeIsColored(scopes[i])) return scopes[i];
  return "";
}

function defineTheme(monaco: MonacoApi, theme: PluginTheme | null): void {
  let rules: CodeRule[] = CODE_COLORS[themeName()] ?? [];
  if (theme?.app) {
    // The window has it already (app/plugin-theme.ts); none there when it cannot be read.
    const css = (name: string) => document.documentElement.style.getPropertyValue(name);
    const [bg, fg] = [css("--term-bg"), css("--term-text")];
    // A theme that leaves code colours out keeps the editor's own.
    const base = CODE_COLORS[theme.base === "light" ? "jarwo-light" : "jarwo-dark"];
    const own = codeRules(theme.app, bg);
    rules = [...base.filter((b) => !own.some((r) => r.token === b.token)), ...own];
    monaco.editor.defineTheme(PLUGIN_THEME, {
      base: theme.base === "light" ? "vs" : "vs-dark",
      inherit: true,
      rules: [...(fg ? [{ token: "", foreground: hex(fg).slice(1) }] : []), ...rules],
      colors: bg && fg ? { "editor.background": bg, "editor.foreground": fg, "editorGutter.background": bg, "minimap.background": bg, "editorLineNumber.foreground": css("--text-muted"), "editor.lineHighlightBackground": `${fg}10`, "editor.selectionBackground": css("--term-select"), "editorCursor.foreground": fg, "editorWidget.background": css("--card"), "editorWidget.border": css("--border") } : {},
    });
  }
  colored = new Set(rules.map((r) => r.token));
  monaco.editor.setTheme(themeName());
}

class LineState implements Monaco.languages.IState {
  constructor(readonly stack: StateStack) {}
  clone(): LineState {
    return this;
  }
  equals(other: Monaco.languages.IState): boolean {
    return other instanceof LineState && (other.stack === this.stack || other.stack.equals(this.stack));
  }
}

function provider(grammar: IGrammar, start: StateStack): Monaco.languages.TokensProvider {
  return {
    getInitialState: () => new LineState(start),
    tokenize(line, state) {
      const { stack } = state as LineState;
      if (line.length > MAX_LINE) return { tokens: [], endState: state };
      const r = grammar.tokenizeLine(line, stack, LINE_MS);
      return { tokens: r.tokens.map((t) => ({ startIndex: t.startIndex, scopes: scopeOf(t.scopes) })), endState: new LineState(r.ruleStack) };
    },
  };
}

type Pair = [string, string];
const pairs = (v: unknown): Pair[] => (Array.isArray(v) ? v : [])
  .map((p): unknown[] => (Array.isArray(p) ? p : [p?.open, p?.close]))
  .filter((p): p is Pair => p.length === 2 && p.every((x) => typeof x === "string" && x.length > 0 && x.length <= 8));

/** A plugin's language-configuration.json as Monaco's; what it cannot read is left out. */
function configuration(v: unknown): Monaco.languages.LanguageConfiguration {
  const c = (v ?? {}) as { comments?: { lineComment?: unknown; blockComment?: unknown }; brackets?: unknown; autoClosingPairs?: unknown; surroundingPairs?: unknown };
  const objects = (list: Pair[]) => list.map(([open, close]) => ({ open, close }));
  const brackets = pairs(c.brackets);
  const line = c.comments?.lineComment;
  const block = pairs([c.comments?.blockComment]);
  return {
    comments: { ...(typeof line === "string" && { lineComment: line }), ...(block.length && { blockComment: block[0] }) },
    brackets,
    autoClosingPairs: objects(c.autoClosingPairs ? pairs(c.autoClosingPairs) : brackets),
    surroundingPairs: objects(c.surroundingPairs ? pairs(c.surroundingPairs) : brackets),
  };
}

/** Languages already in Monaco: their grammar as text, so an updated plugin's is taken again. */
const loaded = new Map<string, string>();
let engine: Promise<typeof import("vscode-textmate") & { onig: Promise<import("vscode-textmate").IOnigLib> }> | null = null;

function loadEngine() {
  engine ??= (async () => {
    const [tm, onig, wasm] = await Promise.all([import("vscode-textmate"), import("vscode-oniguruma"), import("vscode-oniguruma/release/onig.wasm?url")]);
    await onig.loadWASM(await (await fetch(wasm.default)).arrayBuffer());
    return { ...tm, onig: Promise.resolve({ createOnigScanner: (p: string[]) => new onig.OnigScanner(p), createOnigString: (s: string) => new onig.OnigString(s) }) };
  })();
  engine.catch(() => (engine = null));
  return engine;
}

async function loadLanguage(monaco: MonacoApi, s: PluginSyntax, all: readonly PluginSyntax[]): Promise<void> {
  const key = JSON.stringify([s.grammar, s.configuration]);
  if (loaded.get(s.id) === key) return;
  loaded.set(s.id, key);
  if (!monaco.languages.getLanguages().some((l) => l.id === s.id)) monaco.languages.register({ id: s.id, aliases: [s.title] });
  monaco.languages.setLanguageConfiguration(s.id, configuration(s.configuration));
  const tm = await loadEngine();
  const own = all.filter((x) => x.plugin === s.plugin);
  const registry = new tm.Registry({ onigLib: tm.onig, loadGrammar: async (scope) => (own.find((x) => x.scope === scope)?.grammar as IRawGrammar | undefined) ?? null });
  const grammar = await registry.loadGrammar(s.scope);
  if (grammar) monaco.languages.setTokensProvider(s.id, provider(grammar, tm.INITIAL));
}

/** Takes what the plugins in use bring, now and after every change. */
export function followPlugins(monaco: MonacoApi): void {
  const apply = () => {
    const { theme, syntaxes } = pluginContent.value;
    defineTheme(monaco, theme);
    for (const s of syntaxes) {
      // The rest are parts other languages include.
      if (!s.extensions.length && !s.filenames.length) continue;
      loadLanguage(monaco, s, syntaxes).catch((e: unknown) => {
        loaded.delete(s.id);
        console.warn(`Plugin language ${s.id} not loaded`, e);
      });
    }
    for (const model of monaco.editor.getModels()) {
      const path = model.uri.path.replace(/^\//, "");
      if (model.uri.scheme === "jarwo") monaco.editor.setModelLanguage(model, languageOf(monaco, path));
    }
  };
  pluginContent.subscribe(apply);
  window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => defineTheme(monaco, pluginContent.value.theme));
  apply();
}
