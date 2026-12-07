// The design system beside the brief (the owner's example, 2026-11-10): the design's own
// palette with a shade ramp per colour, its type as large "Aa", and the pieces built from
// its tokens (buttons, a search field, progress bars, a nav pill, icon buttons). Drawn from
// the tokens and text styles, so it changes as they change; nothing here is stored.
// The reference pictures are no longer shown beside the brief: the owner found them
// confusing because the result is not meant to look like them.
import type { DrawDoc, TextStyle } from "../../model/document";
import { ICON_PATHS } from "../../data/icons";
import { loadFonts } from "../../render/fonts";
import { contrast, rgb } from "../../references/ref-palette";
import { el } from "@shared/helpers/dom";

const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;
/** Tokens every direction has; any other colour token is the design's own extra colour. */
const STANDARD = new Set(["bg", "surface", "sunk", "ink", "muted", "line", "accent", "onAccent", "accent2", "onAccent2"]);
const STEPS = 10;

/** A token's colour in this mode, following "$other" once; "" when it is not a plain colour. */
function colourOf(doc: DrawDoc, name: string, mode: string): string {
  const t = doc.tokens?.[name];
  let v = (t?.[mode] ?? t?.light ?? "").trim();
  if (v.startsWith("$")) {
    const o = doc.tokens?.[v.slice(1)];
    v = (o?.[mode] ?? o?.light ?? "").trim();
  }
  return HEX.test(v) ? v : "";
}

