// Text on the canvas uses Google Fonts only: free to use and to ship. The list is
// fixed, so every family is known to have these weights (Google refuses a
// request naming a weight a family lacks), and a name goes into a URL safely.
// Without internet the text falls back to the system's font.
import type { DrawDoc } from "../model/document";

export const DEFAULT_FONT = "DM Sans";
export const FONTS = [
  "DM Sans", "Inter", "Roboto", "Open Sans", "Poppins", "Montserrat", "Lato", "Nunito", "Plus Jakarta Sans", "Work Sans", "Source Sans 3", "Manrope", "Space Grotesk", "Outfit",
  // Sans with more character than the defaults above: what a design skill or a
  // brand picks when the common faces would make the screen look generic.
  "IBM Plex Sans", "Instrument Sans", "Geist", "Figtree", "Sora", "Public Sans", "Archivo", "Bricolage Grotesque",
  "Hanken Grotesk", "Schibsted Grotesk", "Familjen Grotesk", "Albert Sans", "Onest", "Libre Franklin", "Karla",
  "Rubik", "Red Hat Display", "Epilogue", "Lexend", "Be Vietnam Pro", "Funnel Display", "Unbounded", "Syne",
  "Playfair Display", "Merriweather", "Lora",
  "IBM Plex Serif", "Instrument Serif", "Newsreader", "Source Serif 4", "Young Serif", "Gloock",
  // Book, fantasy and game type: classic serifs, an engraved capital face, display faces.
  "Cormorant Garamond", "EB Garamond", "Crimson Pro", "Spectral", "Fraunces", "Cinzel", "DM Serif Display", "Bebas Neue",
  "JetBrains Mono", "IBM Plex Mono", "Geist Mono", "DM Mono", "Space Mono",
];
const AXES = "ital,wght@0,400;0,500;0,600;0,700;1,400;1,700";
/** Families without every weight or an italic: only what they have (else Google refuses the whole request). */
const OWN_AXES: Record<string, string> = {
  Cinzel: "wght@400;500;600;700",
  "DM Serif Display": "ital@0;1",
  "Bebas Neue": "",
  "Instrument Serif": "ital@0;1",
  "Young Serif": "",
  Gloock: "",
  "Funnel Display": "wght@400;500;600;700",
  Unbounded: "wght@400;500;600;700",
  Syne: "wght@400;500;600;700",
  Sora: "wght@400;500;600;700",
  Onest: "wght@400;500;600;700",
  Geist: "wght@400;500;600;700",
  "Geist Mono": "wght@400;500;600;700",
  "Bricolage Grotesque": "wght@400;500;600;700",
  Lexend: "wght@400;500;600;700",
  "DM Mono": "ital,wght@0,400;0,500;1,400",
  "Space Mono": "ital,wght@0,400;0,700;1,400;1,700",
};

export const fontStack = (family: string) => `"${family}",system-ui,sans-serif`;

/** The families a design uses, the default one always. */
export function fontsUsed(doc: DrawDoc): string[] {
  const used = new Set([DEFAULT_FONT]);
  // Anywhere: also what an instance or a variant changes.
  const visit = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (k === "fontFamily" && typeof x === "string" && FONTS.includes(x)) used.add(x);
      else if (typeof x === "object") visit(x);
    }
  };
  visit([doc.screens, doc.components, doc.styles]);
  return [...used];
}

export function fontsUrl(families: string[]): string {
  return `https://fonts.googleapis.com/css2?${families.map((f) => {
    const axes = OWN_AXES[f] ?? AXES;
    return `family=${f.replace(/ /g, "+")}${axes ? `:${axes}` : ""}`;
  }).join("&")}&display=swap`;
}

const loaded = new Set<string>();

/** Into the window: each family once, also while the design changes. */
export function loadFonts(families: string[]): void {
  const fresh = families.filter((f) => !loaded.has(f));
  if (!fresh.length) return;
  fresh.forEach((f) => loaded.add(f));
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = fontsUrl(fresh);
  const sheet = new Promise<void>((done) => {
    link.onload = link.onerror = () => done();
  });
  fresh.forEach((f) => sheets.set(f, sheet));
  document.head.append(link);
}

const sheets = new Map<string, Promise<void>>();

/** Until these families are really there (or `ms` passed): text measured before
 *  that is measured in a fallback font, wider, and wraps where it will not. */
export async function fontsReady(families: string[], ms: number): Promise<void> {
  loadFonts(families);
  const all = (async () => {
    await Promise.all(families.map((f) => sheets.get(f)));
    await Promise.all(families.flatMap((f) => ["400", "600", "700"].map((w) => document.fonts.load(`${w} 16px "${f}"`).catch(() => []))));
  })();
  await Promise.race([all, new Promise((done) => setTimeout(done, ms))]);
}
