// Merged cards for the browser preview: localStorage "jarwo.sample.kanban" =
// "packages" (a board at work, and what got stuck on it) or "plan" (issues
// just written, before the owner has looked at how they are merged). A shop's
// issues in the page's language; nothing here is a real project.
import type { CastEntry, CastPlan, GroupAction, StuckEvent, StuckLog } from "@shared/api/package-types";
import type { FlowCard, FlowPackage } from "@shared/api/types";
import { getLang } from "@shared/i18n";

const MIN = 60_000;
const ago = (min: number) => Date.now() - min * MIN;
const sample = () => globalThis.localStorage?.getItem("jarwo.sample.kanban") ?? "";
const say = (id: string, en: string) => (getLang() === "en" ? en : id);

type Who = Pick<CastEntry, "agent" | "model" | "effort">;
const OPUS: Who = { agent: "claude", model: "claude-opus-5-6", effort: "high" };
const SONNET: Who = { agent: "claude", model: "sonnet", effort: "medium" };
const SOL: Who = { agent: "codex", model: "gpt-6.2-sol", effort: "high" };

const cast = (role: CastEntry["role"], who: Who, session: string, min: number, more: Partial<CastEntry> = {}): CastEntry => ({ role, session, ...who, at: ago(min), ...more });
const part = (id: string, title: string, module: string, files: string[], more: Partial<FlowCard> = {}): FlowCard =>
  ({ id, title, module, files, status: "backlog", priority: "P1", deps: [], body: "", criteria: [], labels: [], estimate: "", session: "", notes: [], size: "sedang", ...more });

function board(): FlowCard[] {
  const [order, pay, customer, report] = [say("Pesanan", "Orders"), say("Pembayaran", "Payment"), say("Akun pelanggan", "Customer account"), say("Laporan penjualan", "Sales report")];
  const done = { status: "selesai" as const, session: "w1", cast: [cast("worker", OPUS, "w1", 300), cast("review", SOL, "r1", 240)] };
  const checked = { status: "review" as const, session: "w3", reviewer: "r3", cast: [cast("worker", SOL, "w3", 95), cast("review", SONNET, "r3", 6)] };
  return [
    part("ISS-010", say("Skema pesanan", "Order schema"), order, ["src/order/schema.ts"], done),
    part("ISS-011", say("Simpan pesanan", "Save an order"), order, ["src/order/save.ts"], done),
    part("ISS-012", say("Riwayat pesanan", "Order history"), order, ["src/order/history.ts"], done),
    part("ISS-013", say("Pilih cara bayar", "Pick a payment method"), pay, ["src/pay/methods.ts", "src/checkout.ts"], { status: "review", ai_waiting: true, session: "w0", cast: [cast("worker", SOL, "w0", 60)] }),
    part("ISS-014", say("Bayar dengan QRIS", "Pay with QRIS"), pay, ["src/pay/qris.ts", "src/checkout.ts"], {
      status: "dikerjakan", session: "s1", chain: ["ISS-013"], cast: [cast("worker", OPUS, "s1", 18, { after: "usage_limit", from: "gpt-6.2-sol" })],
      body: say("Pembeli memindai QRIS di layar bayar; pesanan jadi lunas begitu bank mengonfirmasi.", "The buyer scans QRIS on the payment screen; the order is paid once the bank confirms."),
      criteria: [say("QRIS tampil kurang dari 2 detik.", "QRIS shows in under 2 seconds."), say("Pembayaran kurang ditolak dengan pesan.", "An underpayment is refused with a message.")],
    }),
    part("ISS-015", say("Refund sebagian", "Partial refund"), pay, ["src/pay/refund.ts"], { deps: ["ISS-014"] }),
    part("ISS-016", say("Struk dan email", "Receipt and email"), pay, ["src/pay/receipt.ts"], { deps: ["ISS-014"] }),
    part("ISS-017", say("Kode promo", "Promo codes"), "Promo", ["src/checkout.ts", "src/promo.ts"]),
    part("ISS-018", say("Warna tema toko", "Shop theme colour"), "", [], { decision: true }),
    part("ISS-019", say("Daftar akun", "Sign up"), customer, ["src/account/signup.ts"], { ...checked, reviewer: "" }),
    part("ISS-020", say("Masuk", "Sign in"), customer, ["src/account/signin.ts"], { ...checked, reviewer: "" }),
    part("ISS-021", say("Ubah profil", "Edit profile"), customer, ["src/account/profile.ts"], { ...checked, chain: ["ISS-019", "ISS-020"] }),
    ...[["Laporan harian", "Daily report"], ["Laporan bulanan", "Monthly report"], ["Produk terlaris", "Best sellers"], ["Ekspor CSV", "CSV export"], ["Kirim lewat email", "Send by email"], ["Grafik penjualan", "Sales chart"]]
      .map(([id, en], i) => part(`ISS-0${22 + i}`, say(id, en), report, ["src/report/page.ts"], { size: "kecil" })),
  ];
}

function fresh(): FlowCard[] {
  return board().filter((c) => !["ISS-023", "ISS-024", "ISS-026", "ISS-027"].includes(c.id))
    .map((c, i) => ({ ...c, id: `ISS-0${String(i + 1).padStart(2, "0")}`, status: "backlog", session: "", reviewer: "", ai_waiting: false, chain: [], cast: [], deps: [], size: "kecil" }));
}

