export const SVG = "http://www.w3.org/2000/svg";

/** An SVG element with its attributes. */
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** The line ends (arrow, open, diamond, dot, ER "one" and "many"), coloured like their line. */
export function markerDefs(): SVGDefsElement {
  const defs = svg("defs");
  for (const [id, d, filled] of [
    ["arrow", "M0 0L10 5L0 10z", true],
    ["open", "M0 0L10 5L0 10", false],
    ["diamond", "M0 5L5 0L10 5L5 10z", true],
    ["dot", "M5 1.5a3.5 3.5 0 1 0 .01 0z", true],
    ["one", "M6 0V10M9 0V10", false],
    ["many", "M10 5L0 0M10 5L0 10M10 5H0M3 0V10", false],
  ] as const) {
    const er = id === "one" || id === "many";
    const m = svg("marker", { id: `dg-${id}`, viewBox: "-1 -1 12 12", refX: er ? 10 : 9, refY: 5, markerWidth: er ? 14 : 9, markerHeight: er ? 14 : 9, orient: "auto-start-reverse", markerUnits: "userSpaceOnUse" });
    m.append(svg("path", { d, fill: filled ? "context-stroke" : "none", stroke: "context-stroke", "stroke-width": 1.4 }));
    defs.append(m);
  }
  return defs;
}
