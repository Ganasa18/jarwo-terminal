// Style directions an agent can start from (kanvas_gaya), so designs differ by
// product instead of all looking alike: each is colour tokens with a light and a
// dark value, two Google fonts, radii, text styles, and ornament ideas in words.
// Applied with {op:"tokens", direction:"editorial"}; the agent adjusts after.
// Each also says where it sits on the concept axes (domains/design/agent/concepts.ts): its colour strategy,
// its type character and how bold it is, so concept cards can be dealt apart from each other.
// A token's first value is the direction's own look: a dark or full-colour direction is dark
// or coloured in the default mode (docs/buddy/ANALISA-VARIASI-DESAIN.md: every run came out
// light because the dark look hid in the second value).
import type { ColourKey, TypeKey } from "./concepts";

export interface Direction {
  name: string;
  /** What it suits, in a line. */
  fits: string;
  fonts: { display: string; body: string };
  tokens: Record<string, [string, string]>;
  numbers: Record<string, number>;
  styles: Record<string, Record<string, string | number>>;
  /** Ideas for ornament and detail, for the agent to read. */
  notes: string;
  colour: ColourKey;
  type: TypeKey;
  /** 1 calm … 5 loud. */
  bold: number;
  /** Product tags (domains/design/references/refs.ts TAGS.product) it is a habit for; a card outside them is the wild one. */
  products: string[];
}

const text = (display: string, body: string, displayWeight = 700, tight = -0.6, size = 34) => ({
  display: { fontFamily: display, fontSize: size, fontWeight: displayWeight, letterSpacing: tight, lineHeight: 1.1 },
  title: { fontFamily: display, fontSize: 20, fontWeight: displayWeight, letterSpacing: tight / 2 },
  body: { fontFamily: body, fontSize: 15, fontWeight: 500 },
  label: { fontFamily: body, fontSize: 13, fontWeight: 600 },
  meta: { fontFamily: body, fontSize: 12, fontWeight: 500 },
});

