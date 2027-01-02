// Six worked screens made layout first, for agents to learn the way of working from (kanvas_gaya
// with contoh): the boxes, which one leaves the grid and why, then the markup that fills them.
// Each has one main thing out of its own subject, its own type and its own ground. Given one at a
// time, as the operations of kanvas_tulis. Also the sample design outside the app.
import type { Op } from "../model/ops";

export interface LayoutExample {
  name: string;
  /** The kinds of product it is near. */
  suits: string[];
  /** What makes it not stiff, in a sentence or two. */
  idea: string;
  ops: Op[];
}

const row = (a: string, b: string) => `<Row w="fill" justify="space-between"><Text size="15" color="#2c2426" family="DM Mono">${a}</Text><Text size="15" color="#2c2426" family="DM Mono">${b}</Text></Row>`;
const zigzag = Array.from({ length: 23 }, (_, i) => `${(280 - i * 12.73).toFixed(1)} ${i % 2 ? 462 : 450}`).join("L");
const coin = (x: number, y: number, size: number, turn: number) => `<Frame name="Coin" x="${x}" y="${y}" w="${size}" h="${size}" rotation="${turn}" shadow="0 14 14 0 #780a2859"><Image src="object:coin" w="${size}" h="${size}" x="0" y="0"/></Frame>`;

const STRUK: LayoutExample = {
  name: "Struk",
  suits: ["finance", "shopping", "food", "services"],
  idea: "The result of a payment is its receipt: the paper lies tilted over a word too wide for the screen, the total is circled by hand, coins lie on the edges.",
  ops: [
    { op: "layout", screen: "Struk", w: 390, h: 844, fill: "#ff9fb6", intent: { type: "status", goal: "see that it is paid, send the receipt", primary: "Kirim ke pembeli", priority: ["Lunas", "88.000"] }, boxes: [
      { name: "Lunas", x: -14, y: 62, w: 450, h: 132, kind: "text", rank: 1, free: "edge overlap" },
      { name: "Struk", x: 62, y: 172, w: 280, h: 462, kind: "list", rank: 2, free: "tilt overlap", rotate: 5 },
      { name: "Koin kiri", x: -50, y: 500, w: 138, h: 138, kind: "picture", round: true, free: "overlap edge" },
      { name: "Koin bawah", x: 62, y: 606, w: 84, h: 84, kind: "picture", round: true, free: "overlap" },
      { name: "Koin kanan", x: 316, y: 168, w: 96, h: 96, kind: "picture", round: true, free: "overlap edge" },
      { name: "Kirim", x: 24, y: 752, w: 268, h: 58, kind: "action", rank: 3, radius: 29 },
      { name: "Cetak", x: 308, y: 752, w: 58, h: 58, kind: "action", round: true },
    ] },
    { op: "add", parent: "Struk", index: 0, markup: '<Ellipse name="Ground" x="80" y="420" w="500" h="460" fill="#ff7f9e"/>' },
    { op: "fill", screen: "Struk", boxes: {
      Lunas: '<Text x="0" y="0" w="hug" size="128" lineHeight="1" letterSpacing="-4.5" color="#c8102e" family="Bowlby One">Lunas</Text>',
      Struk: `<Frame name="Paper" x="0" y="0" w="280" h="462" shadow="0 26 24 0 #780a2857"><Vector x="0" y="0" w="280" h="462" viewBox="280 462" path="M0 0H280V450L${zigzag}L0 450Z" fill="#fffdf8"/></Frame>
        <Col x="24" y="26" w="232" gap="4"><Text size="19" weight="500" color="#2c2426" family="DM Mono">Warung Bu Tini</Text><Text size="14" color="#2c2426" family="DM Mono">2 Jan, 10.24  No. 0418</Text></Col>
        <Line x="24" y="96" w="232" h="0" stroke="#2c2426" strokeW="1.4" dash="3 5"/>
        <Col x="24" y="116" w="232" gap="8">${row("2 Nasi rames", "44.000")}${row("1 Ayam goreng", "18.000")}${row("3 Es teh", "15.000")}${row("2 Tempe", "8.000")}${row("1 Kerupuk", "3.000")}</Col>
        <Line x="24" y="290" w="232" h="0" stroke="#2c2426" strokeW="1.4" dash="3 5"/>
        <Row x="24" y="298" w="232" justify="space-between" align="center"><Text size="17" weight="500" color="#2c2426" family="DM Mono">Total</Text><Text role="key" size="39" weight="500" letterSpacing="-2" lineHeight="1" color="#2c2426" family="DM Mono">88.000</Text></Row>
        <Vector name="Circled by hand" x="90" y="282" w="184" h="78" viewBox="184 78" path="M28 60C-6 40 14 6 86 2C160 -2 192 20 178 48C164 74 68 80 22 62C2 54 0 36 18 20" stroke="#c8102e" strokeW="3.6"/>
        <Text x="74" y="384" w="hug" size="34" weight="700" lineHeight="1" rotation="-7" color="#c8102e" family="Caveat">makasih ya!</Text>`,
      "Koin kiri": coin(0, 0, 138, -18),
      "Koin bawah": coin(0, 0, 84, 22),
      "Koin kanan": coin(0, 0, 96, 30),
      Kirim: '<Row fill="#2c0a14" align="center" justify="center" role="primary" press="shrink"><Text size="18" weight="600" color="#ffffff" family="DM Mono">Kirim ke pembeli</Text></Row>',
      Cetak: '<Row fill="#ffffff" align="center" justify="center" role="secondary"><Icon name="printer" size="25" color="#2c0a14"/></Row>',
    } },
    { op: "add", parent: "Struk", markup: '<StatusBar color="#4a0a1b"/>' },
  ],
};

