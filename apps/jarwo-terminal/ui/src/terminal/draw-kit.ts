// Built-in tags that an agent would otherwise draw by hand, and get uneven:
// <Icon name="bell"/> (Lucide paths, draw-icons.ts), <StatusBar/>, <HomeIndicator/>,
// and <Chart type="donut|ring|bar|line|area|spark|progress" data="…"/>. Each becomes
// ordinary markup (a Vector, a Row, a Frame of layers), so what it draws can
// still be edited by hand. A component of the same name wins over these.
import { ICON_PATHS } from "./draw-icons";
import { UX_KIT } from "./draw-kit-ux";

const PASS = ["name", "x", "y", "absolute", "opacity", "hidden", "rotation", "w", "h", "motion", "delay", "plays", "start", "animate", "hover", "press", "link", "transition", "role"];
const DEFAULT_COLOURS = ["#f2a541", "#7c6cf2", "#2fa36b", "#ef6f6c", "#4f7cff", "#c45bd6", "#14b8a6", "#eab308"];
export const KIT_TAGS = ["icon", "statusbar", "homeindicator", "chart", "categorytile", "dots", ...Object.keys(UX_KIT)];
/** Soft tints for category tiles, one after another when none is given. */
const TILE_TINTS = ["#fde7d6", "#fdf0cf", "#fbe1e4", "#dcecf5", "#e3f1dc", "#ece4fb"];

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const r2 = (v: number) => Math.round(v * 100) / 100;

function pass(attrs: Record<string, string>, skip: string[] = []): string {
  return PASS.filter((k) => attrs[k] !== undefined && !skip.includes(k)).map((k) => ` ${k}="${esc(attrs[k])}"`).join("");
}

const list = (v: string | undefined) => (v ?? "").split(/[\s,]+/).filter(Boolean);
const numbers = (v: string | undefined, what: string) =>
  list(v).map((x) => {
    const n = Number(x);
    if (!Number.isFinite(n)) throw new Error(`${what}: "${x}" is not a number`);
    return n;
  });

/** Icon names close to a wrong one, for the error. */
function near(name: string): string[] {
  const all = Object.keys(ICON_PATHS);
  const parts = name.toLowerCase().split(/[-_\s]+/);
  return all.filter((k) => parts.some((p) => p.length > 2 && k.includes(p))).slice(0, 10);
}

export function iconPath(name: string): string | undefined {
  return ICON_PATHS[name.toLowerCase()];
}

function icon(a: Record<string, string>): string {
  const name = (a.name ?? "").toLowerCase();
  const path = ICON_PATHS[name];
  if (!path) {
    const like = near(name);
    throw new Error(`<Icon name="${a.name ?? ""}">: no such icon (Lucide names)${like.length ? `; close: ${like.join(", ")}` : "; e.g. bell, house, search, heart, user, settings, chevron-right, arrow-up-right, credit-card, calendar"}`);
  }
  const size = Number(a.size ?? 24);
  const stroke = a.strokeW ?? String(r2(Math.max(1.25, Math.min(2.25, size / 12))));
  return `<Vector${pass({ ...a, name: a.label ?? `Icon ${name}` }, ["w", "h"])} w="${size}" h="${size}" viewBox="24 24" path="${path}" stroke="${esc(a.color ?? "#111111")}" strokeW="${stroke}"/>`;
}

function statusBar(a: Record<string, string>): string {
  const c = esc(a.color ?? "#111111");
  const w = Number(a.w ?? 390);
  return `<Row name="${esc(a.name ?? "StatusBar")}"${a.x ? ` x="${a.x}"` : ""}${a.y ? ` y="${a.y}"` : ""}${a.absolute ? ` absolute="${a.absolute}"` : ""} w="${w}" h="52" pad="16 24 0 32" justify="space-between">`
    + `<Text name="Time" size="15" weight="600" color="${c}">${esc(a.time ?? "9:41")}</Text>`
    + `<Row name="Status icons" gap="6" align="center">`
    + `<Vector name="Signal" w="18" h="12" viewBox="18 12" path="M0 9h3v3H0z M5 6h3v6H5z M10 3h3v9h-3z M15 0h3v12h-3z" fill="${c}"/>`
    + `<Vector name="Wifi" w="16" h="12" viewBox="16 12" path="M1 4.5a10 10 0 0 1 14 0 M3.8 7.4a6 6 0 0 1 8.4 0 M6.6 10.2a2 2 0 0 1 2.8 0" stroke="${c}" strokeW="1.6"/>`
    + `<Row name="Battery" w="26" h="13" pad="2" radius="4" stroke="${c}" strokeW="1"><Rect name="Level" w="fill" h="fill" radius="2" fill="${c}"/></Row>`
    + `</Row></Row>`;
}

