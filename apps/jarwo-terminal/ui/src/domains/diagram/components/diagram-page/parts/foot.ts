// Under the canvas: what the diagram holds. And the diagram as an agent
// reads it (Markdown and a picture), for the Agen tab to put beside it.
import { el } from "@shared/helpers/dom";
import { toMarkdown } from "../../../model/diagram";
import { toMarkdown as sequenceMarkdown } from "../../../model/sequence";
import type { PageCtx } from "../context";

/** The diagram as the agent reads it, and its picture (base64 PNG). */
export async function exported(ctx: PageCtx): Promise<{ markdown: string; png: string }> {
  const { s, canvas, seq } = ctx;
  return s.sequence ? { markdown: sequenceMarkdown(seq.text, s.name), png: await seq.png() } : { markdown: toMarkdown(canvas.doc, s.name), png: await canvas.png() };
}

export function drawFoot(ctx: PageCtx, foot: HTMLElement): void {
  const { s, canvas, seq } = ctx;
  foot.replaceChildren();
  if (!s.name) return;
  foot.append(el("span", "gcount", s.sequence ? seq.counts() : `${canvas.doc.nodes.length} bentuk · ${canvas.doc.edges.length} garis`));
}
