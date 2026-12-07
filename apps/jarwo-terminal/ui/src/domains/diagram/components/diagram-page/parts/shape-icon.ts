import { shapePath, type Kind } from "../../../model/diagram";

const SVG = "http://www.w3.org/2000/svg";

/** A palette button's little picture of its shape. */
export function shapeIcon(kind: Kind): SVGSVGElement {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "-2 -2 32 24");
  const path = document.createElementNS(SVG, "path");
  const d = kind === "table" ? "M0 0H28V20H0Z M0 6H28 M0 13H28" : kind === "group" ? "M0 0H28V20H0Z" : kind === "text" ? "" : shapePath(kind, 28, 20);
  path.setAttribute("d", d);
  if (kind === "group") path.setAttribute("stroke-dasharray", "3 2");
  s.append(path);
  if (kind === "text") {
    const t = document.createElementNS(SVG, "text");
    t.setAttribute("x", "14");
    t.setAttribute("y", "15");
    t.setAttribute("text-anchor", "middle");
    t.textContent = "T";
    s.append(t);
  }
  return s;
}