export const DIRECTIONS: Direction[] = [
  {
    name: "editorial",
    fits: "wellness, studios, food, culture, slow brands",
    fonts: { display: "Lora", body: "Manrope" },
    tokens: {
      bg: ["#f5efe6", "#141210"], surface: ["#fffaf3", "#1e1b18"], sunk: ["#ebe2d5", "#2a2622"], ink: ["#2a211b", "#f3ebe0"], muted: ["#6e6157", "#b3a597"], line: ["#e2d6c6", "#352f29"],
      accent: ["#9f4724", "#e08158"], onAccent: ["#fffaf3", "#1a120d"], accent2: ["#4b5a45", "#a9bc9f"], onAccent2: ["#f5efe6", "#141210"],
    },
    numbers: { r: 22, rs: 14 },
    styles: text("Lora", "Manrope", 500, -0.5),
    colour: "neutral-accent", type: "serif", bold: 2, products: ["food","health","services","media"],
    notes: "Serif titles at 500, sans for everything else. Thin concentric rings or arcs in a corner of the hero card (Ellipse with stroke, 15% opacity). Warm photos (art=\"portrait\").",
  },
  {
    name: "fintech",
    fits: "money, crypto, dashboards, trackers",
    fonts: { display: "Plus Jakarta Sans", body: "Plus Jakarta Sans" },
    tokens: {
      bg: ["#f3f4f6", "#0b0c0e"], surface: ["#ffffff", "#16181b"], sunk: ["#eceef1", "#202327"], ink: ["#0f1115", "#f2f3f5"], muted: ["#5f6670", "#a1a7b0"], line: ["#e6e8eb", "#262a2f"],
      accent: ["#d4f36b", "#d4f36b"], onAccent: ["#0f1115", "#0f1115"], accent2: ["#1e4d3b", "#7fd3a4"], onAccent2: ["#ffffff", "#0b0c0e"],
    },
    numbers: { r: 24, rs: 14 },
    styles: text("Plus Jakarta Sans", "Plus Jakarta Sans", 800, -1.2),
    colour: "neutral-accent", type: "grotesk", bold: 2, products: ["finance","dashboard"],
    notes: "Big numbers in display at 800 with tight letter spacing. A dark card with a radial glow of the accent and engraved lines (texture=\"lines 120 #d4f36b 12%\"), a gold chip, contactless icon. Donut and bar charts (<Chart>). Dark pill navigation with the accent on the active item.",
  },
  {
    name: "brutal",
    fits: "creative tools, events, youth brands, portfolios",
    fonts: { display: "Space Grotesk", body: "Space Grotesk" },
    tokens: {
      bg: ["#fffdf5", "#111111"], surface: ["#ffffff", "#1b1b1b"], sunk: ["#f1eee2", "#262626"], ink: ["#111111", "#fffdf5"], muted: ["#4a4a4a", "#bdbdbd"], line: ["#111111", "#fffdf5"],
      accent: ["#ffe14d", "#ffe14d"], onAccent: ["#111111", "#111111"], accent2: ["#ff5c39", "#ff7a5c"], onAccent2: ["#111111", "#111111"],
    },
    numbers: { r: 6, rs: 4 },
    styles: text("Space Grotesk", "Space Grotesk", 700, -0.8),
    colour: "mono-block", type: "grotesk", bold: 4, products: ["media","social","education","other"],
    notes: "Hard 2px strokes in $line on cards and buttons, an offset shadow (shadow=\"4 4 0 0 #111111\"), flat accent blocks, uppercase labels with letter spacing 1, no gradients, no blur. Big type, tight radius.",
  },
  {
    name: "soft",
    fits: "health, kids, habits, social, onboarding",
    fonts: { display: "Outfit", body: "Outfit" },
    tokens: {
      bg: ["#f6f6fb", "#101018"], surface: ["#ffffff", "#1a1a26"], sunk: ["#ececf6", "#242433"], ink: ["#25264a", "#ecebff"], muted: ["#666785", "#a9aac8"], line: ["#e3e3f0", "#2c2c3d"],
      accent: ["#6b6cf6", "#9a9bff"], onAccent: ["#ffffff", "#101018"], accent2: ["#ffb3a7", "#ffb3a7"], onAccent2: ["#3a1d18", "#3a1d18"],
    },
    numbers: { r: 28, rs: 18 },
    styles: text("Outfit", "Outfit", 600, -0.4),
    colour: "neutral-accent", type: "rounded", bold: 1, products: ["health","social","education"],
    notes: "Pastel tinted panels holding white cards, radius 28, soft long shadows (shadow=\"0 18 40 -16 #25264a33\"), a mesh texture behind the hero (texture=\"mesh #ffd6cf #d9d9ff #c9f2e6\"), round avatars, friendly illustrations from shapes.",
  },
  {
    name: "warm-dark",
    fits: "premium, night, music, hospitality, luxury",
    fonts: { display: "Playfair Display", body: "Work Sans" },
    tokens: {
      bg: ["#17100d", "#0c0807"], surface: ["#221814", "#15100d"], sunk: ["#0f0a08", "#070504"], ink: ["#f6e9dc", "#f6e9dc"], muted: ["#b9a291", "#a8927f"], line: ["#3a2c24", "#2a201b"],
      accent: ["#f2b38a", "#f2b38a"], onAccent: ["#24170f", "#24170f"], accent2: ["#e7c9a5", "#e7c9a5"], onAccent2: ["#17100d", "#17100d"],
    },
    numbers: { r: 18, rs: 12 },
    styles: text("Playfair Display", "Work Sans", 600, -0.6),
    colour: "dark-vivid", type: "serif", bold: 3, products: ["media","travel","food","services"],
    notes: "Dark in both modes: deep brown surfaces, copper accent, grain on large areas (texture=\"grain 8%\"), photos with a dark overlay (fills=\"#120d0b 40%\"), serif display titles, thin dividers, gold-ish hairlines.",
  },
  {
    name: "swiss",
    fits: "productivity, news, transport, B2B, documents",
    fonts: { display: "Inter", body: "Inter" },
    tokens: {
      bg: ["#ffffff", "#0e0e0e"], surface: ["#f5f5f5", "#181818"], sunk: ["#ebebeb", "#222222"], ink: ["#0e0e0e", "#f5f5f5"], muted: ["#5c5c5c", "#a6a6a6"], line: ["#e0e0e0", "#2a2a2a"],
      accent: ["#e2231a", "#ff4b40"], onAccent: ["#ffffff", "#0e0e0e"], accent2: ["#0e0e0e", "#f5f5f5"], onAccent2: ["#ffffff", "#0e0e0e"],
    },
    numbers: { r: 10, rs: 6 },
    styles: text("Inter", "Inter", 700, -1),
    colour: "neutral-accent", type: "grotesk", bold: 2, products: ["productivity","dashboard","services"],
    notes: "Strict column grid (layoutGrid=\"columns 4 12 20\"), flush-left text, big numerals, one red accent used sparingly, hairline dividers instead of cards, no shadows, no gradients.",
  },
  {
    name: "dark-lime",
    fits: "banking, SaaS, trackers that want to feel fast and confident",
    fonts: { display: "Manrope", body: "Manrope" },
    tokens: {
      bg: ["#0a120e", "#060b08"], surface: ["#121d17", "#0c1410"], sunk: ["#070d0a", "#040705"], ink: ["#eef5ee", "#eef5ee"], muted: ["#9fb0a4", "#93a498"], line: ["#24332b", "#1a2620"],
      accent: ["#c8f560", "#c8f560"], onAccent: ["#0a120e", "#0a120e"], accent2: ["#2f8f63", "#2f8f63"], onAccent2: ["#f2fbf5", "#f2fbf5"],
    },
    numbers: { r: 20, rs: 12 },
    styles: text("Manrope", "Manrope", 800, -1.4, 44),
    colour: "dark-vivid", type: "grotesk", bold: 4, products: ["finance", "dashboard", "productivity"],
    notes: "The whole screen is black-green ($bg), never a white page. Lime only on the main action and the one number that matters. Statistics set huge (96-160 on web, 56-72 on a phone) straight on the ground, no card. A picture or object that leaves its frame (absolute, past the card's edge). Hairlines in $line instead of boxes.",
  },
  {
    name: "maroon-glow",
    fits: "project tools, creative dashboards, music, anything that should feel warm and alive",
    fonts: { display: "Outfit", body: "Outfit" },
    tokens: {
      bg: ["#571321", "#330a13"], surface: ["#75222f", "#4a121d"], sunk: ["#430e19", "#26070e"], ink: ["#fff1e6", "#fff1e6"], muted: ["#ecc3b2", "#dcae9c"], line: ["#8f3a3f", "#62222b"],
      accent: ["#ff9a4d", "#ff9a4d"], onAccent: ["#2a0a0e", "#2a0a0e"], accent2: ["#ffd27a", "#ffd27a"], onAccent2: ["#2a0a0e", "#2a0a0e"],
    },
    numbers: { r: 26, rs: 16 },
    styles: text("Outfit", "Outfit", 600, -0.8, 44),
    colour: "full-colour", type: "rounded", bold: 5, products: ["dashboard", "productivity", "media"],
    notes: "The screen itself is a gradient from maroon to burnt orange (gradient=\"linear 150 #571321 #b8451f\" on the screen), no white anywhere. Cards are glass over it (glass=\"14\", fills=\"#ffffff 10%\"). Chart bars glow in $accent and $accent2. Round, generous shapes.",
  },
  {
    name: "olive-product",
    fits: "food and drink, beauty, one product that is the hero",
    fonts: { display: "Fraunces", body: "Work Sans" },
    tokens: {
      bg: ["#4a5724", "#2b3314"], surface: ["#59672e", "#37411b"], sunk: ["#3d481d", "#21280f"], ink: ["#f8f3de", "#f8f3de"], muted: ["#dcdcb2", "#cbcb9f"], line: ["#6f7d40", "#4a5628"],
      accent: ["#f4c551", "#f4c551"], onAccent: ["#2b3010", "#2b3010"], accent2: ["#f8f3de", "#f8f3de"], onAccent2: ["#3a4319", "#3a4319"],
    },
    numbers: { r: 28, rs: 16 },
    styles: text("Fraunces", "Work Sans", 600, -1, 48),
    colour: "full-colour", type: "serif", bold: 5, products: ["food", "shopping", "health"],
    notes: "Olive fills the screen. The product stands in the centre, large, and the serif headline runs behind or across it (absolute, overlapping). Small tiles (flavours, features) sit round it at different tilts (rotation=\"-6\", \"4\", \"9\"). One yellow action.",
  },
  {
    name: "mono-block",
    fits: "studios, agencies, services, portfolios",
    fonts: { display: "DM Sans", body: "DM Sans" },
    tokens: {
      bg: ["#ffffff", "#0a0a0a"], surface: ["#f2f2f2", "#161616"], sunk: ["#e8e8e8", "#202020"], ink: ["#0a0a0a", "#fafafa"], muted: ["#585858", "#a8a8a8"], line: ["#0a0a0a", "#fafafa"],
      accent: ["#ff5a1f", "#ff6a33"], onAccent: ["#0a0a0a", "#0a0a0a"], accent2: ["#0a0a0a", "#fafafa"], onAccent2: ["#ffffff", "#0a0a0a"],
    },
    numbers: { r: 0, rs: 0 },
    styles: text("DM Sans", "DM Sans", 700, -2.4, 56),
    colour: "mono-block", type: "grotesk", bold: 4, products: ["services", "productivity", "media", "other"],
    notes: "Black and white only, plus ONE block of orange: a single large rectangle (a third of the first viewport, or a full-height column) that carries the key message or the action. The headline is very large and tight (120-200 on web), flush left. No radius, no shadows, no second colour, photos in black and white (adjust=\"saturation -100\").",
  },
  {
    name: "pop-duo",
    fits: "fashion, youth shops, events, campaigns",
    fonts: { display: "Poppins", body: "Poppins" },
    tokens: {
      bg: ["#f6f1e6", "#141414"], surface: ["#ffffff", "#1f1f1f"], sunk: ["#ebe4d4", "#292929"], ink: ["#121212", "#f6f1e6"], muted: ["#55524b", "#b3aea2"], line: ["#121212", "#f6f1e6"],
      accent: ["#ffd400", "#ffd400"], onAccent: ["#121212", "#121212"], accent2: ["#1f47ff", "#5c7bff"], onAccent2: ["#ffffff", "#0a0a14"],
    },
    numbers: { r: 14, rs: 8 },
    styles: text("Poppins", "Poppins", 700, -1.6, 52),
    colour: "duo", type: "grotesk", bold: 4, products: ["shopping", "social", "education", "media"],
    notes: "Yellow and blue as big flat shapes (a circle, a slanted bar, a half-round) behind and between things, both about equally present. The headline is italic, stacked in two or three short lines, overlapping a cut-out picture. The layout leans to one side on purpose: nothing centred, pieces at different heights.",
  },
  {
    name: "ops-mono",
    fits: "monitoring, servers, logs, developer tools",
    fonts: { display: "JetBrains Mono", body: "DM Sans" },
    tokens: {
      bg: ["#0a0d0f", "#050708"], surface: ["#11171b", "#0b0f12"], sunk: ["#060809", "#020303"], ink: ["#dbe4e8", "#dbe4e8"], muted: ["#8b9aa3", "#7f8e97"], line: ["#1e282e", "#161e23"],
      accent: ["#ffb020", "#ffb020"], onAccent: ["#140d00", "#140d00"], accent2: ["#35d07f", "#35d07f"], onAccent2: ["#03140b", "#03140b"],
    },
    numbers: { r: 4, rs: 2 },
    styles: text("JetBrains Mono", "DM Sans", 700, -0.5, 40),
    colour: "dark-vivid", type: "mono", bold: 4, products: ["dashboard", "productivity"],
    notes: "A control room: near-black ground, numbers and labels in mono, uppercase labels with letter spacing 1. Status by colour AND word (amber = attention, green = fine). Dense: many small cells in a strict grid divided by 1px $line, no rounded cards, no shadows. One reading set very large.",
  },
  {
    name: "poster",
    fits: "food stalls, events, launches, sport, sales",
    fonts: { display: "Bebas Neue", body: "Work Sans" },
    tokens: {
      bg: ["#b82a0e", "#7a1c09"], surface: ["#c5371a", "#8c2610"], sunk: ["#9f230a", "#621506"], ink: ["#fff4e2", "#fff4e2"], muted: ["#ffe3d4", "#f3cdb9"], line: ["#e8674a", "#a83a22"],
      accent: ["#fff4e2", "#fff4e2"], onAccent: ["#8f1f08", "#8f1f08"], accent2: ["#1a1206", "#1a1206"], onAccent2: ["#fff4e2", "#fff4e2"],
    },
    numbers: { r: 8, rs: 4 },
    styles: text("Bebas Neue", "Work Sans", 400, 0.5, 64),
    colour: "full-colour", type: "condensed", bold: 5, products: ["food", "media", "social", "shopping"],
    notes: "A printed poster: vermilion edge to edge, condensed capitals as the picture itself (200-320 on web, 96-140 on a phone, lineHeight 0.9), words cropped by the screen's edge. Cream for type and the action, black for one stamp or badge (rotation=\"-8\"). Grain on the ground (texture=\"grain 8%\"). Body text small and plain so the capitals do the shouting.",
  },
  {
    name: "ink-serif",
    fits: "investing, travel, hotels, law, anything that should feel established",
    fonts: { display: "Cormorant Garamond", body: "Manrope" },
    tokens: {
      bg: ["#0d1626", "#070c15"], surface: ["#16233a", "#0e1726"], sunk: ["#09101c", "#04070d"], ink: ["#f3ead8", "#f3ead8"], muted: ["#aab5c6", "#9ba6b8"], line: ["#26364f", "#1a2638"],
      accent: ["#e0b05a", "#e0b05a"], onAccent: ["#0d1626", "#0d1626"], accent2: ["#8fc0e0", "#8fc0e0"], onAccent2: ["#0d1626", "#0d1626"],
    },
    numbers: { r: 6, rs: 4 },
    styles: text("Cormorant Garamond", "Manrope", 600, -0.8, 52),
    colour: "dark-vivid", type: "serif", bold: 4, products: ["finance", "travel", "services"],
    notes: "One photograph fills the first viewport (src=\"photo:…\" full-bleed, fills=\"#0d1626 45%\" over it) with the serif headline set on it. The key number stands very large on the ground with no card round it. Gold only for hairlines and the main action. Wide letter-spaced small capitals for labels.",
  },
  {
    // The owner's palette (2026-12-08): deep indigo and stone grey, vermilion as the one pop colour.
    name: "indigo-vermilion",
    fits: "hardware, tools, tech launches, studios, modern product pages",
    fonts: { display: "Archivo", body: "Inter" },
    tokens: {
      bg: ["#e9e5e0", "#14123a"], surface: ["#f4f1ed", "#1f1c55"], sunk: ["#dcd7d0", "#2a2768"], ink: ["#14123a", "#e9e5e0"], muted: ["#57534e", "#a8a29e"], line: ["#cfc9c2", "#2e2a78"],
      accent: ["#e34234", "#e34234"], onAccent: ["#ffffff", "#ffffff"], accent2: ["#14123a", "#e9e5e0"], onAccent2: ["#e9e5e0", "#14123a"],
    },
    numbers: { r: 24, rs: 16 },
    styles: text("Archivo", "Inter", 800, -2, 72),
    colour: "duo", type: "grotesk", bold: 4, products: ["productivity", "shopping", "media", "services"],
    notes: "Full-bleed deep indigo sections ($accent2 as the ground, $onAccent2 text, texture=\"grain 8%\") alternate with the stone ground. Vermilion only for the one main action, a full stop after the headline and a small eyebrow label. Stone grey for secondary text. Headlines huge and tight (display 120+ on the web) over regular body text. One sculptural object per section: a 3D object, exploded parts, a dot sphere, a dithered shape. Pill buttons.",
  },
];

