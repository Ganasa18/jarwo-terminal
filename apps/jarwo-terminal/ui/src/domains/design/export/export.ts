// A design out of Jarwo. One HTML file: every screen on one page, the same CSS
// the canvas uses, styles shared so a hundred screens stay small. React: each
// component a file taking its properties as parameters, each screen a file
// using them, the colour tokens in one stylesheet. Also what an agent reads.
const dashHtmlOf = (n: DrawNode) => (outlineOverlay(n) ? shapeHtml(n) : "");
import { ANIM_CSS, INTERACT_CSS, STILL_CSS, animated, interactAttrs, interactive } from "../model/motion/anim";
import { motionSheet } from "../model/motion/motion";
import { FOCUS_CSS, KEYS_JS, SAMPLE_NOTE, a11yHtml, a11yJsx } from "./export-a11y";
import { DEFAULT_FONT, fontStack, fontsUrl, fontsUsed } from "../render/fonts";
import { componentOf, expand, propValues, resolved } from "../model/components";
import { css, isDrawing, modesOf, pascal, switchModes, paint, runStyle, safePath, textHtml, tokenVars, shapeHtml, outlineOverlay, overHtml, type Component, type DrawDoc, type DrawNode } from "../model/document";

export interface ExportFile {
  path: string;
  content: string;
  /** content is base64 (a picture). */
  base64?: boolean;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attr = (t: string) => esc(t).replace(/"/g, "&quot;");
const FONT = fontStack(DEFAULT_FONT);

/** Styles written once, by what they say. */
class Sheet {
  private readonly names = new Map<string, string>();
  constructor(private readonly prefix = "n") {}
  of(style: Record<string, string>): string {
    const text = Object.entries(style).map(([k, v]) => `${k}:${v}`).join(";");
    let name = this.names.get(text);
    if (!name) {
      name = `${this.prefix}${this.names.size}`;
      this.names.set(text, name);
    }
    return name;
  }
  /** After a node is named: its rules. */
  rules(): string {
    return [...this.names].map(([text, name]) => `.${name}{${text}}`).join("\n");
  }
}

function tokensCss(doc: DrawDoc): string {
  return modesOf(doc).map((mode) => {
    const vars = Object.entries(tokenVars(doc, mode)).map(([k, v]) => `${k}:${v}`).join(";");
    if (!vars) return "";
    return `${mode === "light" ? ":root," : ""}[data-mode=${mode}]{${vars}}`;
  }).filter(Boolean).join("\n");
}

function htmlNode(n: DrawNode, parent: DrawNode | null, sheet: Sheet, doc: DrawDoc): string {
  // A slice marks an area to export as a picture; it is not part of the page.
  if (n.slice) return "";
  const style = css(n, parent, doc);
  const mode = n.mode ? ` data-mode="${n.mode}"` : "";
  const inner = n.type === "vector" ? shapeHtml(n) : n.type === "text" ? textHtml(n, attr) : dashHtmlOf(n) + (n.children ?? []).map((c) => htmlNode(c, n, sheet, doc)).join("") + overHtml(n);
  const link = n.link ? ` data-link="${attr(n.link)}" data-transition="${n.transition ?? "slide"}"` : "";
  return `<div class="${sheet.of(style)}" data-name="${attr(n.name)}"${mode}${interactAttrs(n)}${link}${a11yHtml(n)}>${inner}</div>`;
}

/** One screen, as the root of a page of its own or of a section. */
function screenStyle(s: DrawNode): DrawNode {
  return { ...s, x: 0, y: 0 };
}

/** Light, dark, and any other mode: a switch on the page, for screens that set none. */
function modeSwitch(doc: DrawDoc): string {
  const modes = switchModes(doc);
  if (modes.length < 2) return "";
  const label = (m: string) => (m === "light" ? "Light" : m === "dark" ? "Dark" : esc(m));
  const buttons = modes.map((m) => `<button type="button" data-set="${attr(m)}" aria-pressed="${m === "light"}">${label(m)}</button>`).join("");
  return `<nav class="modes" aria-label="Colour mode">${buttons}</nav><script>document.querySelector(".modes").addEventListener("click",function(e){var m=e.target.dataset.set;if(!m)return;document.documentElement.dataset.mode=m;document.querySelectorAll(".modes button").forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.set===m))})})</script>`;
}

/** Whether a screen or component moves, so the keyframes go along. */
const moves = (doc: DrawDoc) => animated([...doc.screens, ...(doc.components ?? []).map((c) => c.root)]);
/** Whether a screen or component answers the pointer, so the interaction sheet goes along. */
const answers = (doc: DrawDoc) => interactive([...doc.screens, ...(doc.components ?? []).map((c) => c.root)]);

/** All (or the given) screens on one page. */
export function toSinglePage(doc: DrawDoc, title: string, screens = doc.screens): string {
  const sheet = new Sheet();
  const sections = screens.map((s) => {
    const r = screenStyle(resolved(doc, s) as DrawNode);
    return `<section id="${attr(slug(s.name))}" style="width:${s.w}px"><h2>${esc(s.name)}</h2><div class="frame" style="width:${s.w}px;height:${s.h}px">${htmlNode(r, null, sheet, doc)}</div></section>`;
  }).join("\n");
  return `<!doctype html>
<html lang="id" data-mode="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${attr(fontsUrl(fontsUsed(doc)))}">
<style>
${tokensCss(doc)}
${moves(doc) ? ANIM_CSS : ""}
${motionSheet(doc)}
${answers(doc) ? INTERACT_CSS : ""}
html,body{margin:0}
body{background:#e9eaef;color:#1d1f27;font-family:${FONT};padding:40px;display:flex;flex-wrap:wrap;gap:48px;align-items:flex-start}
section h2{margin:0 0 10px;font-size:14px;font-weight:600}
.frame{position:relative;overflow:hidden;background:#fff}
.modes{position:fixed;right:16px;top:16px;z-index:9;display:flex;gap:2px;padding:4px;border-radius:10px;background:#1d1f27;box-shadow:0 6px 20px rgb(0 0 0/.3)}
.modes button{padding:6px 12px;border:0;border-radius:7px;background:transparent;color:#c9ccd6;font:600 13px ${FONT};cursor:pointer}
.modes button[aria-pressed=true]{background:#fff;color:#1d1f27}
[data-mode=dark] body{background:#0f0f14;color:#ededf2}
${sheet.rules()}
${FOCUS_CSS}
</style></head><body>
<!-- ${SAMPLE_NOTE} -->
<script>${KEYS_JS}</script>
${modeSwitch(doc)}
${sections}
</body></html>
`;
}

/** The screens as a clickable prototype: one at a time, a tap on a layer with link="Screen"
 *  goes there with its transition (slide, fade), link="back" goes to the one before. */
export function toPrototypePage(doc: DrawDoc, title: string, screens = doc.screens, start?: string): string {
  const sheet = new Sheet();
  const first = Math.max(0, screens.findIndex((s) => s.name === start));
  const sections = screens.map((s, i) => {
    const r = screenStyle(resolved(doc, s) as DrawNode);
    return `<section class="proto${i === first ? " on" : ""}" data-screen="${attr(s.name)}" data-w="${s.w}" data-h="${s.h}"><div class="screen" style="width:${s.w}px;height:${s.h}px">${htmlNode(r, null, sheet, doc)}</div></section>`;
  }).join("\n");
  const options = screens.map((s, i) => `<option${i === first ? " selected" : ""}>${esc(s.name)}</option>`).join("");
  return `<!doctype html>
<html lang="id" data-mode="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${attr(fontsUrl(fontsUsed(doc)))}">
<style>
${tokensCss(doc)}
${moves(doc) ? ANIM_CSS : ""}
${motionSheet(doc)}
${answers(doc) ? INTERACT_CSS : ""}
html,body{margin:0;height:100%}
body{box-sizing:border-box;padding:64px 0 24px;background:#1d1f27;font-family:${FONT};display:grid;place-items:center;overflow:hidden}
.stage{position:relative;overflow:hidden;border-radius:28px;box-shadow:0 30px 80px rgb(0 0 0/.45);background:#fff}
.stage.wide{border-radius:10px}
.proto{position:absolute;inset:0;overflow-x:hidden;overflow-y:auto;visibility:hidden;scrollbar-width:thin;transition:transform .38s cubic-bezier(.2,.7,.2,1),opacity .38s}
.proto.on{visibility:visible}
.screen{position:relative;overflow:hidden}
[data-link]{cursor:pointer}
.pick{position:fixed;left:16px;top:16px;z-index:9;display:flex;align-items:center;gap:8px;padding:4px 4px 4px 12px;border-radius:10px;background:#2a2b33;color:#c9ccd6;font:500 13px ${FONT};box-shadow:0 6px 20px rgb(0 0 0/.3)}
.pick select{padding:6px 8px;border:0;border-radius:7px;background:#3a3b44;color:#fff;font:inherit}
.pick button{padding:6px 10px;border:0;border-radius:7px;background:#3a3b44;color:#fff;font:inherit;cursor:pointer}
.pick button:disabled{opacity:.4;cursor:default}
.modes{position:fixed;right:16px;top:16px;z-index:9;display:flex;gap:2px;padding:4px;border-radius:10px;background:#2a2b33;box-shadow:0 6px 20px rgb(0 0 0/.3)}
.modes button{padding:6px 12px;border:0;border-radius:7px;background:transparent;color:#c9ccd6;font:600 13px ${FONT};cursor:pointer}
.modes button[aria-pressed=true]{background:#fff;color:#1d1f27}
${sheet.rules()}
${FOCUS_CSS}
</style></head><body>
<!-- ${SAMPLE_NOTE} -->
<script>${KEYS_JS}</script>
<nav class="pick" aria-label="Screens">Screen <select aria-label="Go to screen">${options}</select><button type="button" class="back" disabled>Back</button></nav>
${modeSwitch(doc)}
<div class="stage">
${sections}
</div>
<script>
(() => {
  const stage = document.querySelector(".stage");
  const all = [...document.querySelectorAll(".proto")];
  const pick = document.querySelector(".pick select");
  const backBtn = document.querySelector(".pick .back");
  const past = [];
  // The stage takes the size of the screen shown: a tall one scrolls inside it, a wide one is scaled to fit.
  const fit = (s) => {
    const w = Number(s.dataset.w), h = Number(s.dataset.h);
    const z = Math.min(1, (innerWidth - 48) / w);
    stage.style.zoom = String(z);
    stage.style.width = w + "px";
    stage.style.height = Math.min(h, (innerHeight - 96) / z) + "px";
    stage.classList.toggle("wide", w > 600);
  };
  const go = (name, how, back) => {
    const from = document.querySelector(".proto.on");
    const to = all.find((s) => s.dataset.screen === name);
    if (!to || to === from) return;
    fit(to);
    to.scrollTop = 0;
    const dx = back ? -1 : 1;
    to.style.transition = "none";
    to.style.transform = how === "slide" ? \`translateX(\${dx * 100}%)\` : "none";
    to.style.opacity = how === "fade" ? "0" : "1";
    to.classList.add("on");
    requestAnimationFrame(() => requestAnimationFrame(() => {
      to.style.transition = "";
      to.style.transform = "none";
      to.style.opacity = "1";
      if (from) {
        from.style.transform = how === "slide" ? \`translateX(\${-dx * 30}%)\` : "none";
        from.style.opacity = how === "fade" ? "0" : "1";
        setTimeout(() => { from.classList.remove("on"); from.style.transform = ""; from.style.opacity = ""; }, how === "none" ? 0 : 380);
      }
    }));
    if (!back && from) past.push(from.dataset.screen);
    pick.value = name;
    backBtn.disabled = !past.length;
  };
  const back = (how) => { const prev = past.pop(); if (prev) go(prev, how, true); backBtn.disabled = !past.length; };
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-link]");
    if (!el) return;
    const link = el.dataset.link, how = el.dataset.transition || "slide";
    if (link === "back") back(how);
    else go(link, how, false);
  });
  pick.addEventListener("change", () => go(pick.value, "none", false));
  backBtn.addEventListener("click", () => back("slide"));
  addEventListener("keydown", (e) => { if (e.key === "Escape" || (e.altKey && e.key === "ArrowLeft")) back("slide"); });
  addEventListener("resize", () => fit(document.querySelector(".proto.on")));
  fit(document.querySelector(".proto.on"));
})();
</script>
</body></html>
`;
}

/** One screen as a page of its own: what the agent's picture is taken of. */
export function toScreenPage(doc: DrawDoc, s: DrawNode): string {
  const sheet = new Sheet();
  const body = htmlNode(screenStyle(resolved(doc, s) as DrawNode), null, sheet, doc);
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=${s.w}"><title>${esc(s.name)}</title><link rel="stylesheet" href="${attr(fontsUrl(fontsUsed(doc)))}"><style>${tokensCss(doc)}${STILL_CSS}
html,body{margin:0}body{font-family:${FONT};width:${s.w}px;height:${s.h}px;position:relative}
${sheet.rules()}</style></head><body>${body}</body></html>`;
}

/** Screens in phone frames side by side on a colour: a picture of the set (kanvas_ekspor presentasi). */
export function toPresentationPage(doc: DrawDoc, screens: DrawNode[], dark: boolean, background: string): { html: string; width: number } {
  const sheet = new Sheet();
  const GAP = 90;
  const PAD = 140;
  const phones = screens.map((s, i) => {
    const node = screenStyle(resolved(doc, dark ? { ...s, mode: "dark" } : s) as DrawNode);
    return `<div class="ph" style="margin-top:${i % 2 ? 0 : 90}px"><div class="sc" style="width:${s.w}px;height:${s.h}px">${htmlNode(node, null, sheet, doc)}</div><i class="isl"></i></div>`;
  });
  const width = screens.reduce((sum, s) => sum + s.w + 28, 0) + GAP * Math.max(0, screens.length - 1) + PAD * 2;
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(doc.screens[0]?.name ?? "Presentation")}</title><link rel="stylesheet" href="${attr(fontsUrl(fontsUsed(doc)))}"><style>${tokensCss(doc)}${STILL_CSS}
html,body{margin:0}body{font-family:${FONT};background:${attr(background)};width:${width}px;box-sizing:border-box;padding:${PAD}px;display:flex;gap:${GAP}px;align-items:flex-start}
.ph{position:relative;flex:none;padding:14px;border-radius:66px;background:#111;box-shadow:0 50px 90px -30px rgb(0 0 0/.5),inset 0 0 0 2px #3a3a3a}
.sc{position:relative;border-radius:52px;overflow:hidden}
.isl{position:absolute;left:50%;top:27px;width:122px;height:36px;margin-left:-61px;border-radius:18px;background:#000}
${sheet.rules()}</style></head><body${dark ? ' data-mode="dark"' : ""}>${phones.join("")}</body></html>`;
  return { html, width };
}

const camel = (name: string) => {
  const p = pascal(name, "value");
  return p[0].toLowerCase() + p.slice(1);
};
const slug = (name: string) => pascal(name, "screen").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const unique = (names: string[]) => {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const k = (seen.get(n) ?? 0) + 1;
    seen.set(n, k);
    return k === 1 ? n : `${n}${k}`;
  });
};

