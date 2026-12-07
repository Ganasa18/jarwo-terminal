// Several ways to lay out one kind of screen (docs/buddy/ANALISA-VARIASI-DESAIN.md §5C).
// A pattern (domains/design/agent/patterns.ts) says what the screen must do: its main action, what is seen
// first, its states. An archetype says how it is composed. One skeleton per kind made every
// dashboard "side nav, four numbers, chart, table"; a concept card picks one of these instead.
// The pattern's usability rules hold in every archetype.

export interface Archetype {
  name: string;
  label: string;
  /** 1 the usual layout … 5 a composition that surprises. */
  bold: number;
  /** The signature element it carries by its nature (domains/design/agent/concepts.ts SIGNATURE), when it has one. */
  signature?: string;
  notes: string[];
  /** Structure only, to fill. */
  skeleton: string;
}

export const ARCHETYPES: Record<string, Archetype[]> = {
  dashboard: [
    {
      name: "sidebar-kpi", label: "side nav + a row of key numbers", bold: 1,
      notes: ["Key numbers in a row at the top, the most important first and biggest.", "Then one chart, then a table of the latest; filters by the title."],
      skeleton: `<Row w="1440" h="1024"><!-- side nav --><Col pad="40" gap="24"><!-- title + filters --><Row gap="16"><!-- key numbers --></Row><!-- chart --><!-- table --></Col></Row>`,
    },
    {
      name: "hero-metric-bento", label: "top nav + one giant metric + a bento of unequal tiles", bold: 4, signature: "giant-number",
      notes: ["No side nav: a slim bar across the top.", "ONE metric set very large (120-200) straight on the ground with its trend beside it; it is the page's headline.", "Below it a bento: tiles of different sizes (one wide, one tall, small ones), each a different kind of content (chart, list, map, status), never four equal cards in a row."],
      skeleton: `<Col w="1440" pad="0 56 56 56" gap="40"><!-- top bar: logo, sections, time range, account --><Row gap="40" align="end"><!-- the one metric, 120-200 --><!-- its trend line and two side numbers --></Row><Grid cols="4" gap="16"><!-- wide tile (2 cols): main chart --><!-- tall tile: latest events --><!-- small tiles --></Grid></Col>`,
    },
    {
      name: "status-wall", label: "a wall of status cells (operations)", bold: 4,
      notes: ["The whole screen is the status: a dense grid of cells, one per server, service or queue, each a name, a state word and one reading.", "A cell that needs attention is bigger or filled; healthy ones stay quiet.", "A thin strip on top: overall health in a few words and numbers. No sidebar, no table; details on the right only for what is selected."],
      skeleton: `<Col w="1440" h="1024" gap="0"><!-- strip: overall state, counts by state, clock --><Row gap="0"><Grid cols="6" gap="1"><!-- status cells: name, state word, one reading; failing ones span 2 --></Grid><Col w="360" pad="24" gap="16"><!-- the selected cell: sparkline, last events --></Col></Row></Col>`,
    },
    {
      name: "map-centre", label: "a map or topology in the centre + floating panels", bold: 4,
      notes: ["The picture of the system fills the screen: a map, a network of nodes and links, a floor plan.", "Panels float over it at the edges (glass or $surface): key numbers top left, the selected node right, a legend bottom.", "State shows on the picture itself (a node's colour and a word), not only in the panels."],
      skeleton: `<Frame w="1440" h="1024"><!-- the topology: nodes (Ellipse + label) and links (Line), filling the frame --><Col absolute="true" x="32" y="32" w="320" gap="12"><!-- title + key numbers --></Col><Col absolute="true" x="1088" y="32" w="320" gap="12"><!-- the selected node --></Col><Row absolute="true" x="32" y="952" gap="16"><!-- legend: colour + word --></Row></Frame>`,
    },
    {
      name: "timeline-spine", label: "a timeline of events as the spine", bold: 3,
      notes: ["Time runs down (or across) the middle of the page: what happened, newest first, each event a time, a word for its kind and one line.", "Key numbers are a narrow column beside the spine, not a row above it.", "The chart is the timeline's own density (events per hour) drawn along it."],
      skeleton: `<Row w="1440" pad="48 56" gap="56"><Col w="280" gap="32"><!-- title, time range --><!-- key numbers stacked, the first biggest --></Col><Col gap="0"><!-- the spine: a vertical Line with events hanging off it: time, kind, one line; incidents wider --></Col><Col w="320" gap="16"><!-- the selected event --></Col></Row>`,
    },
  ],
  landing: [
    {
      name: "split-hero", label: "hero split in two: words left, picture right", bold: 1,
      notes: ["Headline, one line under it and the main action on one side, the picture on the other.", "Proof right after the promise; prices before the last call to action."],
      skeleton: `<Col w="1440"><!-- nav --><Row pad="80 96" gap="64"><!-- headline, sub, primary action --><!-- picture --></Row><!-- proof --><!-- features --><!-- pricing --><!-- final call --><!-- footer --></Col>`,
    },
    {
      name: "photo-full", label: "one photograph fills the first viewport, the headline on it", bold: 4, signature: "full-photo",
      notes: ["The picture is the hero: edge to edge, 800-900 tall, a dark or coloured wash over it so the words read.", "Headline and action sit on the picture, on the side the subject looks or moves towards; the nav floats over it.", "The next section rises over the photo's bottom edge (negative gap) instead of starting on a new white band."],
      skeleton: `<Col w="1440" gap="0"><Frame w="1440" h="880"><Image w="1440" h="880" src="photo:…"/><!-- wash: Rect fills="$bg 45%" --><Row absolute="true" x="64" y="32" w="1312"><!-- nav --></Row><Col absolute="true" x="96" y="420" w="720" gap="24"><!-- headline 96+, sub, primary action --></Col></Frame><!-- proof strip rising over the photo --><!-- what you get --><!-- final call --><!-- footer --></Col>`,
    },
    {
      name: "giant-type", label: "type as the picture: no image in the hero", bold: 5, signature: "type-as-image",
      notes: ["The headline is the image: 160-320 tall, two or three short lines, tight leading, running to (or past) the screen's edges.", "The sub line and the action are small beside it; the contrast in size is the design.", "Pictures come later and small, or not at all; sections are divided by lines and space, not cards."],
      skeleton: `<Col w="1440" gap="0"><Row pad="32 56"><!-- nav --></Row><Col pad="40 56 72 56" gap="32"><!-- headline 160-320, lineHeight 0.9, 2-3 lines --><Row gap="48" justify="space-between" align="end"><!-- sub line, max 420 wide --><!-- primary action --></Row></Col><!-- proof: big numerals in a row divided by lines --><!-- features as a numbered list --><!-- final call: the headline's last word again, huge --><!-- footer --></Col>`,
    },
    {
      name: "product-centre", label: "the product in the centre, pieces orbiting it", bold: 5, signature: "product-centre",
      notes: ["The product (a photo or object) stands large in the middle of the first viewport.", "The headline runs behind or across it; small tiles (flavours, features, prices) sit round it at different tilts and heights.", "The ground is one full colour, not white; the action sits under the product."],
      skeleton: `<Col w="1440" gap="0"><Frame w="1440" h="900" fill="$bg"><!-- headline behind the product: Text 200+, centred, absolute --><Image absolute="true" x="470" y="140" w="500" h="620" src="object:…"/><!-- 4-6 tiles round it: absolute, rotation -8..9, different sizes --><Row absolute="true" x="0" y="24" w="1440" pad="0 56"><!-- nav --></Row><!-- primary action under the product --></Frame><!-- proof --><!-- range / flavours --><!-- final call --><!-- footer --></Col>`,
    },
    {
      name: "bento", label: "a bento of unequal tiles instead of stacked sections", bold: 3,
      notes: ["The first viewport is a grid of tiles of different sizes: one holds the headline and action, one a picture, others a number, a quote, a feature.", "Each tile is a different kind of thing and may have its own ground colour.", "The page stays short: what other landings stack as sections lives in the tiles."],
      skeleton: `<Col w="1440" pad="24 40 56 40" gap="16"><!-- nav --><Grid cols="4" gap="16"><!-- tile 2x2: headline + sub + primary action --><!-- tile 1x2: picture --><!-- tile: one big number (proof) --><!-- tile 2x1: a quote --><!-- tile: a feature with an object --></Grid><!-- pricing --><!-- footer --></Col>`,
    },
    {
      name: "colour-block", label: "black and white with one block of colour", bold: 4, signature: "colour-block",
      notes: ["Everything is ink on paper except ONE large block of the accent: a full-height column or a third of the first viewport.", "The block carries the one message or the action; nothing else on the page uses that colour.", "Very large, tight headline flush left; photos in black and white."],
      skeleton: `<Col w="1440" gap="0"><Row h="900" gap="0"><Col pad="48 56" gap="40" justify="space-between"><!-- nav --><!-- headline 140-200, flush left --><!-- sub line + text links --></Col><Col w="480" h="900" fill="$accent" pad="48" justify="end" gap="16"><!-- the one message and the primary action, in $onAccent --></Col></Row><!-- work / services as a list with lines --><!-- proof --><!-- final call --><!-- footer --></Col>`,
    },
  ],
  home: [
    {
      name: "stacked-cards", label: "greeting, then cards stacked down the screen", bold: 1,
      notes: ["One clear action or search near the top; the rest are shortcuts.", "Bottom tab bar, 3-5 items, the current one marked."],
      skeleton: `<Col w="390" h="844" pad="0 20 24 20" gap="24"><StatusBar/><Col gap="4"><Text>greeting</Text><Text size="28" weight="700">what this space is</Text></Col><!-- the one thing to do now --><!-- shortcuts --><!-- recent --></Col>`,
    },
    {
      name: "hero-sheet", label: "one number or picture fills the top, a sheet rises over it", bold: 4,
      notes: ["The top half is one thing on a full ground of colour or a photo: the key number very large (56-88), or the picture.", "A sheet with rounded top corners rises over it (negative gap) holding the action and the list.", "No cards on the ground above the sheet: the number stands free."],
      skeleton: `<Col w="390" h="844" gap="-32" fill="$bg"><Col h="400" pad="0 24 56 24" gap="12"><StatusBar/><!-- small label --><!-- the one number, 56-88, or a full-bleed photo --><!-- one line under it --></Col><Col pad="28 20 24 20" gap="20" fill="$surface" radius="32 32 0 0"><!-- the primary action --><!-- shortcuts --><!-- recent --></Col></Col>`,
    },
    {
      name: "uneven-grid", label: "an uneven grid: tiles of different sizes", bold: 3,
      notes: ["Two columns whose tiles do not line up: a tall one beside two short ones, a wide one across.", "Each tile is one thing (a number, a picture, an action) and may have its own ground colour.", "The most important tile is the biggest and highest."],
      skeleton: `<Col w="390" h="844" pad="0 16 24 16" gap="16"><StatusBar/><!-- title row --><Row gap="12"><Col gap="12"><!-- tall tile: the main thing + its action --><!-- short tile --></Col><Col gap="12"><!-- short tile --><!-- tall tile: a picture --></Col></Row><!-- wide tile across --></Col>`,
    },
    {
      name: "story-full", label: "full-screen panels, one idea each", bold: 5, signature: "full-photo",
      notes: ["The first screenful is ONE thing edge to edge: a photo or a colour with a short headline (40-56) and the action at the thumb.", "What follows are further full-width panels, each a different ground, not a list of cards.", "Navigation is light: a floating pill, not a heavy bar."],
      skeleton: `<Col w="390" gap="0"><Frame w="390" h="844"><Image w="390" h="844" src="photo:…"/><!-- wash --><StatusBar/><Col absolute="true" x="24" y="520" w="342" gap="16"><!-- headline 40-56 --><!-- one line --><!-- primary action, full width --></Col></Frame><!-- panel 2: a full colour ground, one number --><!-- panel 3: a horizontal row of pictures --></Col>`,
    },
  ],
};

export const archetype = (kind: string, name: string | undefined) => ARCHETYPES[kind]?.find((a) => a.name === String(name ?? "").trim().toLowerCase());

export const ARCHETYPE_NAMES = Object.values(ARCHETYPES).flat().map((a) => a.name);

/** One archetype in full, or the list for a kind. */
export function archetypeText(kind: string, name?: string): string {
  const list = ARCHETYPES[kind] ?? [];
  const a = archetype(kind, name);
  if (a) return [`Layout "${a.name}": ${a.label}.`, ...a.notes.map((n) => `- ${n}`), `Skeleton:\n${a.skeleton}`].join("\n");
  return list.length ? `Layouts for ${kind} (kanvas_gaya with pola and arketipe for one): ${list.map((x) => `${x.name} (${x.label})`).join("; ")}.` : "";
}
