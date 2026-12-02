// Exported pages that a keyboard and a screen reader can use (docs/buddy/ANTI_AI_SLOP_DESIGN.md
// §8): what can be pressed is a focusable button with a visible focus ring and answers Enter and
// Space; a picture says what it is; a field says what it is for; navigation is marked. The layers
// stay divs, so the look is what the canvas showed.
import type { DrawNode } from "./draw-model";

const ACTION = new Set(["primary", "secondary", "tertiary", "destructive"]);
const hasText = (n: DrawNode): boolean => n.type === "text" || (n.children ?? []).some(hasText);

/** The accessibility attributes of a layer, as [name, value] pairs. */
export function a11yPairs(n: DrawNode): [string, string][] {
  const out: [string, string][] = [];
  const action = !!n.link || (!!n.role && ACTION.has(n.role)) || !!n.press;
  if (action) {
    out.push(["role", n.link && !n.role ? "link" : "button"], ["tabindex", "0"]);
    // An icon-only button is named by its layer.
    if (!hasText(n)) out.push(["aria-label", n.name]);
    return out;
  }
  if (n.role === "input") return [["role", "textbox"], ["aria-label", n.name.replace(/^(input|field)\s+/i, "")]];
  if (n.role === "nav") return [["role", "navigation"], ["aria-label", n.name]];
  if (n.role === "status") return [["role", "status"]];
  const picture = !!n.image || !!n.src || !!n.art;
  if (picture && !hasText(n)) out.push(["role", "img"], ["aria-label", n.credit ? `${n.name} (${n.credit})` : n.name]);
  return out;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export const a11yHtml = (n: DrawNode) => a11yPairs(n).map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
export const a11yJsx = (n: DrawNode) => a11yPairs(n).map(([k, v]) => (k === "tabindex" ? " tabIndex={0}" : ` ${k}=${JSON.stringify(v)}`)).join("");

/** A visible focus ring, and Enter or Space pressing what is focused. */
export const FOCUS_CSS = `[role=button]:focus-visible,[role=link]:focus-visible,[tabindex]:focus-visible{outline:2px solid #3d8bfd;outline-offset:3px}
[role=button],[role=link]{cursor:pointer}`;
export const KEYS_JS = `document.addEventListener("keydown",function(e){var t=e.target;if((e.key==="Enter"||e.key===" ")&&t&&t.matches&&t.matches("[role=button],[role=link]")){e.preventDefault();t.click()}});`;

/** Said at the top of an export: names, numbers and quotes in a design are samples. */
export const SAMPLE_NOTE = "Content in this design (names, numbers, quotes, testimonials) is sample content from the mockup: replace it with real data before publishing.";