export const direction = (name: string) => DIRECTIONS.find((d) => d.name === name.trim().toLowerCase());

/** For the agent: the list, or one in full. */
export function directionsText(name?: string): string {
  if (!name) return `Style directions (kanvas_gaya with arah for one in full; apply with {"op":"tokens","direction":"<name>"}). A concept card (kanvas_gaya with desain and konsep) picks one for you, apart from this workspace's last designs:\n${DIRECTIONS.map((d) => `- ${d.name}: ${d.colour}, ${d.type}, boldness ${d.bold}/5; ${d.fonts.display} + ${d.fonts.body}; ${d.fits}`).join("\n")}\nApplied as one value per colour (the first): no dark mode unless the owner asks for one. Directions with a dark ground (dark-vivid) are for when the owner asks for a dark look. When the owner names a look (Swiss, bento grid, glassmorphism, wabi sabi…), kanvas_gaya with gaya says which direction it starts from and what makes it that look.`;
  const d = direction(name);
  if (!d) throw new Error(`no direction "${name}": ${DIRECTIONS.map((x) => x.name).join(", ")}`);
  const tokens = Object.entries(d.tokens).map(([k, [l, dk]]) => `$${k} ${l} / ${dk}`).join(", ");
  return `# ${d.name}\nFits: ${d.fits}\nColour strategy: ${d.colour}; type: ${d.type}; boldness ${d.bold}/5\nFonts: ${d.fonts.display} (display), ${d.fonts.body} (body)\nTokens (own look / deeper): ${tokens}\nNumbers: ${Object.entries(d.numbers).map(([k, v]) => `$${k} ${v}`).join(", ")}\nText styles: ${Object.keys(d.styles).join(", ")} (style="display")\nDetail: ${d.notes}`;
}
