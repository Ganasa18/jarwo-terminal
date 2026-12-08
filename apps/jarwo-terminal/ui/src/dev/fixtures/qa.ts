// The browser preview's QA (dev/sample-backend.ts): Docker answers, one card
// is being tested, the playground starts and stops, two recordings, one saved
// example and the tries an agent reported from it. Recording plays a few
// steps back; picking finds the "End" field. No VM runs here, so there is no
// live picture (the page shows where it would be).
import { DEFAULT_QA } from "@domains/orchestration/model/modes";
import type { OrchestrationQa, QaElement, QaExample, QaMark, QaPlayground, QaSessionLog, QaReport, QaStatus, QaStep } from "@shared/api/types";

const HOUR = 3_600_000;
const END: QaElement = { tag: "input", type: "text", label: "End", value: "10 Dec 2026", id: "end" };

const STEPS: QaStep[] = [
  { kind: "buka", url: "http://host.docker.internal:3000/leave/new" },
  { kind: "pilih", el: { tag: "select", label: "Type" }, value: "Sick leave" },
  { kind: "ketik", el: { tag: "input", label: "Start" }, value: "12 Dec 2026" },
  { kind: "ketik", el: END, value: "10 Dec 2026" },
  { kind: "klik", el: { tag: "button", text: "Ajukan" } },
];

export class SampleQa {
  private playground: QaPlayground = { name: "jarwo-qa-5f2a91c0-play", running: false, view: null, control: null };
  private stopped = new Set<string>();
  private qa: OrchestrationQa = { ...DEFAULT_QA, enabled: true };
  private recorded = 0;
  private examples: QaExample[] = [{
    id: "ex-1", name: "Cuti sakit: tanggal selesai sebelum mulai", kind: "negatif", at: Date.now() - 3 * HOUR,
    steps: STEPS, marks: [{ el: { tag: "input", label: "End" }, note: "Tanggal selesai sebelum tanggal mulai tetap diterima", kind: "negatif", step: 5 }],
  }];
  private sessions: QaSessionLog[] = [
    { session: "s1", kind: "jelajah", label: "Cuti sakit: tanggal selesai sebelum mulai", examples: ["ex-1"], tries: 5, at: Date.now() - 20 * 60_000 },
    { session: "s3", kind: "coba", label: "ajukan cuti sakit tanpa lampiran", examples: [], tries: 0, at: Date.now() - 2 * HOUR },
  ];
  private reports: QaReport[] = [
    { session: "s1", contoh: "ex-1", coba: "Selesai 1 hari sebelum mulai", hasil: "tidak_sesuai", catatan: "Form diterima, cuti tersimpan dengan -1 hari", at: Date.now() - 15 * 60_000 },
    { session: "s1", contoh: "ex-1", coba: "Selesai sama dengan mulai", hasil: "sesuai", catatan: "", at: Date.now() - 12 * 60_000 },
    { session: "s1", contoh: "ex-1", coba: "Tanggal selesai dikosongkan", hasil: "tidak_sesuai", catatan: "Tombol Ajukan tetap aktif; server menjawab 500", at: Date.now() - 8 * 60_000 },
  ];

  status = async (_root: string): Promise<QaStatus> => ({
    vm: { docker: "jalan", image: "ada" },
    vms: [{ name: "jarwo-qa-5f2a91c0-iss-003", since: "2 menit", status: "Up 2 minutes", view: null }].filter((v) => !this.stopped.has(v.name)),
    playground: { ...this.playground },
    recordings: [
      { file: "ISS-004-1765100000000.mp4", path: ".jarwo/qa/recordings/ISS-004-1765100000000.mp4", bytes: 18_400_000, at: Date.now() - 2 * HOUR },
      { file: "playground-1765000000000.mp4", path: ".jarwo/qa/recordings/playground-1765000000000.mp4", bytes: 6_200_000, at: Date.now() - 26 * HOUR },
    ].filter((r) => !this.gone.has(r.file) && !this.gone.has("")),
    qa: { ...this.qa },
    log: { sessions: [...this.sessions], reports: [...this.reports] },
    testers: this.stopped.has("jarwo-qa-5f2a91c0-iss-003") ? [] : [{ session: "s2", vm: "jarwo-qa-5f2a91c0-iss-003" }],
    examples: [...this.examples],
  });

  playgroundStart = async (_root: string): Promise<QaPlayground> => {
    this.playground = { ...this.playground, running: true };
    return { ...this.playground };
  };

  playgroundStop = async (_root: string): Promise<QaPlayground> => {
    this.playground = { ...this.playground, running: false };
    return { ...this.playground };
  };

  playgroundAsk = async (_root: string, text: string): Promise<{ session: string }> => {
    if (!text.trim()) throw new Error("Tulis apa yang dicoba.");
    if (!this.playground.running) throw new Error("Nyalakan VM playground dulu.");
    this.sessions.unshift({ session: "s5", kind: "coba", label: text.trim(), examples: [], tries: 0, at: Date.now() });
    return { session: "s5" };
  };

  explore = async (_root: string, ids: string[], tries: number): Promise<{ session: string }> => {
    if (!this.playground.running) throw new Error("Nyalakan VM playground dulu.");
    this.sessions.unshift({ session: "s1", kind: "jelajah", label: ids.join(", "), examples: ids, tries: tries * ids.length, at: Date.now() });
    return { session: "s1" };
  };

  sizeSave = async (_root: string, size: Partial<OrchestrationQa>): Promise<OrchestrationQa> => {
    this.qa = { ...this.qa, ...size };
    return { ...this.qa };
  };

  pick = async (): Promise<QaElement> => ({ ...END, box: [512, 330, 260, 36] });

  recordStart = async () => {
    this.recorded = 0;
    return { steps: [] };
  };

  /** One more step each time it is asked, as the owner clicks along. */
  recordSteps = async () => {
    this.recorded = Math.min(STEPS.length, this.recorded + 1);
    return { steps: STEPS.slice(0, this.recorded) };
  };

  recordStop = async () => ({ steps: STEPS.slice(0, this.recorded) });

  exampleSave = async (_root: string, name: string, steps: QaStep[], marks: QaMark[]): Promise<QaExample> => {
    if (!name.trim()) throw new Error("Beri nama contohnya.");
    const ex: QaExample = { id: `ex-${Date.now()}`, name, kind: marks.some((m) => m.kind === "negatif") ? "negatif" : "positif", steps, marks, at: Date.now() };
    this.examples.unshift(ex);
    return ex;
  };

  private gone = new Set<string>();
  recordingDelete = async (_root: string, file: string) => {
    this.gone.add(file);
    return file ? 1 : 2;
  };

  exampleDelete = async (_root: string, id: string) => {
    this.examples = this.examples.filter((e) => e.id !== id);
  };

  vmStop = async (name: string) => {
    this.stopped.add(name);
    return { stopped: true };
  };
}