function homeIndicator(a: Record<string, string>): string {
  const w = Number(a.screenW ?? 390);
  return `<Rect name="${esc(a.name ?? "Home indicator")}" x="${a.x ?? (w - 134) / 2}" y="${a.y ?? 830}"${a.absolute ? ` absolute="${a.absolute}"` : ""} w="134" h="5" radius="3" fill="${esc(a.color ?? "#111111")}"/>`;
}

/** A point on a circle, clockwise from the top. */
const at = (c: number, r: number, deg: number) => [r2(c + r * Math.sin((deg * Math.PI) / 180)), r2(c - r * Math.cos((deg * Math.PI) / 180))];

function arc(c: number, r: number, from: number, to: number): string {
  if (to - from >= 359.9) {
    const [x0, y0] = at(c, r, 0);
    const [x1, y1] = at(c, r, 180);
    return `M${x0} ${y0} A${r} ${r} 0 1 1 ${x1} ${y1} A${r} ${r} 0 1 1 ${x0} ${y0}`;
  }
  const [x0, y0] = at(c, r, from);
  const [x1, y1] = at(c, r, to);
  return `M${x0} ${y0} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

/** A smooth line through points (Catmull-Rom as cubic curves). */
function smooth(points: [number, number][]): string {
  if (points.length < 2) return "";
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1 = [r2(p1[0] + (p2[0] - p0[0]) / 6), r2(p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [r2(p2[0] - (p3[0] - p1[0]) / 6), r2(p2[1] - (p3[1] - p1[1]) / 6)];
    d += ` C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${p2[0]} ${p2[1]}`;
  }
  return d;
}

function centre(a: Record<string, string>, size: number): string {
  if (!a.value && !a.label) return "";
  const c = esc(a.textColor ?? "#111111");
  return `<Col name="Centre" x="0" y="0" w="${size}" h="${size}" align="center" justify="center" gap="2">`
    + (a.label ? `<Text name="Label" size="12" weight="600" color="${esc(a.labelColor ?? "#6b7280")}">${esc(a.label)}</Text>` : "")
    + (a.value ? `<Text name="Value" size="${Math.round(size / 7)}" weight="800" color="${c}" textAlign="center">${esc(a.value)}</Text>` : "")
    + `</Col>`;
}