const size = (x: number, y: number, r: number, on: boolean, label: string) => `<Col name="${label}" x="${x - 50}" y="${y - r}" w="100" gap="8" align="center"><Frame w="${r * 2}" h="${r * 2}" radius="${r}" fill="${on ? "#f6efe2" : "#53342a"}" ${on ? 'strokes="#ff5a2c 4 outside"' : ""}><Ellipse x="${Math.round(r * 0.22)}" y="${Math.round(r * 0.22)}" w="${Math.round(r * 1.56)}" h="${Math.round(r * 1.56)}" src="photo:latte art cup" fit="crop 262" focus="41 63" opacity="${on ? 1 : 0.75}"/></Frame><Text size="15" weight="600" color="#f6efe2" family="Figtree">${label}</Text></Col>`;

const BURST = Array.from({ length: 28 }, (_, i) => {
  const r = i % 2 ? 50 : 58, a = (i * Math.PI) / 14;
  return `${(60 + r * Math.cos(a)).toFixed(1)} ${(60 + r * Math.sin(a)).toFixed(1)}`;
}).join("L");

const KOPI: LayoutExample = {
  name: "Kopi",
  suits: ["food", "shopping", "health"],
  idea: "One cup, bigger than the screen and cut by its edge, seen from above. The sizes follow the curve of the table and grow as the cup does.",
  ops: [
    { op: "layout", screen: "Kopi", w: 390, h: 844, fill: "#b9cf8e", intent: { type: "detail", goal: "pick a size and order", primary: "Masukkan pesanan", priority: ["Kopi", "22.000"] }, boxes: [
      { name: "Nama kopi", x: 22, y: 62, w: 344, h: 160, kind: "text", rank: 1, free: "overlap" },
      { name: "Cangkir", x: -92, y: 206, w: 452, h: 400, kind: "picture", rank: 2, free: "overlap edge" },
      { name: "Harga", x: 262, y: 232, w: 120, h: 120, kind: "number", rank: 3, free: "tilt overlap", rotate: 12, round: true },
      { name: "Meja", x: 0, y: 560, w: 390, h: 284, kind: "scene", free: "overlap" },
      { name: "Ukuran", x: 12, y: 600, w: 366, h: 140, kind: "choice", rank: 4, free: "overlap" },
      { name: "Pesan", x: 24, y: 764, w: 250, h: 58, kind: "action", radius: 29 },
      { name: "Jumlah", x: 286, y: 764, w: 80, h: 58, kind: "input" },
    ] },
    { op: "add", parent: "Kopi", index: 0, markup: '<Vector name="Light" x="-20" y="120" w="440" h="580" viewBox="440 580" path="M0 180C80 100 170 210 270 130S440 0 440 0V580H0Z" fill="#a5bf75"/>' },
    { op: "fill", screen: "Kopi", boxes: {
      "Nama kopi": '<Text x="0" y="0" w="hug" size="92" lineHeight="0.84" letterSpacing="-2" color="#2a1610" family="Shrikhand">Kopi</Text><Text x="78" y="77" w="hug" size="92" lineHeight="0.84" letterSpacing="-2" color="#2a1610" family="Shrikhand">susu</Text>',
      // A cup from above is a circle: a round shape with the photo in it cuts it out of its table.
      Cangkir: '<Ellipse name="Cup" x="0" y="0" w="400" h="400" src="photo:latte art cup" fit="crop 262" focus="41 63" shadow="0 30 26 0 #32320a6b"/>',
      Harga: `<Vector x="0" y="0" w="120" h="120" viewBox="120 120" path="M${BURST}Z" fill="#d4400f"/><Col x="0" y="0" w="120" h="120" align="center" justify="center" gap="2"><Text role="key" size="26" weight="700" lineHeight="1" letterSpacing="-0.5" color="#ffffff" family="Figtree">22.000</Text><Text size="14" weight="500" color="#ffffff" family="Figtree">gula aren</Text></Col>`,
      Meja: '<Vector x="0" y="0" w="390" h="284" viewBox="390 284" path="M0 72Q195 -32 390 40V284H0Z" fill="#2a1610"/>',
      Ukuran: size(50, 72, 27, false, "Kecil") + size(151, 48, 37, true, "Sedang") + size(278, 52, 49, false, "Besar"),
      Pesan: '<Row fill="#ff5a2c" align="center" justify="center" role="primary" press="shrink"><Text size="18" weight="700" color="#ffffff" family="Figtree">Masukkan pesanan</Text></Row>',
      Jumlah: '<Row align="center" justify="space-between"><Icon name="minus" size="18" color="#f6efe2"/><Text size="18" weight="600" color="#f6efe2" family="Figtree">1</Text><Icon name="plus" size="18" color="#f6efe2"/></Row>',
    } },
    { op: "add", parent: "Kopi", markup: '<StatusBar color="#2a1610"/>' },
  ],
};