let packs: FlowPackage[] | null = null;
function all(): FlowPackage[] {
  if (packs) return packs;
  const cards = sampleCards();
  packs = [...new Set(cards.map((c) => c.module ?? "").filter(Boolean))].map((name) => ({ name, cards: cards.filter((c) => c.module === name).map((c) => c.id) }));
  const small = packs.filter((p) => p.cards.length <= 2);
  // Small packages next to each other are one card.
  if (sample() === "plan") packs = [...packs.filter((p) => !small.includes(p)), { name: small.map((p) => p.name).join(" & "), cards: small.flatMap((p) => p.cards) }];
  return packs;
}

export const sampleCards = (): FlowCard[] => (sample() === "packages" ? board() : sample() === "plan" ? fresh() : []);
export const samplePackages = (): FlowPackage[] => (["packages", "plan"].includes(sample()) ? structuredClone(all()) : []);
let accepted = false;
export const samplePlan = (cards: FlowCard[]): string[] => (sample() === "plan" && !accepted ? cards.map((c) => c.id) : []);
export const acceptPlan = (): void => { accepted = true; };

export function sampleHolds(): Record<string, { package: string; file: string }> {
  return sample() === "packages" ? { "ISS-017": { package: say("Pembayaran", "Payment"), file: "src/checkout.ts" } } : {};
}

export function sampleCast(cards: FlowCard[]): Record<string, CastPlan> {
  if (!["packages", "plan"].includes(sample())) return {};
  const plan = (c: FlowCard): CastPlan => {
    const worker = c.module === "Promo" ? SOL : c.status === "dikerjakan" ? OPUS : SONNET;
    return { worker, review: SONNET, qa: SOL } as CastPlan;
  };
  return Object.fromEntries(cards.filter((c) => c.status !== "selesai").map((c) => [c.id, plan(c)]));
}

/** The owner's changes to what a card holds, as domains/pipeline/grouping.rs makes them. */
export function group(cards: FlowCard[], action: GroupAction, id: string, other = ""): void {
  const list = all();
  const at = (x: string) => list.find((p) => p.cards.includes(x)) ?? { name: cards.find((c) => c.id === x)?.title ?? "", cards: [x] };
  const mine = at(id);
  const ids = action === "alone" ? [id] : [...mine.cards];
  if (action === "merge") {
    const two = at(other);
    packs = [...list.filter((p) => p !== mine && p !== two), { name: `${mine.name} & ${two.name}`, cards: [...mine.cards, ...two.cards] }];
    return;
  }
  if (action === "restore") {
    const module = cards.find((c) => c.id === id)?.module;
    const back = cards.filter((c) => c.module === module && c.group === "sendiri");
    for (const c of back) c.group = "";
    const rest = list.find((p) => p.name === module);
    if (rest) rest.cards = cards.filter((c) => rest.cards.includes(c.id) || back.includes(c)).map((c) => c.id);
    else packs = [...list, { name: module ?? "", cards: back.map((c) => c.id) }];
    return;
  }
  for (const c of cards) if (ids.includes(c.id)) c.group = "sendiri";
  packs = list.map((p) => ({ ...p, cards: p.cards.filter((x) => !ids.includes(x)) })).filter((p) => p.cards.length);
}

export function sampleStuck(): StuckLog {
  const now = Date.now();
  const none: StuckLog = { worked_ms: 0, lost_ms: 0, causes: [], events: [], file: ".jarwo/log/macet.jsonl", now };
  if (sample() !== "packages") return none;
  const [order, pay, customer, theme] = [say("Pesanan", "Orders"), say("Pembayaran", "Payment"), say("Akun pelanggan", "Customer account"), say("Warna tema toko", "Shop theme colour")];
  const e = (min: number, took: number, card: string, title: string, cause: string, did: string, rule: string, more: Partial<StuckEvent> = {}): StuckEvent =>
    ({ at: ago(min), until: ago(min - took), card, title, cause, rule, command: "", session: "t7c1", agent: "claude", model: "sonnet", effort: "medium", attempt: 1, did, to: "", ...more });
  const events = [
    e(35, 22, "ISS-012", order, "incomplete_report", "completed", say("Baris BLOCKING tidak lengkap", "Incomplete BLOCKING line")),
    e(85, 35, "ISS-014", pay, "silent_with_open_task", "again", say("30 menit tanpa tanda hidup", "30 minutes without a sign of life"), { command: "npm run test:checkout" }),
    e(160, 48, "ISS-020", customer, "file_conflict", "merged", "src/checkout.ts"),
    e(185, 90, "ISS-018", theme, "needs_owner", "owner_phone", say("REQUIREMENT | Warna utama toko?", "REQUIREMENT | The shop's main colour?"), { agent: "", session: "" }),
    e(333, 115, "ISS-013", pay, "usage_limit", "moved", say("batas pemakaian 5 jam", "5-hour usage limit"), { to: "codex" }),
  ];
  const causes = events.map((x) => ({ cause: x.cause, ms: x.until - x.at, times: 1 })).sort((a, b) => b.ms - a.ms);
  return { ...none, worked_ms: 560 * MIN, lost_ms: causes.reduce((n, c) => n + c.ms, 0), causes, events };
}
