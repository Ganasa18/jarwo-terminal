// Cards that wait, each for another reason, for the browser preview:
// localStorage "jarwo.sample.kanban" = "waiting" (model/wait-reason.ts), or
// "packages": cards worked per module (model/packages.ts).
import type { FlowCard, FlowPackage } from "@shared/api/types";

const card = (id: string, title: string, status: FlowCard["status"], notes: string[], more: Partial<FlowCard> = {}): FlowCard => ({
  id, title, status, notes: ["Dijalankan orchestrator di sesi t1.", ...notes], priority: "P1", deps: [], body: "", criteria: ["Tes proyek lulus."], labels: ["backend", "test"], estimate: "1 hari", session: "", ...more,
});

const WAITING: FlowCard[] = [
  card("ISS-032", "Permission for each paid service", "review", ["Commit aa42fd9.", "PASS | cargo test | 535 passed, 0 failed\nPASS | npm test | 262 passed\nPeriksa alasan perubahan validasi di apps/jarwo-terminal/src/domains/production/plan/tests.rs sebelum menyetujui."]),
  card("ISS-014", "Creative knowledge base and intent interpreter", "review", ["Hasil tes wajib belum dilaporkan. Periksa sebelum menyetujui.\nMerged the dev branch, tests are fine."]),
  card("ISS-008", "Scene build, 540p preview and final render", "review", ["AI reviewer tidak merespons → AI review diulang di sesi baru (1/2)."], { ai_waiting: true }),
  card("ISS-009", "Technical checks on the rendered file", "review", ["PASS | npm test | 38 passed"]),
  card("ISS-022", "Export presets", "terblokir", ["AI reviewer tidak merespons; AI review sudah diulang 2 kali."]),
  card("ISS-023", "Intent words in the chat", "terblokir", ["Perlu keputusan atau perbaikan lingkungan dari pemilik.\nREQUIREMENT | Which languages must it know?"]),
];

const part = (id: string, title: string, status: FlowCard["status"], module: string, more: Partial<FlowCard> = {}): FlowCard =>
  ({ ...card(id, title, status, [], more), notes: [], module, labels: [], estimate: "" });

const PACKED: FlowCard[] = [
  part("ISS-010", "Order schema and status", "selesai", "Orders"),
  part("ISS-011", "Save an order", "selesai", "Orders"),
  part("ISS-012", "Order history", "selesai", "Orders"),
  part("ISS-013", "Pick a payment method", "review", "Payment", { ai_waiting: true, files: ["src/pay/methods.ts"] }),
  part("ISS-014", "Pay with QRIS", "dikerjakan", "Payment", { session: "sample-worker", chain: ["ISS-013"], files: ["src/pay/qris.ts", "src/checkout.ts"] }),
  part("ISS-015", "Partial refund", "backlog", "Payment", { files: ["src/pay/refund.ts"] }),
  part("ISS-016", "Receipt and email", "backlog", "Payment", { files: ["src/pay/receipt.ts"] }),
  part("ISS-017", "Promo codes", "backlog", "Promo", { files: ["src/checkout.ts", "src/promo.ts"] }),
  part("ISS-018", "Choose the shop's theme colour", "backlog", "", { decision: true }),
];

const sample = () => globalThis.localStorage?.getItem("jarwo.sample.kanban") ?? "";
export const sampleWaiting = (): FlowCard[] => structuredClone(sample() === "waiting" ? WAITING : sample() === "packages" ? PACKED : []);
export const samplePackages = (): FlowPackage[] => (sample() === "packages"
  ? ["Orders", "Payment", "Promo"].map((name) => ({ name, cards: PACKED.filter((c) => c.module === name).map((c) => c.id) })) : []);
export const sampleHolds = (cards: FlowCard[]): Record<string, { package: string; file: string }> => (sample() === "packages" && cards.some((c) => c.id === "ISS-014" && c.status === "dikerjakan")
  ? { "ISS-015": { package: "Payment", file: "" }, "ISS-016": { package: "Payment", file: "" }, "ISS-017": { package: "Payment", file: "src/checkout.ts" } } : {});