const stop = (x: number, y: number, r: number) => `<Ellipse x="${x - r}" y="${y - r}" w="${r * 2}" h="${r * 2}" fill="#0c0a07" stroke="#ffffff" strokeW="${(r / 2.4).toFixed(1)}"/>`;

const KERETA: LayoutExample = {
  name: "Kereta",
  suits: ["travel", "services", "productivity"],
  idea: "The view from the window is the ground. The line winds to the destination and its station names grow as it gets nearer; the time left is a ticket laid over both.",
  ops: [
    { op: "layout", screen: "Kereta", w: 390, h: 844, fill: "#050403", intent: { type: "status", goal: "know when to get off", primary: "Bangunkan di Juanda", priority: ["14", "Juanda"] }, boxes: [
      { name: "Jendela", x: 0, y: 0, w: 390, h: 520, kind: "scene" },
      { name: "Judul", x: 134, y: 92, w: 232, h: 126, kind: "text", rank: 2 },
      { name: "Jalur", x: -20, y: 500, w: 430, h: 210, kind: "scene", rank: 3, free: "edge overlap" },
      { name: "Sisa waktu", x: 150, y: 398, w: 268, h: 112, kind: "number", rank: 1, free: "tilt overlap edge", rotate: -7, radius: 14 },
      { name: "Bangunkan", x: 24, y: 752, w: 342, h: 58, kind: "action", radius: 29 },
    ] },
    { op: "fill", screen: "Kereta", boxes: {
      Jendela: '<Image src="photo:train window silhouette" fit="cover"/>',
      Judul: '<Text size="72" weight="700" lineHeight="0.86" letterSpacing="-1" color="#1b1204" family="Barlow Condensed">Tidur<br/>saja dulu</Text>',
      Jalur: `<Vector x="0" y="0" w="440" h="176" viewBox="440 176" path="M0 20C110 -30 148 60 96 110S116 200 210 140S350 60 440 140" stroke="#ffc43a" strokeW="15"/>${stop(88, 122, 9)}${stop(213, 138, 11)}${stop(338, 98, 15)}<Text x="124" y="84" w="hug" size="15" weight="500" color="#cfc6b4" family="Barlow">Cikini</Text><Text x="170" y="164" w="hug" size="19" weight="600" color="#e9e0cd" family="Barlow">Gondangdia</Text><Text x="304" y="126" w="hug" size="34" weight="700" lineHeight="1" color="#ffffff" family="Barlow Condensed">Juanda</Text>`,
      "Sisa waktu": '<Col fill="#ffc43a" pad="12 20 12 24" gap="4" justify="center" shadow="0 22 30 0 #0000008c"><Row gap="8" align="end"><Text role="key" size="62" weight="700" lineHeight="0.9" letterSpacing="-1" color="#1b1204" family="Barlow Condensed">14</Text><Text size="27" weight="700" color="#1b1204" family="Barlow Condensed">menit lagi</Text></Row><Text size="16" weight="500" color="#1b1204" family="Barlow">Tiba di Juanda 18.56</Text></Col>',
      Bangunkan: '<Row fill="#ffffff" gap="12" align="center" justify="center" role="primary" press="shrink"><Icon name="bell" size="22" color="#0c0a07"/><Text size="18" weight="600" color="#0c0a07" family="Barlow">Bangunkan di Juanda</Text></Row>',
    } },
    { op: "add", parent: "Kereta", markup: '<StatusBar color="#f4e9cf"/>' },
  ],
};