const jsxText = (t: string) => (/[{}<>&]|^\s|\s$|\n/.test(t) ? `{${JSON.stringify(t)}}` : t);
const literal = (v: string | boolean) => (typeof v === "boolean" ? String(v) : JSON.stringify(v));

interface ReactCtx {
  doc: DrawDoc;
  sheet: Sheet;
  names: Map<string, string>;
  /** Inside a component: layer → what a property does to it. */
  binding?: Map<string, { text?: string; shown?: string }>;
  /** Layer → a variant's text, as an expression. */
  variantText?: Map<string, string>;
  used: Set<string>;
}

/** Only what the instance can pass as parameters: nothing else differs. */
function plainInstance(n: DrawNode): boolean {
  return Object.values(n.over ?? {}).every((q) => !Object.keys(q).length);
}

function jsx(n: DrawNode, parent: DrawNode | null, ctx: ReactCtx, indent: string): string {
  if (n.slice) return "";
  if (n.type === "instance") {
    const c = componentOf(ctx.doc, n);
    const name = c && ctx.names.get(c.id);
    // An icon at another size is written out: its own CSS has the size it was drawn at.
    const stretched = !!c && isDrawing(c.root) && (n.w !== c.root.w || n.h !== c.root.h);
    if (!c || !name || !plainInstance(n) || stretched) return jsx(expand(ctx.doc, n), parent, ctx, indent);
    ctx.used.add(name);
    const props = Object.entries(propValues(c, n))
      .filter(([k, v]) => n.props?.[k] !== undefined && c.props?.find((p) => p.name === k)?.default !== v)
      .map(([k, v]) => (typeof v === "boolean" ? `${camel(k)}={${v}}` : `${camel(k)}=${JSON.stringify(v)}`));
    const place = css({ ...n, type: "frame", fill: n.fill, children: undefined }, parent, ctx.doc);
    props.push(`className={s.${ctx.sheet.of(onlyPlace(place))}}`);
    return `${indent}<${name} ${props.join(" ")} />`;
  }
  const binding = ctx.binding?.get(n.name);
  const cls = `s.${ctx.sheet.of(css(n, parent, ctx.doc))}`;
  const mode = `${n.mode ? ` data-mode="${n.mode}"` : ""}${interactAttrs(n)}${a11yJsx(n)}`;
  const open = n.type === "text" ? "span" : "div";
  const display = n.type === "text" ? ` style={{ display: "block" }}` : "";
  const variantText = ctx.variantText?.get(n.name);
  let out: string;
  if (n.type === "vector") {
    const [w, h] = n.vb ?? [n.w, n.h];
    const stroke = n.stroke ? ` stroke=${JSON.stringify(paint(n.stroke))} strokeWidth={${n.strokeW ?? 1}} vectorEffect="non-scaling-stroke"` : "";
    out = `${indent}<div className={${cls}}${mode}>\n${indent}  <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" width="100%" height="100%"><path d=${JSON.stringify(safePath(n.path))} fill=${JSON.stringify(n.fill ? paint(n.fill) : "none")} fillRule="evenodd"${stroke} /></svg>\n${indent}</div>`;
  } else if (n.type === "text") {
    const value = binding?.text ? `{${binding.text}}` : variantText ? `{${variantText}}` : n.runs?.length ? n.runs.map(runJsx).join("") : jsxText(n.text ?? "");
    out = `${indent}<${open} className={${cls}}${display}${mode}>${value}</${open}>`;
  } else if (n.children?.length) {
    out = `${indent}<${open} className={${cls}}${mode}>\n${n.children.map((c) => jsx(c, n, ctx, `${indent}  `)).join("\n")}\n${indent}</${open}>`;
  } else out = `${indent}<${open} className={${cls}}${mode} />`;
  if (binding?.shown) return `${indent}{${binding.shown} && (\n${out.replace(/^/gm, "  ")}\n${indent})}`;
  return out;
}