const hex = (c: number[]) => `#${c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: string, b: string, t: number) => {
  const x = rgb(a), y = rgb(b);
  return hex(x.map((v, i) => v + (y[i] - v) * t));
};

/** Black through the colour to white, like a tonal palette. */
function ramp(c: string): string[] {
  const half = STEPS / 2;
  return Array.from({ length: STEPS }, (_, i) => (i < half ? mix("#000000", c, i / half) : mix(c, "#ffffff", (i - half + 1) / (half + 1))));
}

const readable = (on: string) => (contrast("#ffffff", on) >= contrast("#111111", on) ? "#ffffff" : "#111111");

function icon(name: string, colour: string, size = 18): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", ICON_PATHS[name] ?? "");
  Object.entries({ fill: "none", stroke: colour, "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" }).forEach(([k, v]) => path.setAttribute(k, v));
  svg.append(path);
  return svg;
}

/** The first text style of these names. */
function styleOf(doc: DrawDoc, names: string[]): { name: string; style: TextStyle } | null {
  for (const n of names) {
    const s = doc.styles?.[n];
    if (s?.fontFamily) return { name: n, style: s };
  }
  return null;
}

/** The sheet, or null while the design has no colours of its own yet. */
export function systemSheet(doc: DrawDoc): HTMLElement | null {
  const mode = doc.preview ?? "light";
  const c = (name: string, fallback = "") => colourOf(doc, name, mode) || fallback;
  const accent = c("accent");
  const bg = c("bg");
  if (!accent || !bg) return null;
  const ink = c("ink", readable(bg));
  const surface = c("surface", bg);
  const sunk = c("sunk", surface);
  const muted = c("muted", ink);
  const line = c("line", muted);
  const accent2 = c("accent2");
  const radius = Number(doc.numbers?.rs?.[mode] ?? doc.numbers?.rs?.light ?? 10) || 0;

  const sheet = el("div", "dw-system");
  sheet.style.background = sunk;
  sheet.style.color = ink;
  const tile = (extra = "") => {
    const t = el("div", `dw-system-tile${extra}`);
    t.style.background = surface;
    return t;
  };
  const caption = (left: string, right = "") => {
    const row = el("div", "dw-system-cap");
    row.style.color = muted;
    row.append(el("span", "", left), el("span", "", right));
    return row;
  };

  // Palette: the main colour, the second, the design's own extra colour, the ground.
  const extra = Object.keys(doc.tokens ?? {}).find((k) => !STANDARD.has(k) && colourOf(doc, k, mode));
  const roles: [string, string][] = [["Primary", accent], ["Secondary", accent2], ["Tertiary", extra ? c(extra) : ""], ["Neutral", bg]];
  const seen = new Set<string>();
  const palette = el("div", "dw-system-col");
  for (const [label, colour] of roles) {
    if (!colour || seen.has(colour.toLowerCase())) continue;
    seen.add(colour.toLowerCase());
    const card = el("div", "dw-system-swatch");
    const head = el("div", "dw-system-swatch-head");
    head.style.background = colour;
    head.style.color = readable(colour);
    head.append(el("b", "", label), el("span", "", colour.toUpperCase()));
    const steps = el("div", "dw-system-ramp");
    for (const s of ramp(colour)) {
      const step = el("i");
      step.style.background = s;
      steps.append(step);
    }
    card.append(head, steps);
    palette.append(card);
  }

  // Type: the design's own families, large.
  const type = el("div", "dw-system-col");
  const kinds: [string, string[]][] = [["Headline", ["display", "headline", "title", "h1"]], ["Body", ["body", "text", "paragraph"]], ["Label", ["label", "meta", "caption"]]];
  const families: string[] = [];
  for (const [label, names] of kinds) {
    const hit = styleOf(doc, names);
    if (!hit) continue;
    const family = hit.style.fontFamily!;
    families.push(family);
    const t = tile(" type");
    const aa = el("div", "dw-system-aa", "Aa");
    Object.assign(aa.style, { fontFamily: `"${family}", system-ui, sans-serif`, fontWeight: String(hit.style.fontWeight ?? 400), color: label === "Headline" ? ink : muted });
    t.append(caption(label, family), aa);
    type.append(t);
  }
  if (families.length) loadFonts([...new Set(families)]);
  const bodyFont = styleOf(doc, ["body", "label", "text"])?.style.fontFamily;

  // Pieces built from the tokens.
  const parts = el("div", "dw-system-col");
  const buttons = tile(" buttons");
  const button = (label: string, fill: string, text: string, border = "") => {
    const b = el("span", "dw-system-btn", label);
    Object.assign(b.style, { background: fill, color: text, borderRadius: `${radius}px`, border: border ? `1px solid ${border}` : "1px solid transparent", fontFamily: bodyFont ? `"${bodyFont}", system-ui, sans-serif` : "" });
    return b;
  };
  buttons.append(button("Primary", accent, c("onAccent", readable(accent))), button("Secondary", sunk, ink), button("Inverted", ink, bg), button("Outlined", "transparent", ink, line));

  const field = tile(" center");
  const search = el("div", "dw-system-field");
  Object.assign(search.style, { background: bg, borderColor: line, color: muted, borderRadius: `${radius}px` });
  search.append(icon("search", muted, 16), el("span", "", "Search"));
  field.append(search);

  const bars = tile(" bars");
  for (const [colour, share] of [[ink, 70], [accent, 86], [accent2 || ink, 55]] as [string, number][]) {
    const track = el("div", "dw-system-track");
    track.style.background = sunk;
    const fill = el("i");
    Object.assign(fill.style, { background: colour, width: `${share}%` });
    track.append(fill);
    bars.append(track);
  }

  const nav = tile(" center");
  const pill = el("div", "dw-system-nav");
  pill.style.background = sunk;
  ["house", "search", "user"].forEach((name, i) => {
    const dot = el("span", "dw-system-dot");
    if (!i) dot.style.background = ink;
    dot.append(icon(name, i ? ink : bg, 16));
    pill.append(dot);
  });
  nav.append(pill);

  const icons = tile(" center row");
  for (const [name, fill] of [["pencil", ink],["shapes", accent], ["tag", accent2 || ink], ["trash-2", "#c62828"]] as [string, string][]) {
    const dot = el("span", "dw-system-dot");
    dot.style.background = fill;
    dot.append(icon(name, readable(fill), 16));
    icons.append(dot);
  }
  parts.append(buttons, field, bars, nav, icons);

  sheet.append(palette, type, parts);
  return sheet;
}
