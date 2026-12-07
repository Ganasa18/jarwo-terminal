// What an agent writes and reads instead of JSON: short markup, so a screen
// takes few tokens and components are simply tags.
//   <Col name="Beranda" gap="12" pad="16" fill="$surface">
//     <Text size="20" weight="700">Pesanan</Text>
//     <KartuPesanan judul="Sepatu lari" status="Dikirim" Tag.fill="$warn"/>
//   </Col>
// Row / Col / Grid are frames with auto layout; w / h take a number, "fill" or "hug";
// <Span> inside <Text> styles part of it; a number may be a variable ("$jarak");
// a tag naming a component places an instance: its other attributes are the
// component's properties, "Layer.prop" changes one of its layers. Anything not
// understood is an error naming what is, so the agent can correct itself.
//
//   tags.ts       markup → tag tree
//   attrs.ts      attributes → layer properties
//   nodes.ts      tags → layers
//   serialize.ts  layers → markup

export { parseTags } from "./tags";
export { setAttr } from "./attrs";
export { applyInstanceAttrs, parseMarkup } from "./nodes";
export { takeMotion, toMarkup } from "./serialize";
