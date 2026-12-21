// A spec document's first page drawn as a PNG: a sheet of paper with its
// title, headings, text, lists and table rows, cut where the page ends. The
// Chat card shows it (on the PC and the phone) in place of the document.
import { pageBlocks, type PageBlock } from "../../model/page";

const W = 250;
const H = 310;
const PAD = 18;
const SCALE = 3.5;
const FONT = '"Segoe UI", system-ui, sans-serif';
const MONO = 'Consolas, "Cascadia Mono", monospace';
const C = { paper: "#f7f6f2", ink: "#1d2128", text: "#474d57", dim: "#7a808a", rule: "#dcdad3", box: "#ebe9e2" };

/** Base64 PNG of the first page; `file` ("PRD.md") is the label on top. */
export async function docPicture(markdown: string, title: string, file: string): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "top";
  const width = W - PAD * 2;
  let y = PAD;
  const room = (h: number) => y + h <= H - PAD + 4;

  ctx.font = `600 8px ${MONO}`;
  ctx.fillStyle = C.dim;
  ctx.fillText(file.replace(/\.md$/i, "").toUpperCase(), PAD, y);
  y += 15;

  const blocks: PageBlock[] = pageBlocks(markdown);
  if (!blocks.some((b) => b.t === "title")) blocks.unshift({ t: "title", text: title });
  for (const b of blocks) {
    if (b.t === "gap") {
      y += 6;
      continue;
    }
    if (b.t === "diagram") {
      if (!room(32)) break;
      ctx.fillStyle = C.box;
      ctx.fillRect(PAD, y + 2, width, 26);
      ctx.font = `10px ${FONT}`;
      ctx.fillStyle = C.dim;
      ctx.fillText("Diagram alur", PAD + 8, y + 10);
      y += 34;
      continue;
    }
    const style = {
      title: { font: `600 17px ${FONT}`, ink: C.ink, line: 21, before: 0, after: 7, indent: 0 },
      heading: { font: `600 11.5px ${FONT}`, ink: C.ink, line: 15, before: 5, after: 1, indent: 0 },
      text: { font: `10.5px ${FONT}`, ink: C.text, line: 14, before: 0, after: 2, indent: 0 },
      item: { font: `10.5px ${FONT}`, ink: C.text, line: 14, before: 0, after: 1, indent: 11 },
      quote: { font: `italic 10.5px ${FONT}`, ink: C.dim, line: 14, before: 0, after: 2, indent: 10 },
      row: { font: `10px ${FONT}`, ink: C.text, line: 14, before: 0, after: 3, indent: 0 },
    }[b.t];
    ctx.font = style.font;
    const lines = wrap(ctx, b.text, width - style.indent);
    y += style.before;
    if (!room(style.line)) break;
    if (b.t === "item") {
      ctx.fillStyle = C.dim;
      ctx.fillText("•", PAD + 2, y);
    }
    if (b.t === "quote") {
      ctx.fillStyle = C.rule;
      ctx.fillRect(PAD, y, 3, Math.min(lines.length * style.line, H - PAD - y));
    }
    ctx.fillStyle = style.ink;
    let cut = false;
    for (const text of lines) {
      if (!room(style.line)) {
        cut = true;
        break;
      }
      ctx.fillText(text, PAD + style.indent, y);
      y += style.line;
    }
    if (b.t === "row") {
      ctx.fillStyle = C.rule;
      ctx.fillRect(PAD, y, width, 1);
    }
    y += style.after;
    if (cut) break;
  }
  return canvas.toDataURL("image/png").split(",")[1];
}

/** Lines no wider than `max` (a word longer than a line is cut). */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= max) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    line = word;
    while (ctx.measureText(line).width > max && line.length > 1) {
      let n = line.length - 1;
      while (n > 1 && ctx.measureText(line.slice(0, n)).width > max) n--;
      out.push(line.slice(0, n));
      line = line.slice(n);
    }
  }
  if (line) out.push(line);
  return out;
}
