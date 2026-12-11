// A plugin's theme (Orca's tokens) as this window's CSS variables and as the
// code editor's colours. A pair too close to read is replaced, so no theme
// can make the window unreadable. No DOM: a colour that is not hex is handed
// to `resolve` (the page reads it with a canvas).
import type { AppThemeFile, PluginTheme } from "../api";

type Rgb = [number, number, number];
/** A CSS colour as #rrggbb, "" when it is none. */
export type Resolve = (color: string) => string;

/** A hex colour as #rrggbb (its alpha left out), "" when it is not one. */
export function hex(color: string): string {
  const m = /^#([0-9a-f]{3,8})$/i.exec(color.trim());
  if (!m) return "";
  const h = m[1].toLowerCase();
  if (h.length === 3 || h.length === 4) return `#${[...h.slice(0, 3)].map((c) => c + c).join("")}`;
  return h.length === 6 || h.length === 8 ? `#${h.slice(0, 6)}` : "";
}

const rgb = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;

/** `share` of `b` over `a`. */
function mix(a: string, b: string, share: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * share).toString(16).padStart(2, "0")).join("")}`;
}

function light(h: string): number {
  const [r, g, b] = rgb(h).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast of two colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const ANSI = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"];

/** The CSS variables a theme sets on the page; {} when its text cannot be read on its ground. */
export function themeVars(theme: PluginTheme, resolve: Resolve = hex): Record<string, string> {
  const out: Record<string, string> = {};
  const tokens = theme.app?.tokens ?? {};
  const token = (name: string) => (typeof tokens[name] === "string" ? resolve(tokens[name]) : "");
  const bg = token("--background");
  const fg = token("--foreground");
  if (bg && fg && contrast(bg, fg) >= 4.5) {
    const side = token("--sidebar") || mix(bg, fg, 0.03);
    const editor = token("--editor-surface") || bg;
    const card = token("--card") || bg;
    const muted = token("--muted-foreground");
    const accent = token("--primary") || mix(bg, fg, 0.6);
    const onAccent = token("--primary-foreground");
    const readable = (c: string) => [side, bg].every((g) => contrast(c, g) >= 4.5);
    Object.assign(out, {
      "--surface": bg,
      "--side": readableOn(side, fg) ? side : mix(bg, fg, 0.03),
      // A row or card has to show on the side list, where Orca marks rows another way.
      "--card": contrast(card, side) < 1.06 || contrast(card, editor) < 1.06 ? mix(side, fg, 0.08) : card,
      "--surface-2": mix(bg, fg, 0.1),
      "--border": mix(bg, fg, 0.16),
      "--text": fg,
      "--text-muted": muted && readable(muted) ? muted : mix(fg, bg, 0.25),
      "--accent": accent,
      "--accent-text": onAccent && contrast(onAccent, accent) >= 4.5 ? onAccent : contrast("#ffffff", accent) >= contrast("#000000", accent) ? "#ffffff" : "#000000",
      "--focus": token("--ring") || accent,
      "--term-bg": readableOn(editor, fg) ? editor : bg,
      "--term-text": fg,
      "--term-dim": mix(fg, bg, 0.4),
      "--term-select": `${fg}33`,
    });
  }
  const terminal = theme.terminal?.terminal ?? {};
  const color = (name: string) => (typeof terminal[name] === "string" ? hex(terminal[name]) : "");
  const [tbg, tfg] = [color("background"), color("foreground")];
  if (tbg && tfg && contrast(tbg, tfg) >= 3) {
    out["--xterm-background"] = tbg;
    out["--xterm-foreground"] = tfg;
    out["--xterm-cursor"] = color("cursor") || tfg;
    out["--xterm-selection"] = `${color("selectionBackground") || tfg}55`;
    for (const name of ANSI) if (color(name)) out[`--xterm-${name}`] = color(name);
  }
  return out;
}

const readableOn = (ground: string, text: string) => contrast(ground, text) >= 4.5;

/** A colour rule of the code editor: no "#" before a colour, as Monaco takes them. */
export interface CodeRule {
  token: string;
  foreground?: string;
  fontStyle?: string;
}

/** The TextMate scopes a theme colours under the names Monaco's own languages use. */
const MONARCH: [scope: string, token: string][] = [
  ["constant.numeric", "number"],
  ["entity.name.type", "type"],
  ["entity.name.tag", "tag"],
  ["entity.other.attribute-name", "attribute.name"],
  ["support.type.property-name.json", "string.key.json"],
  ["punctuation", "delimiter"],
];

/** A theme's code colours, as Monaco's rules. Nested scopes ("a b") are not read. */
export function codeRules(app: AppThemeFile, background: string): CodeRule[] {
  const rules = new Map<string, CodeRule>();
  for (const { scope, settings } of app.tokenColors ?? []) {
    const list = Array.isArray(scope) ? scope : typeof scope === "string" ? scope.split(",") : [];
    const color = typeof settings?.foreground === "string" ? hex(settings.foreground) : "";
    const style = typeof settings?.fontStyle === "string" && /^[a-z ]*$/.test(settings.fontStyle) ? settings.fontStyle : undefined;
    const foreground = color && (!background || contrast(color, background) >= 3) ? color.slice(1) : undefined;
    if (!foreground && style === undefined) continue;
    for (const name of list.map((s) => s.trim())) {
      if (!/^[\w.+-]+$/.test(name)) continue;
      rules.set(name, { ...rules.get(name), token: name, ...(foreground && { foreground }), ...(style !== undefined && { fontStyle: style }) });
    }
  }
  for (const [scope, token] of MONARCH) {
    const rule = rules.get(scope);
    if (rule && !rules.has(token)) rules.set(token, { ...rule, token });
  }
  return [...rules.values()];
}
