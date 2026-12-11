// A plugin's icon as an SVG element.
import type { IconSpec } from "../../model/contributions";
import { pluginIcon } from "../../model/icon-paths";
import { icon } from "@shared/ui/atoms/icon/icon";

export function iconOf(spec: IconSpec, className = "icon"): SVGSVGElement {
  const { d, viewBox, fill } = pluginIcon(spec);
  const svg = icon(d, className);
  svg.setAttribute("viewBox", viewBox);
  if (fill) {
    svg.style.fill = "currentColor";
    svg.style.stroke = "none";
  }
  return svg;
}
