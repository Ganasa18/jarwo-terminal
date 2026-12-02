// Built-in parts that are right from the start (docs/buddy/PERANCANGAN-UX.md §6): a button that
// carries its role and answers the pointer, a field with its label above, an empty state with one
// way forward, a pay bar at the thumb, a tab bar. Cheaper to start right than to be told later.
// Each becomes ordinary markup, so it can still be changed by hand.

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const KINDS = ["primary", "secondary", "ghost", "destructive"] as const;
const PASS = ["name", "x", "y", "absolute", "opacity", "hidden", "rotation", "motion", "delay", "plays", "start", "animate", "link", "transition"];

function pass(a: Record<string, string>, skip: string[] = []): string {
  return PASS.filter((k) => a[k] !== undefined && !skip.includes(k)).map((k) => ` ${k}="${esc(a[k])}"`).join("");
}

/** <Button kind="primary" label="Bayar sekarang" icon="arrow-right" w="fill" color="$accent" ink="#fff" link="…"/> */
export function button(a: Record<string, string>): string {
  const kind = (a.kind ?? "primary") as (typeof KINDS)[number];
  if (!KINDS.includes(kind)) throw new Error(`<Button kind="${a.kind}">: ${KINDS.join(" | ")}`);
  const label = a.label ?? "";
  if (!label.trim()) throw new Error('<Button> needs label="…": a verb and its object ("Bayar sekarang", "Simpan catatan")');
  const h = a.size === "lg" ? 56 : a.size === "sm" ? 40 : 48;
  const accent = a.color ?? (kind === "destructive" ? "#c62828" : "#1d1f27");
  const ink = a.ink ?? (kind === "primary" || kind === "destructive" ? "#ffffff" : accent);
  const paint = kind === "primary" || kind === "destructive" ? ` fill="${esc(accent)}"` : kind === "secondary" ? ` stroke="${esc(accent)}" strokeW="1.5"` : "";
  const role = kind === "ghost" ? "tertiary" : kind;
  const icon = a.icon ? `<Icon name="${esc(a.icon)}" size="${h >= 56 ? 20 : 18}" color="${esc(ink)}"/>` : "";
  const size = a.w ? ` w="${esc(a.w)}"` : "";
  return `<Row name="${esc(a.name ?? `Button ${label}`)}"${pass(a, ["name"])}${size} h="${h}" pad="0 ${h >= 56 ? 28 : 20}" gap="8" radius="${esc(a.radius ?? "14")}"${paint} align="center" justify="center" role="${role}" hover="${kind === "ghost" ? "underline" : "darken"}" press="shrink"><Text size="${h >= 56 ? 17 : 16}" weight="600" color="${esc(ink)}">${esc(label)}</Text>${icon}</Row>`;
}

/** <Field label="Email" placeholder="nama@contoh.com" value help error icon w/> */
export function field(a: Record<string, string>): string {
  const label = a.label ?? "";
  if (!label.trim()) throw new Error('<Field> needs label="…": the label sits above the box (a placeholder is not a label)');
  const ink = a.color ?? "#1d1f27", muted = a.muted ?? "#6b6e7a";
  const bad = a.error ? a.errorColor ?? "#d93025" : null;
  const shown = a.value ?? a.placeholder ?? "";
  const icon = a.icon ? `<Icon name="${esc(a.icon)}" size="18" color="${esc(muted)}"/>` : "";
  const note = a.error ?? a.help;
  return `<Col name="${esc(a.name ?? `Field ${label}`)}"${pass(a, ["name"])} w="${esc(a.w ?? "fill")}" gap="6"><Text size="13" weight="600" color="${esc(ink)}">${esc(label)}</Text><Row name="Input ${esc(label)}" role="input" w="fill" h="48" pad="0 14" gap="10" radius="${esc(a.radius ?? "12")}" fill="${esc(a.fill ?? "#ffffff")}" stroke="${esc(bad ?? a.stroke ?? "#d8d9e0")}" strokeW="${bad ? 1.5 : 1}" align="center">${icon}${shown ? `<Text size="15" color="${esc(a.value ? ink : muted)}">${esc(shown)}</Text>` : ""}</Row>${note ? `<Text size="12" color="${esc(bad ?? muted)}">${esc(note)}</Text>` : ""}</Col>`;
}

