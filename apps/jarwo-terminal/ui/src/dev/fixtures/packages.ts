// Merged cards for the browser preview: localStorage "jarwo.sample.kanban" =
// "packages" (a board at work, and what got stuck on it), "owner" (the same,
// the owner decides in Review), "end" (all done, some things open) or "plan"
// (issues just written, before the owner has looked at how they are merged). A shop's
// issues in the page's language; nothing here is a real project.
import type { CardVersion, CastEntry, CastPlan, GroupAction, StuckEvent, StuckLog } from "@shared/api/package-types";
import type { FlowCard, FlowPackage } from "@shared/api/types";
import { getLang } from "@shared/i18n";

const MIN = 60_000;
const ago = (min: number) => Date.now() - min * MIN;
const sample = () => globalThis.localStorage?.getItem("jarwo.sample.kanban") ?? "";
/** A board at work, in one of its states. */
const atWork = () => ["packages", "owner", "end"].includes(sample());
const say = (id: string, en: string) => (getLang() === "en" ? en : id);

type Who = Pick<CastEntry, "agent" | "model" | "effort">;
const OPUS: Who = { agent: "claude", model: "claude-opus-5-6", effort: "high" };
const SONNET: Who = { agent: "claude", model: "sonnet", effort: "medium" };
const SOL: Who = { agent: "codex", model: "gpt-6.2-sol", effort: "high" };

const cast = (role: CastEntry["role"], who: Who, session: string, min: number, more: Partial<CastEntry> = {}): CastEntry => ({ role, session, ...who, at: ago(min), ...more });
const part = (id: string, title: string, module: string, files: string[], more: Partial<FlowCard> = {}): FlowCard =>
  ({ id, title, module, files, status: "backlog", priority: "P1", deps: [], body: "", criteria: [], labels: [], estimate: "", session: "", notes: [], size: "sedang", ...more });

const version = (min: number, met: number, of: number, text: string, open: string[], more: Partial<CardVersion> = {}): CardVersion =>
  ({ commit: `v${min}`, at: ago(min), text, met, of, tests: "passed", open, reviewed: true, ...more });

/** Three results of one card: the middle one is the best. */
const three = (): CardVersion[] => [
  version(80, 4, 6, "", [say("Kata sandi salah tidak memberi pesan.", "A wrong password gives no message.")]),
  version(45, 6, 6, say("Semua kriteria terpenuhi dan semua tes lulus.", "Every criterion is met and every test passes."), [], { from: 0 }),
  version(8, 5, 6, "", [say("Tampilan lebih rapi, tapi ubah foto profil gagal.", "Looks tidier, but changing the profile photo fails.")], { from: 1, reviewed: false }),
];
const reason = () => say("Revisi 1 memenuhi semua kriteria. Revisi 2 lebih rapi tapi merusak ubah foto, jadi tidak dipakai.", "Revision 1 meets every criterion. Revision 2 is tidier but breaks changing the photo, so it is not used.");

/** What a version changed, as git says it. */
export const sampleDiff = (): string => `diff --git a/src/account/profile.ts b/src/account/profile.ts
--- a/src/account/profile.ts
+++ b/src/account/profile.ts
@@ -12,7 +12,10 @@ export async function saveProfile(form: ProfileForm) {
   const user = await currentUser();
-  await db.user.update({ id: user.id, name: form.name });
+  const photo = form.photo ? await storePhoto(user.id, form.photo) : user.photo;
+  await db.user.update({ id: user.id, name: form.name, photo });
+  if (form.photo && user.photo) await removePhoto(user.photo);
   return { ok: true };
 }
@@ -40,3 +43,3 @@ export const limits = {
   name: 80,
-  photo: 1_000_000,
+  photo: 5_000_000,
 };
diff --git a/src/account/signin.ts b/src/account/signin.ts
--- a/src/account/signin.ts
+++ b/src/account/signin.ts
@@ -21,4 +21,5 @@ export async function signIn(form: SignInForm) {
   const user = await findUser(form.email);
-  if (!user || !(await matches(form.password, user.hash))) return { ok: false };
+  if (!user || !(await matches(form.password, user.hash)))
+    return { ok: false, message: t("wrong_password") };
   return startSession(user);
`;

/** Every card finished: what is not perfect is noted on three of them. */
function finished(cards: FlowCard[]): FlowCard[] {
  const open: Record<string, string> = {
    "ISS-012": say("Riwayat butuh 3 detik untuk 1.000 pesanan.", "History takes 3 seconds with 1,000 orders."),
    "ISS-016": say("QRIS belum dicoba dengan akun asli, tidak ada akunnya di PC ini.", "QRIS not tried with a real account, there is none on this PC."),
    "ISS-018": say("Agen memilih hijau tua, kamu belum melihatnya.", "The agent chose dark green, you have not seen it."),
  };
  return cards.map((c) => ({ ...c, status: "selesai", session: c.session || "w1", reviewer: "", ai_waiting: false, left: open[c.id] ? [{ text: open[c.id], state: "" }] : [] }));
}

function board(): FlowCard[] {
  const cards = working();
  return sample() === "end" ? finished(cards) : cards;
}

