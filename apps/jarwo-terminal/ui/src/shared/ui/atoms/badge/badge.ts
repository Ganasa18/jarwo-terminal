import type { AgentProfile } from "@shared/api/types";
import { el } from "../../../helpers/dom";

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