/** A part of a text that looks different. */
function runJsx(r: { text: string; bold?: boolean; italic?: boolean; color?: string; size?: number }): string {
  const style = Object.entries(runStyle(r)).map(([k, v]) => `${k.replace(/-(\w)/g, (_m, c: string) => c.toUpperCase())}: ${JSON.stringify(v)}`).join(", ");
  return style ? `<span style={{ ${style} }}>{${JSON.stringify(r.text)}}</span>` : `{${JSON.stringify(r.text)}}`;
}

/** What positions an instance in its parent, not what it looks like. */
function onlyPlace(s: Record<string, string>): Record<string, string> {
  const keep = ["position", "left", "top", "width", "height", "flex", "flex-shrink", "align-self"];
  return Object.fromEntries(Object.entries(s).filter(([k]) => keep.includes(k)));
}

function reactComponent(doc: DrawDoc, c: Component, name: string, names: Map<string, string>): ExportFile[] {
  const sheet = new Sheet("k");
  const binding = new Map<string, { text?: string; shown?: string }>();
  const variantText = new Map<string, string>();
  const params: string[] = [];
  const types: string[] = [];
  const variantCss: string[] = [];
  for (const p of c.props ?? []) {
    const id = camel(p.name);
    const values = Object.keys(p.variants ?? {});
    types.push(`  ${id}?: ${p.type === "bool" ? "boolean" : p.type === "variant" ? values.map((v) => JSON.stringify(v)).join(" | ") : "string"};`);
    params.push(`${id} = ${literal(p.default)}`);
    if (p.layer) binding.set(p.layer, { ...binding.get(p.layer), ...(p.type === "text" ? { text: id } : { shown: id }) });
    if (p.type !== "variant") continue;
    const layers = new Set(values.flatMap((v) => Object.keys(p.variants![v])));
    for (const layer of layers) {
      const texts = values.filter((v) => p.variants![v][layer]?.text !== undefined);
      if (texts.length) {
        const map = texts.map((v) => `${JSON.stringify(v)}: ${JSON.stringify(p.variants![v][layer].text)}`).join(", ");
        const base = findLayer(c.root, layer)?.text ?? "";
        variantText.set(layer, `(({ ${map} }) as Record<string, string>)[${id}] ?? ${JSON.stringify(base)}`);
      }
      for (const v of values) {
        const q = p.variants![v][layer];
        const base = findLayer(c.root, layer);
        if (!q || !base) continue;
        const { text: _text, ...look } = q;
        if (!Object.keys(look).length) continue;
        const rule = css({ ...base, ...look }, null, doc);
        const before = css(base, null, doc);
        const diff = Object.entries(rule).filter(([k, x]) => before[k] !== x && k !== "left" && k !== "top" && k !== "position");
        if (diff.length) variantCss.push(`[data-${id}="${v}"] [data-layer="${layer.replace(/"/g, "")}"], [data-${id}="${v}"][data-layer="${layer.replace(/"/g, "")}"]{${diff.map(([k, x]) => `${k}:${x}`).join(";")}}`);
      }
    }
  }
  const ctx: ReactCtx = { doc, sheet, names, binding, variantText, used: new Set() };
  const variantAttrs = (c.props ?? []).filter((p) => p.type === "variant").map((p) => ` data-${camel(p.name)}={${camel(p.name)}}`).join("");
  let body = jsx({ ...c.root, x: 0, y: 0 }, null, ctx, "    ");
  // The root takes the place the screen gives it, and says which variant it is.
  body = body.replace(/className=\{(s\.\w+)\}/, `className={[$1, className].filter(Boolean).join(" ")}${variantAttrs}`);
  if (variantCss.length) body = addLayerNames(body, c.root);
  const imports = [...ctx.used].filter((u) => u !== name).sort().map((u) => `import { ${u} } from "./${u}";`);
  const rules = [sheet.rules().replace(/position:absolute;left:0px;top:0px/, "position:relative"), ...variantCss.map((r) => `:global(${r.split("{")[0]}){${r.split("{")[1]}`)].join("\n");
  return [
    { path: `components/${name}.module.css`, content: `${rules}\n` },
    { path: `components/${name}.tsx`, content: [
      ...imports,
      `import s from "./${name}.module.css";`,
      "",
      `export type ${name}Props = {`,
      ...types,
      "  className?: string;",
      "};",
      "",
      `export function ${name}({ ${[...params, "className"].join(", ")} }: ${name}Props) {`,
      "  return (",
      body,
      "  );",
      "}",
      "",
    ].join("\n") },
  ];
}