const hour = (x: number, y: number, time: string, deg: string, on = false) => `<Ellipse x="${x - (on ? 9 : 6)}" y="${y - (on ? 9 : 6)}" w="${on ? 18 : 12}" h="${on ? 18 : 12}" fill="#0b2450"/><Text x="${x - 32}" y="${y - 46}" w="64" size="${on ? 23 : 18}" weight="600" textAlign="center" color="#0b2450" family="Outfit">${deg}</Text><Text x="${x - 32}" y="${y + 14}" w="64" size="15" weight="500" textAlign="center" color="#0b2450" family="Outfit">${time}</Text>`;

const CUACA: LayoutExample = {
  name: "Cuaca",
  suits: ["travel", "health", "dashboard", "other"],
  idea: "The temperature is as tall as a building and its foot stands in the clouds. What to do about the weather has its own yellow ground, and the umbrella sticks out of it.",
  ops: [
    { op: "layout", screen: "Cuaca", w: 390, h: 844, fill: "#3f7fd0", intent: { type: "dashboard", goal: "know what to take along", primary: "", priority: ["31", "Bawa payung"] }, boxes: [
      { name: "Langit", x: 0, y: 0, w: 390, h: 844, kind: "scene" },
      { name: "Kota", x: 24, y: 56, w: 200, h: 32, kind: "text" },
      { name: "Suhu", x: -8, y: 118, w: 420, h: 290, kind: "number", rank: 1, free: "overlap edge" },
      { name: "Awan", x: 0, y: 320, w: 390, h: 400, kind: "scene", free: "overlap" },
      { name: "Jam", x: 0, y: 436, w: 390, h: 170, kind: "chart", rank: 3, free: "overlap" },
      { name: "Saran", x: 0, y: 650, w: 390, h: 194, kind: "text", rank: 2, free: "overlap" },
      { name: "Payung", x: 226, y: 596, w: 190, h: 190, kind: "picture", free: "tilt overlap edge", rotate: 14 },
    ] },
    { op: "fill", screen: "Cuaca", boxes: {
      Langit: '<Rect gradient="linear 180 #0c4ba6 #2f6bbd@62"/>',
      Kota: '<Text size="21" weight="600" color="#ffffff" family="Outfit">Bandung</Text>',
      Suhu: '<Row x="0" y="0" w="hug" gap="8"><Text role="key" size="318" weight="600" lineHeight="0.86" letterSpacing="-22" color="#ffd83d" family="Outfit">31</Text><Text size="170" weight="600" lineHeight="0.86" color="#ffd83d" family="Outfit">°</Text></Row>',
      // Clouds out of soft circles: they melt together under one blur.
      Awan: '<Frame name="Clouds" x="-40" y="0" w="470" h="400" blur="7"><Ellipse x="-10" y="60" w="170" h="130" fill="#ffffff"/><Ellipse x="90" y="92" w="150" h="110" fill="#f3f8ff"/><Ellipse x="180" y="36" w="130" h="130" fill="#ffffff"/><Ellipse x="250" y="8" w="160" h="150" fill="#ffffff"/><Ellipse x="350" y="50" w="150" h="140" fill="#eef5ff"/><Rect x="-40" y="120" w="550" h="320" gradient="linear 180 #ffffff #d5e6fa"/></Frame>',
      Jam: `<Vector x="-10" y="40" w="410" h="92" viewBox="410 92" path="M0 60C70 10 120 2 180 30S310 106 410 90" stroke="#0b2450" strokeW="3.5"/>${hour(48, 68, "11.00", "29°")}${hour(130, 51, "13.00", "31°", true)}${hour(212, 88, "15.00", "27°")}${hour(302, 124, "17.00", "23°")}`,
      Saran: '<Vector x="0" y="0" w="390" h="194" viewBox="390 194" path="M0 40C70 -18 150 10 220 42S340 74 390 40V194H0Z" fill="#ffd83d"/><Col x="24" y="62" w="236" gap="12"><Text role="title" size="31" weight="700" lineHeight="1.04" letterSpacing="-0.6" color="#0b2450" family="Outfit">Bawa payung<br/>sebelum jam 4</Text><Text size="17" weight="500" color="#0b2450" family="Outfit">Hujan sampai sekitar 18.30</Text></Col>',
      Payung: '<Frame x="0" y="0" w="190" h="190" shadow="0 18 14 0 #3c280059"><Image x="0" y="0" w="190" h="190" src="object:umbrella with rain drops"/></Frame>',
    } },
    { op: "add", parent: "Cuaca", markup: '<StatusBar color="#ffffff"/>' },
  ],
};