function chart(a: Record<string, string>): string {
  const type = (a.type ?? "").toLowerCase();
  const colours = list(a.colors ?? a.colours ?? a.color);
  const colourAt = (i: number) => colours[i % (colours.length || 1)] ?? DEFAULT_COLOURS[i % DEFAULT_COLOURS.length];
  const name = esc(a.name ?? `Chart ${type}`);
  const place = `${a.x ? ` x="${a.x}"` : ""}${a.y ? ` y="${a.y}"` : ""}${a.absolute ? ` absolute="${a.absolute}"` : ""}`;
  if (type === "donut" || type === "ring") {
    const size = Number(a.size ?? a.w ?? 160);
    const t = Number(a.thickness ?? Math.round(size / 9));
    const c = size / 2;
    const r = c - t / 2;
    let parts = "";
    if (type === "ring") {
      const value = Math.max(0, Math.min(100, Number(a.data ?? a.percent ?? 0)));
      parts += `<Vector name="Track" x="0" y="0" w="${size}" h="${size}" viewBox="${size} ${size}" path="${arc(c, r, 0, 360)}" stroke="${esc(a.track ?? "#00000014")}" strokeW="${t}"/>`;
      if (value > 0) parts += `<Vector name="Value" x="0" y="0" w="${size}" h="${size}" viewBox="${size} ${size}" path="${arc(c, r, 0, (value / 100) * 360)}" stroke="${esc(colourAt(0))}" strokeW="${t}"/>`;
    } else {
      const data = numbers(a.data, "data");
      if (!data.length) throw new Error('<Chart type="donut">: data="38 24 21 17" needs numbers');
      const total = data.reduce((s, v) => s + v, 0) || 1;
      // Round ends need room: the gap grows with the thickness.
      const gap = data.length > 1 ? Math.max(Number(a.gap ?? 2), ((t / r) * 180) / Math.PI + 2) : 0;
      let from = 0;
      data.forEach((v, i) => {
        const sweep = (v / total) * 360;
        if (sweep - gap > 0.5) parts += `<Vector name="Part ${i + 1}" x="0" y="0" w="${size}" h="${size}" viewBox="${size} ${size}" path="${arc(c, r, from + gap / 2, from + sweep - gap / 2)}" stroke="${esc(colourAt(i))}" strokeW="${t}"/>`;
        from += sweep;
      });
    }
    return `<Frame name="${name}"${place} w="${size}" h="${size}">${parts}${centre(a, size)}</Frame>`;
  }
  if (type === "bar") {
    const data = numbers(a.data, "data");
    if (!data.length) throw new Error('<Chart type="bar">: data="4 7 3 9" needs numbers');
    const labels = list(a.labels);
    const h = Number(a.h ?? 140);
    const max = Math.max(...data, 1);
    const hi = a.highlight !== undefined ? Number(a.highlight) : -1;
    // A label is 12px text (about 16 high) and the 8 between.
    const room = labels.length ? h - 26 : h;
    const bars = data.map((v, i) => {
      const colour = hi >= 0 ? (i === hi ? colourAt(0) : esc(a.muted ?? "#00000014")) : colourAt(colours.length > 1 ? i : 0);
      return `<Col name="Bar ${i + 1}" w="fill" h="hug" gap="8" align="center"><Rect name="Value" w="fill" h="${Math.max(2, Math.round((room * v) / max))}" radius="${a.radius ?? 6}" fill="${esc(colour)}"/>`
        + (labels[i] !== undefined ? `<Text name="Label" size="12" weight="600" color="${esc(i === hi ? a.textColor ?? "#111111" : a.labelColor ?? "#6b7280")}">${esc(labels[i])}</Text>` : "")
        + `</Col>`;
    });
    return `<Row name="${name}"${place} w="${a.w ?? "fill"}" h="${h}" gap="${a.gap ?? 8}" align="end">${bars.join("")}</Row>`;
  }
  if (type === "line" || type === "area" || type === "spark") {
    const data = numbers(a.data, "data");
    if (data.length < 2) throw new Error(`<Chart type="${type}">: data needs two numbers or more`);
    // w="fill": drawn at 300 wide and stretched by the layout (the vectors scale to their box).
    const stretch = a.w !== undefined && !Number.isFinite(Number(a.w));
    const w = stretch ? 300 : Number(a.w ?? (type === "spark" ? 80 : 300));
    const h = Number(a.h ?? (type === "spark" ? 28 : 120));
    const pad = Number(a.strokeW ?? 2.5) + 2;
    const min = Math.min(...data);
    const span = Math.max(...data) - min || 1;
    // Room at the sides for a dot on the first or last point.
    const side = a.dot !== undefined ? 7 : 0;
    const pts = data.map((v, i): [number, number] => [r2(side + (i * (w - side * 2)) / (data.length - 1)), r2(Math.max(pad, side) + (1 - (v - min) / span) * (h - Math.max(pad, side) * 2))]);
    const line = smooth(pts);
    const colour = esc(colourAt(0));
    let parts = "";
    if (type === "area") {
      // A hex colour gets its alpha; a token is drawn see-through instead.
      const hex = /^#[0-9a-f]{6}$/i.test(colourAt(0));
      const fill = a.area ?? (hex ? `${colourAt(0)}2e` : colourAt(0));
      const [first, last] = [pts[0][0], pts[pts.length - 1][0]];
      parts += `<Vector name="Area" x="0" y="0" w="${w}" h="${h}" viewBox="${w} ${h}" path="${line} L${last} ${h} L${first} ${h} Z" fill="${esc(fill)}"${!a.area && !hex ? ' opacity="0.18"' : ""}/>`;
    }
    parts += `<Vector name="Line" x="0" y="0" w="${w}" h="${h}" viewBox="${w} ${h}" path="${line}" stroke="${colour}" strokeW="${a.strokeW ?? (type === "spark" ? 2 : 2.5)}"/>`;
    if (a.dot !== undefined) {
      const p = pts[Math.max(0, Math.min(pts.length - 1, Number(a.dot)))];
      parts += `<Ellipse name="Dot" x="${r2(p[0] - 6)}" y="${r2(p[1] - 6)}" w="12" h="12" fill="${esc(a.dotFill ?? "#ffffff")}" stroke="${colour}" strokeW="3"/>`;
    }
    if (stretch) return `<Row name="${name}"${place} w="${esc(a.w!)}" h="${h}">${parts.replace(/ x="0" y="0" w="300"/g, ' w="fill"').replace(/<Ellipse name="Dot"/, '<Ellipse name="Dot" absolute="true"')}</Row>`;
    return `<Frame name="${name}"${place} w="${w}" h="${h}">${parts}</Frame>`;
  }
  if (type === "progress") {
    const value = Math.max(0, Math.min(100, Number(a.data ?? a.percent ?? 0)));
    const h = Number(a.h ?? 8);
    const w = Number(a.w ?? 300);
    // w="fill" or "hug" (a bar as wide as its card): the value as a hard-stop gradient, so it needs no width.
    if (!Number.isFinite(w)) return `<Frame name="${name}"${place} w="${esc(a.w!)}" h="${h}" radius="${h / 2}" gradient="linear 90 ${esc(colourAt(0))}@0 ${esc(colourAt(0))}@${value} ${esc(a.track ?? "#00000014")}@${value} ${esc(a.track ?? "#00000014")}@100"/>`;
    return `<Frame name="${name}"${place} w="${w}" h="${h}" radius="${h / 2}" fill="${esc(a.track ?? "#00000014")}" clip="true"><Rect name="Value" x="0" y="0" w="${r2((w * value) / 100)}" h="${h}" radius="${h / 2}" fill="${esc(colourAt(0))}"/></Frame>`;
  }
  throw new Error(`<Chart type="${a.type ?? ""}">: choose donut, ring, bar, line, area, spark, progress`);
}

