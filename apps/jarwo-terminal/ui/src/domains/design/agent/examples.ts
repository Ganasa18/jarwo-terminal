// The worked screens (domains/design/data/layout-examples.ts) as an agent reads them:
// kanvas_gaya with contoh gives one in full, and picking a concept names the nearest one.
import { LAYOUT_EXAMPLES, type LayoutExample } from "../data/layout-examples";
import { FREE, type Free } from "../model/boxes";

/** The example nearest to a product; the first when nothing is known of it. */
export const nearestExample = (product: string | undefined): LayoutExample => LAYOUT_EXAMPLES.find((e) => product && e.suits[0] === product) ?? LAYOUT_EXAMPLES.find((e) => product && e.suits.includes(product)) ?? LAYOUT_EXAMPLES[0];

/** Said with the concept: the way of working, and where to see it done. */
export function exampleHint(product: string | undefined): string {
  const e = nearestExample(product);
  return `Before op layout read one worked screen: kanvas_gaya with contoh="${e.name}" (${e.idea})`;
}

export function exampleText(name: string | undefined): string {
  const e = name?.trim() ? LAYOUT_EXAMPLES.find((x) => x.name.toLowerCase() === name.trim().toLowerCase()) : undefined;
  if (!e) return `Worked screens, made layout first (kanvas_gaya with contoh for one in full):\n${LAYOUT_EXAMPLES.map((x) => `- ${x.name} (${x.suits.join(", ")}): ${x.idea}`).join("\n")}`;
  const boxes = (e.ops[0].boxes ?? []) as { name: string; free?: string }[];
  const loose = boxes.filter((b) => b.free && FREE.some((f: Free) => b.free!.includes(f))).map((b) => `${b.name} (${b.free})`);
  return [
    `# ${e.name}: a worked screen`,
    e.idea,
    `Leaves the grid: ${loose.join(", ")}. Everything else is tidy.`,
    "What to take from it: the subject's own object drawn or cut out as layers; one word or number far bigger than the rest, in a face with character; shapes that curve (Vector), real shadows, things in front of and behind each other; then plain, readable small text. What not to take: its subject, colours, faces or composition. Yours come from your product and concept (use your $tokens where this writes colours).",
    "A photo cut to a shape: src on an Ellipse, or a Vector with mask=\"true\" before the Image. Look at the photo first (kanvas_lihat) and set fit=\"crop N\" and focus=\"x y\" until the thing fills the shape: this crop fits this photo only.",
    "The operations, in the order they were sent (the owner approved the boxes after the first):",
    ...e.ops.map((o) => JSON.stringify(o)),
  ].join("\n");
}