const wave = Array.from({ length: 34 }, (_, i) => {
  const h = 5 + Math.abs(Math.sin(i * 1.7) * 15 + Math.sin(i * 0.6) * 9);
  return `M${(3 + i * 10.18).toFixed(1)} ${(30 - h).toFixed(1)}V${(30 + h * 0.55).toFixed(1)}`;
});
const line = (x: number, y: number, size_: number, color: string, text: string) => `<Text x="${x}" y="${y}" w="hug" size="${size_}" weight="800" lineHeight="1" letterSpacing="${(-size_ * 0.03).toFixed(1)}" color="${color}" family="Bricolage Grotesque">${text}</Text>`;

const LIRIK: LayoutExample = {
  name: "Lirik",
  suits: ["media", "social", "game"],
  idea: "The words come down the wet street toward you: small and pale far away, biggest where the song is now. The lamp in the photo lights them.",
  ops: [
    { op: "layout", screen: "Lirik", w: 390, h: 844, fill: "#120804", intent: { type: "detail", goal: "sing along", primary: "Jeda", priority: ["hujan pelan", "menulis nama"] }, boxes: [
      { name: "Jalan malam", x: 0, y: 0, w: 390, h: 844, kind: "scene" },
      { name: "Lagu", x: 24, y: 56, w: 240, h: 56, kind: "text", rank: 3 },
      { name: "Lirik lewat", x: 110, y: 300, w: 240, h: 150, kind: "text", rank: 2, free: "tilt overlap", rotate: -5 },
      { name: "Lirik sekarang", x: 16, y: 474, w: 360, h: 190, kind: "text", rank: 1, free: "tilt overlap", rotate: -5 },
      { name: "Suara", x: 24, y: 686, w: 342, h: 48, kind: "chart" },
      { name: "Kendali", x: 24, y: 748, w: 342, h: 74, kind: "action" },
    ] },
    { op: "fill", screen: "Lirik", boxes: {
      "Jalan malam": '<Frame><Image x="0" y="0" w="390" h="844" src="photo:street night lamp rain" fit="cover"/><Rect x="0" y="0" w="390" h="844" gradient="linear 180 #0e050200 #0e050200@44 #0e05029e@62 #0e0502@92"/></Frame>',
      Lagu: '<Col gap="2"><Text role="title" size="24" weight="800" color="#fff4e4" family="Bricolage Grotesque">Hujan Jam Dua</Text><Text size="16" color="#fff4e4" family="Bricolage Grotesque">Sore di Atap</Text></Col>',
      "Lirik lewat": line(92, 8, 18, "#fff4e4cc", "lampu jalan") + line(74, 42, 26, "#fff4e4dd", "belum tidur,") + line(0, 92, 40, "#fff4e4f2", "aku juga"),
      "Lirik sekarang": line(0, 4, 64, "#ffb347", "hujan pelan") + line(0, 76, 52, "#ffb347", "menulis nama") + line(36, 148, 26, "#fff4e4a6", "di atas aspal"),
      Suara: `<Vector x="0" y="0" w="342" h="48" viewBox="342 48" path="${wave.slice(14).join("")}" stroke="#fff4e46b" strokeW="4.4"/><Vector x="0" y="0" w="342" h="48" viewBox="342 48" path="${wave.slice(0, 14).join("")}" stroke="#ffb347" strokeW="4.4"/>`,
      Kendali: '<Row align="center" justify="space-between"><Text size="15" weight="600" color="#fff4e4" family="Bricolage Grotesque">1.18</Text><Icon name="skip-back" size="28" color="#fff4e4"/><Row name="Jeda" w="74" h="74" radius="37" fill="#ffb347" align="center" justify="center" role="primary" press="shrink" shadow="0 0 54 0 #ffa02899"><Icon name="pause" size="32" color="#1d0a02"/></Row><Icon name="skip-forward" size="28" color="#fff4e4"/><Text size="15" weight="600" color="#fff4e4" family="Bricolage Grotesque">3.04</Text></Row>',
    } },
    { op: "add", parent: "Lirik", markup: '<StatusBar color="#fff4e4"/>' },
  ],
};

