// The golden ratio as a design scale (owner 2026-11-07, "masukin Fibonacci
// sequence"): type steps of 1.618 per two sizes (base × φ^(k/2)), spacing on
// the Fibonacci numbers. `op tokens, scale` writes them; kanvas_nilai then
// holds the screen to them instead of the 4/8 grid.
import type { DrawDoc, TextStyle } from "./draw-model";

export const PHI = 1.618;
/** Spacing a golden design may use. */
export const FIBONACCI = [2, 3, 5, 8, 13, 21, 34, 55, 89];
const STEPS: [string, number, number][] = [["meta", -1, 500], ["body", 0, 400], ["subtitle", 1, 600], ["title", 2, 700], ["headline", 3, 700], ["display", 4, 700]];

export interface Scale {
  kind: "golden";
  base: number;
}

/** "golden 16" → the scale; anything else is not one. */
export function parseScale(v: string): Scale | null {
  const [kind, base] = v.trim().split(/\s+/);
  if (kind !== "golden" && kind !== "fibonacci") return null;
  const b = Number(base ?? 16);
  return { kind: "golden", base: Number.isFinite(b) && b >= 10 && b <= 24 ? b : 16 };
}

/** The type sizes of the scale, small to large, rounded to whole px. */
export function scaleSizes(s: Scale): number[] {
  return STEPS.map(([, k]) => Math.round(s.base * Math.pow(PHI, k / 2)));
}

/** Text styles and spacing numbers the scale gives a design. */
export function scaleTokens(s: Scale): { styles: Record<string, TextStyle>; numbers: Record<string, number> } {
  const styles: Record<string, TextStyle> = {};
  STEPS.forEach(([name, k, weight]) => {
    const size = Math.round(s.base * Math.pow(PHI, k / 2));
    styles[name] = { fontSize: size, fontWeight: weight, lineHeight: k >= 2 ? 1.15 : 1.45 };
  });
  const numbers: Record<string, number> = {};
  FIBONACCI.slice(1, 8).forEach((v, i) => (numbers[`space${i + 1}`] = v));
  return { styles, numbers };
}

/** A size is on the scale when it is within 1 px of a step. */
export const onScale = (doc: DrawDoc, size: number) => !doc.scale || scaleSizes(doc.scale).some((s) => Math.abs(s - size) <= 1);