/** A category as consumer apps show it (the bank's Drinks/Pizza/Burger row): a 3D object on a
 *  soft tile, its label under it. The object is fetched by name like src="object:…". */
function categoryTile(a: Record<string, string>): string {
  const object = (a.object ?? "").trim();
  if (!object) throw new Error('<CategoryTile> needs object="…" (a 3D object: pizza, hot beverage, croissant, shopping bags, house)');
  const label = a.label ?? object.replace(/\b\w/g, (c) => c.toUpperCase());
  const size = Math.max(40, Math.min(160, Number(a.size ?? 72) || 72));
  const shape = a.shape ?? "square";
  const tint = a.tint ?? TILE_TINTS[[...label].reduce((n, c) => n + c.charCodeAt(0), 0) % TILE_TINTS.length];
  const radius = shape === "circle" ? size / 2 : shape === "plain" ? 0 : Math.round(size * 0.28);
  const fill = shape === "plain" ? "" : ` fill="${esc(tint)}"`;
  const inner = Math.round(size * (shape === "plain" ? 0.9 : 0.72));
  const textColor = a.color ?? "#2b2420";
  return `<Col name="${esc(a.name ?? label)}"${pass(a, ["name", "w", "h"])} gap="${Math.round(size / 9)}" align="center"><Frame name="Tile" w="${size}" h="${size}" radius="${radius}"${fill} layout="row" align="center" justify="center"><Image name="${esc(object)}" w="${inner}" h="${inner}" src="object:${esc(object)}"/></Frame><Text size="${a.textSize ?? 12}" weight="${a.weight ?? 600}" color="${esc(textColor)}">${esc(label)}</Text></Col>`;
}

/** A carousel's page dots: one full, the rest faint; a motion's "active" track moves the full one. */
function dots(a: Record<string, string>): string {
  const count = Math.max(2, Math.min(12, Number(a.count ?? 3) || 3));
  const size = Math.max(4, Math.min(16, Number(a.size ?? 6) || 6));
  const active = Math.max(1, Math.min(count, Number(a.active ?? 1) || 1));
  const colour = esc(a.color ?? "#1d1f27");
  const items = Array.from({ length: count }, (_, i) => `<Ellipse name="Dot ${i + 1}" w="${size}" h="${size}" fill="${colour}"${i + 1 === active ? "" : ' opacity="0.35"'}/>`).join("");
  return `<Row name="${esc(a.name ?? "Dots")}"${pass(a, ["name", "count", "size", "active", "color"])} gap="${Math.round(size * 0.9)}" align="center">${items}</Row>`;
}

/** Markup for a built-in tag, or null when the tag is not one. */
export function kitMarkup(tag: string, attrs: Record<string, string>): string | null {
  const ux = UX_KIT[tag.toLowerCase()];
  if (ux) return ux(attrs);
  switch (tag.toLowerCase()) {
    case "icon": return icon(attrs);
    case "statusbar": return statusBar(attrs);
    case "homeindicator": return homeIndicator(attrs);
    case "chart": return chart(attrs);
    case "categorytile": return categoryTile(attrs);
    case "dots": return dots(attrs);
    default: return null;
  }
}