function working(): FlowCard[] {
  const [order, pay, customer, report] = [say("Pesanan", "Orders"), say("Pembayaran", "Payment"), say("Akun pelanggan", "Customer account"), say("Laporan penjualan", "Sales report")];
  const done = { status: "selesai" as const, session: "w1", cast: [cast("worker", OPUS, "w1", 300), cast("review", SOL, "r1", 240)] };
  const checked = { status: "review" as const, session: "w3", reviewer: "r3", cast: [cast("worker", SOL, "w3", 95), cast("review", SONNET, "r3", 6)] };
  return [
    part("ISS-010", say("Skema pesanan", "Order schema"), order, ["src/order/schema.ts"], done),
    part("ISS-011", say("Simpan pesanan", "Save an order"), order, ["src/order/save.ts"], done),
    part("ISS-012", say("Riwayat pesanan", "Order history"), order, ["src/order/history.ts"], {
      ...done, used: 1, pick: 1, pick_why: say("Revisi 1 lebih cepat dan semua tes lulus.", "Revision 1 is faster and every test passes."),
      versions: [version(290, 6, 9, "", []), version(250, 8, 9, "", [])],
      left: [{ text: say("Riwayat butuh 3 detik untuk 1.000 pesanan.", "History takes 3 seconds with 1,000 orders."), state: "" }],
    }),
    part("ISS-013", say("Pilih cara bayar", "Pick a payment method"), pay, ["src/pay/methods.ts", "src/checkout.ts"], { status: "review", ai_waiting: true, session: "w0", cast: [cast("worker", SOL, "w0", 60)] }),
    part("ISS-014", say("Bayar dengan QRIS", "Pay with QRIS"), pay, ["src/pay/qris.ts", "src/checkout.ts"], {
      status: "dikerjakan", session: "s1", chain: ["ISS-013"], revisions: 2, base: 1,
      versions: [
        version(70, 2, 5, "", [say("Pembayaran kurang tetap diterima.", "An underpayment is still accepted.")]),
        version(38, 4, 5, "", [say("QRIS tampil setelah 4 detik.", "QRIS shows after 4 seconds.")], { from: 0 }),
      ], cast: [cast("worker", OPUS, "s1", 18, { after: "usage_limit", from: "gpt-6.2-sol" })],
      body: say("Pembeli memindai QRIS di layar bayar; pesanan jadi lunas begitu bank mengonfirmasi.", "The buyer scans QRIS on the payment screen; the order is paid once the bank confirms."),
      criteria: [say("QRIS tampil kurang dari 2 detik.", "QRIS shows in under 2 seconds."), say("Kode QRIS berlaku 15 menit.", "QRIS codes last 15 minutes.")],
      asked: [
        { round: 1, by: "reviewer", at: ago(70), text: say("Pembayaran kurang tetap diterima.", "An underpayment is still accepted.") },
        { round: 2, by: "owner", at: ago(38), text: say("Kode QRIS berlaku 5 menit.", "QRIS codes last 5 minutes."), replaces: [1] },
      ],
    }),
    part("ISS-015", say("Refund sebagian", "Partial refund"), pay, ["src/pay/refund.ts"], { deps: ["ISS-014"] }),
    part("ISS-016", say("Struk dan email", "Receipt and email"), pay, ["src/pay/receipt.ts"], { deps: ["ISS-014"] }),
    part("ISS-017", say("Kode promo", "Promo codes"), "Promo", ["src/checkout.ts", "src/promo.ts"]),
    part("ISS-018", say("Warna tema toko", "Shop theme colour"), "", [], { decision: true }),
    part("ISS-019", say("Daftar akun", "Sign up"), customer, ["src/account/signup.ts"], { ...checked, reviewer: "" }),
    part("ISS-020", say("Masuk", "Sign in"), customer, ["src/account/signin.ts"], { ...checked, reviewer: "" }),
    part("ISS-021", say("Ubah profil", "Edit profile"), customer, ["src/account/profile.ts"], {
      ...checked, chain: ["ISS-019", "ISS-020"], versions: three(), ...(sample() === "owner" ? { reviewer: "", pick: 1, pick_why: reason() } : {}),
    }),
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

export const sampleCards = (): FlowCard[] => (atWork() ? board() : sample() === "plan" ? fresh() : []);
export const samplePackages = (): FlowPackage[] => (atWork() || sample() === "plan" ? structuredClone(all()) : []);
let accepted = false;
export const samplePlan = (cards: FlowCard[]): string[] => (sample() === "plan" && !accepted ? cards.map((c) => c.id) : []);
/** No card waits for the owner. */
export const sampleAlone = (): boolean => (atWork() || sample() === "plan") && sample() !== "owner";
export const acceptPlan = (): void => { accepted = true; };

export function sampleHolds(): Record<string, { package: string; file: string }> {
  return atWork() && sample() !== "end" ? { "ISS-017": { package: say("Pembayaran", "Payment"), file: "src/checkout.ts" } } : {};
}

export function sampleCast(cards: FlowCard[]): Record<string, CastPlan> {
  if (!atWork() && sample() !== "plan") return {};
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
  if (!atWork()) return none;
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
