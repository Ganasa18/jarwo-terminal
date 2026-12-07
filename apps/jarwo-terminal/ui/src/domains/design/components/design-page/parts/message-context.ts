// What a message from the canvas is about (the composer and the side chat):
// where — the design, the screen, the element — and how far the agent looks.
import { toMarkup } from "../../../model/markup/markup";
import type { DrawCanvas } from "../../canvas/canvas";

/** How much of the selection's markup goes with a message. */
const MARKUP_MAX = 2500;

export function aboutSelection(canvas: DrawCanvas, name: string): { where: string; scope: string } {
  const picked = canvas.node();
  const on = canvas.currentScreen();
  const element = picked && picked.id !== on?.id ? picked : null;
  const where = `On the canvas, design "${name}"${on ? `, screen "${on.name}"` : ""}${element ? `, element "${element.name}" (id ${canvas.selected})` : ""}`;
  // An agent once named the design after the brand ("Kopi Senja") and built it off-screen (2026-11-10).
  if (!on) return { where, scope: `Pass desain "${name}" to every kanvas tool, also for a new product: the brand goes in the screens, not in the design name. Change it with kanvas_tulis.` };
  // What it is about, right here: no need to read anything else.
  const around = (element && canvas.parentOf()) || element || on;
  const markup = toMarkup(canvas.doc, around, 3);
  const shown = markup.length > MARKUP_MAX ? `${markup.slice(0, MARKUP_MAX)}\n…` : markup;
  return { where, scope: `Current markup:\n${shown}\n\nOnly this ${element ? "element and what it needs" : "screen"}: change it with kanvas_tulis, check that one screen with kanvas_lihat. Do not read, look at or change other screens unless the request needs it.` };
}

/** The side chat's chip: only a picked screen or element narrows the message. */
export function chatLabel(canvas: DrawCanvas): string {
  const on = canvas.selected ? canvas.currentScreen() : null;
  const picked = canvas.node();
  return on ? `${on.name}${picked && picked.id !== on.id ? ` › ${picked.name}` : ""}` : "";
}

/** The side chat's message as the agent gets it; with nothing picked it is about the whole design. */
export function wrapMessage(canvas: DrawCanvas, name: string, text: string): string {
  if (!name) return text;
  if (canvas.selected) {
    const { where, scope } = aboutSelection(canvas, name);
    return `${where}: ${text}\n\n${scope}`;
  }
  return `On the canvas, design "${name}": ${text}${canvas.doc.screens.length ? "" : `\n\n${aboutSelection(canvas, name).scope}`}`;
}
