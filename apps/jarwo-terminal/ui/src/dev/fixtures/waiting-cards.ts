// Cards that wait, each for another reason, for the browser preview:
// localStorage "jarwo.sample.kanban" = "waiting" (model/wait-reason.ts); merged
// cards are in packages.ts.
import type { FlowCard } from "@shared/api/types";
import { sampleCards } from "./packages";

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

const waiting = () => globalThis.localStorage?.getItem("jarwo.sample.kanban") === "waiting";
export const sampleWaiting = (): FlowCard[] => (waiting() ? structuredClone(WAITING) : sampleCards());