const seat = (r: number, i: number, n: number, s: number, y: number, op: number) => {
  const k = i - (n - 1) / 2, mine = r === 2 && (i === 3 || i === 4), gone = (r * 5 + i * 3) % 7 === 0 && !mine;
  const c = mine ? "#ffd24a" : gone ? "#3a2a6e" : "#8f78f0";
  const d = `M4 9Q4 2 11 2H21Q28 2 28 9V14H4ZM1 17Q1 12 4 12T7 17V21H25V17Q25 12 28 12T31 17V24Q31 28 27 28H5Q1 28 1 24Z`;
  return `<Vector name="${mine ? "Yours" : gone ? "Taken" : "Seat"}" x="${(171 + k * s * 1.24 - s / 2).toFixed(0)}" y="${(y - k * k * (r < 2 ? 1.5 : 1.9)).toFixed(0)}" w="${s}" h="${s}" viewBox="32 30" path="${d}" rotation="${(-k * 3.4).toFixed(0)}" fill="${c}" opacity="${mine ? 1 : op}"/>`;
};
const SEATS = ([[22, 7, 25, 0.62], [60, 7, 31, 0.8], [106, 6, 40, 1], [164, 5, 50, 1]] as const).map(([y, n, s, op], r) => Array.from({ length: n }, (_, i) => seat(r, i, n, s, y, op)).join("")).join("");

