// Nothing selected, as in Figma: the page (its screens, tidy them up), the
// variables, the design's references and Export. With the Frame tool on: the
// frame sizes to click instead.
import { el } from "@shared/helpers/dom";
import { pageOf } from "../../../model/document";
import { presetList } from "../../../kit/presets";
import { tidy } from "../../design-page/actions";
import { icon, ICONS } from "../../menus/menus";
import type { InspectorCtx } from "../context";
import { section } from "../fields/fields";
import { designSection, type RefHost } from "./reference";

const SWATCHES = 8;

/** The variables in one row that opens their table. */
function variablesRow(ctx: InspectorCtx): HTMLElement {
  const doc = ctx.canvas.doc;
  const count = Object.keys(doc.tokens ?? {}).length + Object.keys(doc.numbers ?? {}).length + Object.keys(doc.styles ?? {}).length;
  const row = el("button", "dwp-link");
  row.type = "button";
  const sw = el("span", "dwp-swatches");
  for (const x of Object.values(doc.tokens ?? {}).slice(0, SWATCHES)) {
    const i = el("i");
    i.style.background = x.light ?? "#888";
    sw.append(i);
  }
  row.append(sw.childElementCount ? sw : icon(ICONS.variables), el("span", "l", "Colours, numbers, text styles"), el("em", "", String(count)));
  row.addEventListener("click", () => ctx.hooks.variables());
  return row;
}

export function canvasSections(ctx: InspectorCtx, refs: RefHost): HTMLElement[] {
  const c = ctx.canvas;
  if (c.tool === "frame") return [section("Frame", [el("span", "dwp-note", "Click a size, or drag on the canvas."), presetList((p) => c.addScreen(p.name, p.w, p.h), () => ctx.draw())])];
  const screens = c.doc.screens.filter((s) => pageOf(c.doc, s) === c.page).length;
  const page = el("div", "dwp-line");
  const tidyUp = el("button", "btn dwp-mini", "Tidy up");
  tidyUp.type = "button";
  tidyUp.title = "Lay out every screen in rows";
  tidyUp.disabled = !screens || !!c.scope;
  tidyUp.addEventListener("click", () => tidy(c));
  page.append(el("span", "", `${screens} ${screens === 1 ? "screen" : "screens"}`), tidyUp);
  return [
    section("Page", [page]),
    section("Variables", [variablesRow(ctx)]),
    designSection(refs),
    section("Export", [], { label: "+", run: () => ctx.hooks.exportDesign() }),
  ];
}