/** <EmptyState object="notebook" title="Belum ada catatan" body="…" action="Tulis catatan" link color ink/> */
export function emptyState(a: Record<string, string>): string {
  const title = a.title ?? "";
  if (!title.trim()) throw new Error('<EmptyState> needs title="…" (why it is empty), body, and action (the one way to fill it)');
  const ink = a.ink ?? "#1d1f27", muted = a.muted ?? "#6b6e7a";
  const pic = a.object ? `<Image name="${esc(a.object)}" w="96" h="96" src="object:${esc(a.object)}"/>` : "";
  const body = a.body ? `<Text w="280" size="14" color="${esc(muted)}" textAlign="center" lineHeight="1.5">${esc(a.body)}</Text>` : "";
  const act = a.action ? button({ kind: "primary", label: a.action, ...(a.link ? { link: a.link } : {}), ...(a.color ? { color: a.color } : {}), ...(a.buttonInk ? { ink: a.buttonInk } : {}) }) : "";
  return `<Col name="${esc(a.name ?? "Empty state")}"${pass(a, ["name", "link"])} w="${esc(a.w ?? "fill")}" pad="32 24" gap="12" align="center">${pic}<Text size="18" weight="700" color="${esc(ink)}" textAlign="center">${esc(title)}</Text>${body}${act}</Col>`;
}

/** <StickyAction label="Bayar sekarang" note="Total bayar" total="Rp 80.400" link screen="844" w="390"/> — at the thumb. */
export function stickyAction(a: Record<string, string>): string {
  const screen = Number(a.screen ?? 844) || 844, w = Number(a.w ?? 390) || 390, h = 96;
  const ink = a.ink ?? "#1d1f27", muted = a.muted ?? "#6b6e7a";
  const sum = a.total ? `<Col gap="2"><Text size="12" color="${esc(muted)}">${esc(a.note ?? "Total")}</Text><Text size="20" weight="700" color="${esc(ink)}" role="key">${esc(a.total)}</Text></Col>` : "";
  const act = button({ kind: "primary", label: a.label ?? "Lanjut", w: "fill", ...(a.icon ? { icon: a.icon } : {}), ...(a.link ? { link: a.link } : {}), ...(a.color ? { color: a.color } : {}), ...(a.buttonInk ? { ink: a.buttonInk } : {}) });
  return `<Row name="${esc(a.name ?? "Sticky action")}" absolute="true" x="0" y="${esc(a.y ?? String(screen - h))}" w="${w}" h="${h}" pad="12 20 28 20" gap="16" align="center" fill="${esc(a.fill ?? "#ffffff")}" shadow="0 -6 24 0 #0000001a">${sum}${act}</Row>`;
}

/** <TabBar items="Beranda:house:Home Catatan:book-open:Diary Profil:user:Me" active="1" color muted screen w/> */
export function tabBar(a: Record<string, string>): string {
  const items = (a.items ?? "").trim().split(/\s+/).filter(Boolean).map((t) => t.split(":"));
  if (items.length < 2 || items.length > 5) throw new Error('<TabBar items="Label:icon[:Screen] …">: 2 to 5 tabs (more go in a menu)');
  const screen = Number(a.screen ?? 844) || 844, w = Number(a.w ?? 390) || 390, h = 84;
  const on = Math.max(1, Math.min(items.length, Number(a.active ?? 1) || 1));
  const colour = a.color ?? "#1d1f27", muted = a.muted ?? "#8a8d98";
  const tabs = items.map(([label, icon, link], i) => {
    const c = i + 1 === on ? colour : muted;
    return `<Col name="Tab ${esc(label)}" w="fill" gap="4" align="center"${link ? ` link="${esc(link)}" transition="none"` : ""}><Icon name="${esc(icon ?? "circle")}" size="22" color="${esc(c)}"/><Text size="12" weight="${i + 1 === on ? 600 : 500}" color="${esc(c)}">${esc(label.replace(/_/g, " "))}</Text></Col>`;
  }).join("");
  return `<Row name="${esc(a.name ?? "Tab bar")}" role="nav" absolute="true" x="0" y="${esc(a.y ?? String(screen - h))}" w="${w}" h="${h}" pad="10 8 24 8" align="start" fill="${esc(a.fill ?? "#ffffff")}" stroke="${esc(a.stroke ?? "#0000000f")}" strokeW="1" strokeSides="t">${tabs}</Row>`;
}

export const UX_KIT: Record<string, (a: Record<string, string>) => string> = { button, field, emptystate: emptyState, stickyaction: stickyAction, tabbar: tabBar };
