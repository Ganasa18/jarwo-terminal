const SVG = "http://www.w3.org/2000/svg";

/** A stroked 24×24 icon from path data ("|" separates paths). */
export function icon(d: string, className = "icon"): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", className);
  svg.setAttribute("aria-hidden", "true");
  for (const part of d.split("|")) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", part);
    svg.append(path);
  }
  return svg;
}

/** The window's own icons (the canvas's are domains/design/data/icons.json). */
export const ICONS = {
  plus: "M12 5v14M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|m20 20-3.5-3.5",
  phone: "M9 2h6a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z|M11 18h2",
  agents: "m4 17 6-6-6-6|M12 19h8",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  file: "M6 3h9l4 4v14H6z",
  branch: "M6 4v12|M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z|M18 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z|M18 10c0 4-6 3-10 6",
  handoff: "M4 12h12|M12 6l6 6-6 6|M20 5v14",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z|M12 8v4l2 2",
  node: "M12 2 3 7v10l9 5 9-5V7z",
  splitRight: "M4 5h16v14H4z|M12 5v14",
  splitDown: "M4 5h16v14H4z|M4 12h16",
  git: "M12 3l9 9-9 9-9-9z|M12 8v5|M12 13l3 3",
};