const KURSI: LayoutExample = {
  name: "Kursi",
  suits: ["media", "travel", "game", "services"],
  idea: "The film is the cinema's screen and it lights the seats, which curve and grow toward you as in the hall. The popcorn stands over the corner.",
  ops: [
    { op: "layout", screen: "Kursi", w: 390, h: 844, fill: "#241255", intent: { type: "checkout", goal: "take two seats", primary: "Ambil 2 kursi, 90.000", priority: ["Perahu", "Ambil 2 kursi"] }, boxes: [
      { name: "Layar film", x: 0, y: 0, w: 390, h: 470, kind: "scene" },
      { name: "Judul", x: 24, y: 158, w: 342, h: 150, kind: "text", rank: 1 },
      { name: "Kursi", x: 24, y: 496, w: 342, h: 226, kind: "choice", rank: 2 },
      { name: "Popcorn", x: -40, y: 676, w: 188, h: 188, kind: "picture", free: "tilt overlap edge", rotate: -13 },
      { name: "Ambil", x: 116, y: 758, w: 250, h: 58, kind: "action", rank: 3, radius: 29 },
    ] },
    { op: "add", parent: "Kursi", index: 0, markup: '<Frame name="Hall" x="0" y="0" w="390" h="844" gradient="linear 180 #4a2c9c #241255@62 #160b38"><Vector name="Light of the film" x="-70" y="410" w="530" h="350" viewBox="530 350" path="M70 0Q265 90 460 0L530 350H0Z" gradient="linear 180 #a993ff9e #a993ff00"/></Frame>' },
    { op: "fill", screen: "Kursi", boxes: {
      "Layar film": '<Frame><Vector name="Curved screen" mask="true" x="0" y="0" w="390" h="450" viewBox="390 450" path="M0 0H390V408Q195 492 0 408Z" fill="#000000"/><Image x="0" y="0" w="390" h="470" src="photo:moon over sea night" fit="cover"/><Ellipse name="Moon" x="44" y="56" w="138" h="138" gradient="radial at 40 36 #ffe3d2 #ffb9a8@60 #e58f8f" shadow="0 0 44 0 #ffbeaab3"/></Frame>',
      Judul: '<Col gap="16"><Text role="title" size="58" weight="800" lineHeight="0.94" letterSpacing="-3.6" color="#ffffff" family="Unbounded">Perahu<br/>ke bulan</Text><Text size="17" color="#ffffff" family="Manrope">Malam ini, 19.15, Studio 2</Text></Col>',
      Kursi: SEATS,
      Popcorn: '<Frame x="0" y="0" w="188" h="188" shadow="0 18 18 0 #00000080"><Image x="0" y="0" w="188" h="188" src="object:popcorn"/></Frame>',
      Ambil: '<Row fill="#ffd24a" align="center" justify="center" role="primary" press="shrink"><Text size="18" weight="700" color="#241255" family="Manrope">Ambil 2 kursi, 90.000</Text></Row>',
    } },
    { op: "add", parent: "Kursi", markup: '<StatusBar color="#ffffff"/>' },
  ],
};

export const LAYOUT_EXAMPLES: LayoutExample[] = [STRUK, KOPI, KERETA, CUACA, LIRIK, KURSI];