function findLayer(n: DrawNode, name: string): DrawNode | null {
  if (n.name === name) return n;
  for (const c of n.children ?? []) {
    const hit = findLayer(c, name);
    if (hit) return hit;
  }
  return null;
}

/** Layers a variant changes are found by name. */
function addLayerNames(body: string, root: DrawNode): string {
  const order: string[] = [];
  const visit = (n: DrawNode) => {
    order.push(n.name);
    if (n.type !== "instance") n.children?.forEach(visit);
  };
  visit(root);
  let i = 0;
  return body.replace(/<(div|span) className=/g, (_m, tag) => `<${tag} data-layer=${JSON.stringify(order[i++] ?? "")} className=`);
}

/** Components, screens and tokens, ready for a React project. */
export function toReact(doc: DrawDoc): ExportFile[] {
  const compNames = unique((doc.components ?? []).map((c) => pascal(c.name, "Component")));
  const names = new Map((doc.components ?? []).map((c, i) => [c.id, compNames[i]]));
  const files: ExportFile[] = [{ path: "tokens.css", content: `/* ${SAMPLE_NOTE} */\n@import url("${fontsUrl(fontsUsed(doc))}");\nbody{font-family:${FONT}}\n${FOCUS_CSS}\n${tokensCss(doc)}\n${moves(doc) ? `${ANIM_CSS}\n` : ""}${doc.motions?.length ? `${motionSheet(doc)}\n` : ""}${answers(doc) ? `${INTERACT_CSS}\n` : ""}` }];
  (doc.components ?? []).forEach((c, i) => files.push(...reactComponent(doc, c, compNames[i], names)));
  const screenNames = unique(doc.screens.map((s) => pascal(s.name, "Screen")));
  doc.screens.forEach((s, i) => {
    const name = screenNames[i];
    const sheet = new Sheet("v");
    const ctx: ReactCtx = { doc, sheet, names, used: new Set() };
    const body = jsx({ ...s, x: 0, y: 0 }, null, ctx, "    ");
    files.push(
      { path: `screens/${name}.module.css`, content: `${sheet.rules()}\n` },
      { path: `screens/${name}.tsx`, content: [
        ...[...ctx.used].sort().map((u) => `import { ${u} } from "../components/${u}";`),
        `import s from "./${name}.module.css";`,
        "",
        `export function ${name}() {`,
        "  return (",
        body,
        "  );",
        "}",
        "",
      ].join("\n") },
    );
  });
  files.push({ path: "index.ts", content: [
    ...compNames.map((n) => `export { ${n} } from "./components/${n}";`),
    ...screenNames.map((n) => `export { ${n} } from "./screens/${n}";`),
    'import "./tokens.css";',
    "",
  ].join("\n") });
  return files;
}
