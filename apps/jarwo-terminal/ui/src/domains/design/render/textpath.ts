// Text on a path (Figma's text on path): a seal's lettering round a circle, a title on an
// arc, a wavy label. Drawn as SVG textPath inside the text layer's box; font, size, weight,
// letter spacing and colour come from the layer's CSS (inherited), so it looks like its text.
//
//   onPath="arc 140"   over the top of a circle of that radius (sagging: "arc -140")
//   onPath="circle"    all round the box, starting at the top
//   onPath="wave 12"   a wave of that height
//   onPath="M0 80 Q150 0 300 80"   any path in the box

const SAFE = /^[MmLlHhVvCcSsQqTtAaZz0-9\s,.\-eE]+$/;
let serial = 0;

export function parseTextPath(v: string): string {
  const t = v.trim();
  if (/^(arc\s+-?\d+(\.\d+)?|circle|wave(\s+\d+(\.\d+)?)?)$/.test(t)) return t;
  if (SAFE.test(t) && /^[Mm]/.test(t)) return t;
  throw new Error(`onPath: "arc 140", "arc -140", "circle", "wave 12" or a path "M0 80 Q150 0 300 80", got "${v.slice(0, 40)}"`);
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** The path in a w×h box. */
export function pathOf(spec: string, w: number, h: number, size: number): string {
  const [kind, arg] = spec.split(/\s+/);
  if (kind === "circle") {
    // The baseline a letter height inside the box edge, so the letters sit within a ring.
    const r = Math.max(1, Math.min(w, h) / 2 - size * 1.15);
    const cx = w / 2, cy = h / 2;
    // From the bottom, clockwise, as two halves (one arc back to its start draws nothing):
    // its middle, where centred text sits, is the top.
    return `M${r2(cx)} ${r2(cy + r)} A${r2(r)} ${r2(r)} 0 0 1 ${r2(cx)} ${r2(cy - r)} A${r2(r)} ${r2(r)} 0 0 1 ${r2(cx)} ${r2(cy + r)}`;
  }
  if (kind === "arc") {
    const R = Math.max(w / 2, Math.abs(Number(arg)));
    const up = Number(arg) >= 0;
    const sag = R - Math.sqrt(Math.max(0, R * R - (w / 2) ** 2));
    // Up: the ends on the baseline at the bottom, the middle raised by the sag; down: the other way.
    const y0 = up ? Math.max(size + sag, h - size * 0.25) : size * 0.9;
    return `M0 ${r2(y0)} A${r2(R)} ${r2(R)} 0 0 ${up ? 1 : 0} ${r2(w)} ${r2(y0)}`;
  }
  if (kind === "wave") {
    const a = Number(arg ?? 10);
    const mid = h / 2 + size * 0.3;
    const n = Math.max(1, Math.round(w / 120));
    const step = w / n;
    let d = `M0 ${r2(mid)}`;
    for (let i = 0; i < n; i++) d += ` Q${r2(i * step + step / 4)} ${r2(mid - a)} ${r2(i * step + step / 2)} ${r2(mid)} T${r2((i + 1) * step)} ${r2(mid)}`;
    return d;
  }
  return spec;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The text set along its path, centred on it. */
export function textPathHtml(n: { w: number; h: number; text?: string; fontSize?: number; onPath?: string; textAlign?: string }): string {
  if (!n.onPath) return "";
  const id = `dwtp${(serial = (serial + 1) % 1e9)}`;
  const d = pathOf(n.onPath, n.w, n.h, n.fontSize ?? 16);
  const align = n.textAlign === "left" ? ["0%", "start"] : n.textAlign === "right" ? ["100%", "end"] : ["50%", "middle"];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n.w} ${n.h}" style="display:block;width:100%;height:100%;overflow:visible"><path id="${id}" d="${d}" fill="none"/><text fill="currentColor" font-size="${n.fontSize ?? 16}"><textPath href="#${id}" startOffset="${align[0]}" text-anchor="${align[1]}">${esc(n.text ?? "")}</textPath></text></svg>`;
}
