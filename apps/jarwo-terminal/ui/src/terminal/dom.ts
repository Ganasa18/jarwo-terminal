// Small DOM helpers shared by the Jarwo Terminal views.
import type { AgentProfile, SessionState } from "./model";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

const SVG = "http://www.w3.org/2000/svg";

/** A stroked 24×24 icon from path data. */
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
};

/** The two-letter agent badge in its colour. */
export function badge(agent: AgentProfile | undefined, small = false): HTMLElement {
  const b = el("span", `ag${small ? " sm" : ""}`, agent?.short ?? "?");
  b.style.setProperty("--ag", agent?.color ?? "#555560");
  if (agent && isLight(agent.color)) b.classList.add("ink");
  return b;
}

function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 190;
}

export const STATE_WORD: Record<SessionState, string> = {
  busy: "bekerja",
  ask: "minta izin",
  idle: "menunggu",
  done: "selesai",
};

/** "bekerja · Edit backup.rs" — the state word once, then what it does. */
export function stateText(state: SessionState, detail: string): string {
  const word = STATE_WORD[state];
  if (!detail || detail === word) return word;
  return detail.startsWith(word) ? detail : `${word} · ${detail}`;
}

/** "baru", "5m", "2j", "3h": how long ago, short. */
export function ago(ms: number): string {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (min < 1) return "baru";
  if (min < 60) return `${min}m`;
  if (min < 48 * 60) return `${Math.round(min / 60)}j`;
  return `${Math.round(min / 1440)}h`;
}

export function kbd(text: string): HTMLElement {
  return el("kbd", "", text);
}
