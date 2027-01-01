// The browser preview's Kanban and orchestration (dev/sample-backend.ts): the
// workspace's settings kept in memory, and cards worked by pretend agents that
// report after a moment, following the same rules as
// domains/pipeline/orchestration.rs (Review, AI review, auto start, brakes).
import type { TestGate } from "@shared/api/metric-types";
import type { GroupAction } from "@shared/api/package-types";
import { DEFAULT_ORCHESTRATION } from "@domains/orchestration";
import { acceptPlan, group, sampleAlone, sampleDiff, samplePackages, sampleStuck } from "./packages";
import type { CardStatus, FlowCard, FlowOpened, MemoryCard, MemoryList, Orchestration } from "@shared/api/types";

/** Finished cards for Memori agen; refs are fixed so forgetting can be tried. */
const SAMPLE_MEMORY: MemoryCard[] = [
  { blueprint: "Toko Kopi", id: "ISS-014", title: "Refund dobel saat koneksi lambat", updated_ms: Date.now() - 2 * 3600_000, forgotten: false, notes: [
    { ref: "0-a1", text: "Dikerjakan: tambah idempotency key di POST /refund, tes test_refund_retry ditambah.", forgotten: false, evidence: null, hit: false },
    { ref: "1-b2", text: "PASS | test_refund_retry | refund kedua dengan key sama ditolak 409, saldo tidak berubah.", forgotten: false, evidence: "review", hit: false },
  ] },
  { blueprint: "Toko Kopi", id: "ISS-009", title: "Cache checkout menampilkan harga lama", updated_ms: Date.now() - 26 * 3600_000, forgotten: false, notes: [
    { ref: "0-c3", text: "Keputusan: cache respons checkout dihapus, harga selalu dibaca dari server.", forgotten: false, evidence: null, hit: false },
    { ref: "1-d4", text: "QA: buka checkout setelah harga diubah admin, harga baru tampil tanpa muat ulang. Rekaman .jarwo/qa/uji-9.mp4", forgotten: false, evidence: "qa", hit: false },
  ] },
  { blueprint: "Admin Panel", id: "ISS-003", title: "Login kedaluwarsa memutus upload", updated_ms: Date.now() - 4 * 86400_000, forgotten: false, notes: [
    { ref: "0-e5", text: "Token diperbarui sebelum upload besar dimulai. Catatan lama: pakai sesi 24 jam (sudah tidak berlaku).", forgotten: false, evidence: "review", hit: false },
  ] },
];

/** A model config to start the preview with (Orkestrasi › Model per tugas). */
const SAMPLE_MODELS: Orchestration["models"] = {
  jev: true, fallback: "Medium", escalate: true, review_level: "Medium",
  configs: [
    { name: "myconfig1", levels: [
      { name: "High", about: "fitur besar, lintas modul, keamanan", agents: [{ agent: "claude", model: "opus", effort: "high" }, { agent: "codex", model: "gpt-6.1-sol", effort: "high" }] },
      { name: "Medium", about: "selain itu", agents: [{ agent: "codex", model: "gpt-5.6-sol", effort: "medium" }] },
    ] },
    { name: "myconfig2", levels: [
      { name: "High", about: "arsitektur, keamanan, lintas modul", agents: [{ agent: "claude", model: "opus", effort: "high" }, { agent: "codex", model: "gpt-6.1-sol", effort: "high" }] },
      { name: "Medium", about: "fitur kecil, beberapa file, ada tes", agents: [{ agent: "codex", model: "gpt-5.6-sol", effort: "medium" }, { agent: "claude", model: "sonnet", effort: "medium" }] },
      { name: "Low", about: "teks, config, ganti nama, satu file", agents: [{ agent: "opencode", model: "deepseek/deepseek-flash-4.1", effort: "" }] },
    ] },
  ],
};

type Tasks = Pick<FlowOpened["pipeline"], "cards" | "orch" | "settings" | "issue_session">;

export interface KanbanHost {
  tasks(name: string): Tasks;
  ready(cards: FlowCard[]): string[];
  open(root: string, name: string): Promise<FlowOpened>;
  changed(e: { root: string; name: string }): void;
}

/** How long a pretend agent takes to report. */
const WORK_MS = 1800;
const REVIEW_MS = 1500;
const NO_AGENT = "Pilih agen eksekutor di halaman Orkestrasi agen dulu, lalu pindahkan lagi.";

export class SampleKanban {
  private settings = new Map<string, Orchestration>();
  private heard: (e: { root: string; name: string; text: string }) => void = () => {};

  constructor(private host: KanbanHost) {}

  private gates = new Map<string, TestGate>();
  testGateOpen = async (root: string): Promise<TestGate> => structuredClone(this.gates.get(root) ?? { on: false, command: "", trial: null });
  testGateSave = async (root: string, on: boolean, command: string): Promise<TestGate> => {
    this.gates.set(root, { ...(await this.testGateOpen(root)), on: on && Boolean(command.trim()), command: command.trim() });
    return this.testGateOpen(root);
  };
  testGateTry = async (root: string): Promise<TestGate> => {
    const gate = await this.testGateOpen(root);
    const run = { command: gate.command, commit: "", started: Date.now(), ended: 0, fails: 0, code: null, output: "" };
    this.gates.set(root, { ...gate, trial: { ...run, state: "running" } });
    window.setTimeout(() => {
      const now = this.gates.get(root);
      if (now) now.trial = { ...run, state: "passed", code: 0, ended: Date.now(), output: "Tests  38 passed (38)\nDuration  1.8s" };
    }, 1800);
    return this.testGateOpen(root);
  };

  orchestrationOpen = async (root: string): Promise<Orchestration> => structuredClone(this.settings.get(root) ?? { ...DEFAULT_ORCHESTRATION, models: SAMPLE_MODELS, ...(samplePackages().length ? { ...(sampleAlone() ? { mode: "dark", after_done: "ai" } : { mode: "semi", after_done: "review" }), reviewer: "claude", qa: { ...DEFAULT_ORCHESTRATION.qa, enabled: true } } as const : {}) });

  orchestrationSave = async (root: string, s: Orchestration): Promise<Orchestration> => {
    if (s.after_done === "ai" && !s.reviewer.trim()) throw new Error("Pilih AI reviewer kartu untuk mode dark factory.");
    if (Object.values(s.reviewers).some((r) => r && r.length && (r.length < 2 || r.length > 5))) throw new Error("Setiap voting memerlukan 2–5 reviewer.");
    const saved: Orchestration = { ...s, parallel: Math.min(8, Math.max(1, s.parallel)), labels: s.labels.filter((r) => r.label.trim() && r.agent.trim()).map((r) => ({ ...r, label: r.label.trim().toLowerCase() })) };
    this.settings.set(root, saved);
    return structuredClone(saved);
  };

  private forgotten = new Set<string>();

  /** Memori agen over a few finished sample cards. */
  memoryList = async (root: string, query: string): Promise<MemoryList> => {
    const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 1);
    const cards = SAMPLE_MEMORY
      .map((c) => ({ ...c, forgotten: this.forgotten.has(c.id), notes: c.notes.map((n) => ({ ...n, forgotten: this.forgotten.has(`${c.id}/${n.ref}`), hit: false })) }))
      .filter((c) => !words.length || words.some((w) => `${c.id} ${c.title} ${c.notes.map((n) => n.text).join(" ")}`.toLowerCase().includes(w)));
    for (const c of cards) {
      const hit = words.length ? [...c.notes].reverse().find((n) => words.some((w) => n.text.toLowerCase().includes(w))) : undefined;
      if (hit) hit.hit = true;
    }
    return { enabled: (this.settings.get(root) ?? DEFAULT_ORCHESTRATION).memory, total: cards.length, cards };
  };

  memoryForget = async (_root: string, _name: string, id: string, note: string, forget: boolean): Promise<unknown> => {
    const key = note ? `${id}/${note}` : id;
    if (forget) this.forgotten.add(key);
    else this.forgotten.delete(key);
    return { ok: true };
  };

  onAttention = (heard: (e: { root: string; name: string; text: string }) => void) => { this.heard = heard; };

  private agentFor(root: string, name: string, card: FlowCard | null, asked = ""): string {
    const s = this.settings.get(root) ?? DEFAULT_ORCHESTRATION;
    const t = this.host.tasks(name);
    const byLabel = card ? s.labels.find((r) => card.labels.some((l) => l.toLowerCase() === r.label))?.agent : "";
    return [asked, byLabel, s.executor, t.orch.agent, t.settings.worker, s.generator, t.settings.generator].map((a) => a?.trim() ?? "").find(Boolean) ?? "";
  }

  private log(name: string, line: string): void {
    this.host.tasks(name).orch.log.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
  }

  /** A pretend agent works on the card, then reports done. */
  private work(root: string, name: string, card: FlowCard): void {
    card.status = "dikerjakan";
    card.session = `sample-worker-${card.id}-${Date.now()}`;
    const session = card.session;
    window.setTimeout(() => {
      if (card.status !== "dikerjakan" || card.session !== session) return;
      this.reported(root, name, card);
      this.host.changed({ root, name });
    }, WORK_MS);
  }

  /** The worker said done: Review, an AI review, or done (orchestration after_done). */
  private reported(root: string, name: string, card: FlowCard): void {
    const s = this.settings.get(root) ?? DEFAULT_ORCHESTRATION;
    if (s.after_done === "selesai") return this.done(root, name, card);
    card.status = "review";
    if (s.after_done === "ai" && s.reviewer) {
      card.reviewer = `sample-reviewer-${card.id}`;
      this.log(name, `${card.id} selesai dikerjakan → AI review`);
      window.setTimeout(() => {
        if (card.status !== "review" || !card.reviewer) return;
        card.reviewer = "";
        this.done(root, name, card);
        this.host.changed({ root, name });
      }, REVIEW_MS);
      return;
    }
    this.log(name, `${card.id} → review`);
    this.heard({ root, name, text: `${card.id} masuk Review dan menunggu kamu.` });
  }

  private done(root: string, name: string, card: FlowCard): void {
    const t = this.host.tasks(name);
    card.status = "selesai";
    t.orch.blocked_run = 0;
    this.log(name, `${card.id} selesai`);
    this.tick(root, name);
  }

  /** The running orchestrator starts what is ready, up to its parallel. */
  private tick(root: string, name: string): void {
    const t = this.host.tasks(name);
    if (!t.orch.running) return;
    const active = t.cards.filter((c) => c.status === "dikerjakan").length;
    const ready = this.host.ready(t.cards).slice(0, Math.max(0, t.orch.parallel - active));
    for (const card of t.cards.filter((c) => ready.includes(c.id))) {
      this.work(root, name, card);
      this.log(name, `${card.id} dijalankan`);
    }
    if (t.cards.every((c) => c.status === "selesai")) {
      t.orch.running = false;
      this.log(name, "Semua issue selesai. Orchestrator berhenti.");
      this.heard({ root, name, text: "Semua issue selesai." });
    } else if (!t.cards.some((c) => c.status === "dikerjakan" || c.status === "review") && !this.host.ready(t.cards).length) t.orch.running = false;
  }

  flowOrchestrate = async (root: string, name: string, run: boolean, agent: string, parallel: number) => {
    const t = this.host.tasks(name);
    if (run) {
      const who = this.agentFor(root, name, null, agent);
      if (!who) throw new Error("Pilih agen yang mengerjakan issue.");
      const s = this.settings.get(root) ?? DEFAULT_ORCHESTRATION;
      t.orch = { ...t.orch, running: true, halted: false, agent: who, parallel: parallel || s.parallel, blocked_run: 0 };
      this.log(name, `Orchestrator mulai: ${t.orch.parallel} paralel, agen ${who}`);
      this.tick(root, name);
    } else {
      t.orch.running = false;
      this.log(name, "Orchestrator dihentikan pemilik (sesi yang berjalan dibiarkan selesai)");
    }
    return this.host.open(root, name);
  };

  flowStopAll = async (root: string, name: string) => {
    const t = this.host.tasks(name);
    Object.assign(t.orch, { running: false, halted: true });
    for (const card of t.cards) {
      if (card.status === "dikerjakan") Object.assign(card, { status: "backlog", session: "" });
      if (card.reviewer) Object.assign(card, { reviewer: "", ai_waiting: true });
      if (card.tester) card.tester = "";
    }
    this.log(name, "Semua proses dihentikan pemilik (1 sesi)");
    return this.host.open(root, name);
  };

  flowCardMove = async (root: string, name: string, id: string, status: CardStatus, agent = "") => {
    const { cards } = this.host.tasks(name);
    const card = cards.find((c) => c.id === id);
    if (!card) throw new Error("Tugas tidak ditemukan.");
    if (card.status !== status && card.status === "dikerjakan" && card.session) throw new Error("Tugas dikunci selama dikerjakan agen.");
    if ((status === "selesai" || status === "dikerjakan") && !card.deps.every((dep) => cards.some((c) => c.id === dep && c.status === "selesai"))) throw new Error("Selesaikan dependensi tugas ini terlebih dahulu.");
    if (card.status === status) return this.host.open(root, name);
    card.reviewer = "";
    if (status === "dikerjakan") {
      const who = this.agentFor(root, name, card, agent);
      if (!who) throw new Error(NO_AGENT);
      this.work(root, name, card);
      this.log(name, `${card.id} dipindahkan pemilik ke dikerjakan dan dijalankan (${who})`);
      return this.host.open(root, name);
    }
    if (status === "backlog") Object.assign(card, { session: "", revisions: 0, retries: 0 });
    if (status === "selesai") this.done(root, name, card);
    else card.status = status;
    return this.host.open(root, name);
  };

  flowCardGroup = async (root: string, name: string, action: GroupAction, id: string, other = "") => {
    group(this.host.tasks(name).cards, action, id, other);
    return this.host.open(root, name);
  };
  flowPlanAccept = async (root: string, name: string) => {
    acceptPlan();
    return this.host.open(root, name);
  };
  flowPlanAgain = async (root: string, name: string) => this.host.open(root, name);
  flowStuck = async () => sampleStuck();

  flowCardRevise = async (root: string, name: string, id: string, notes: string) => {
    const card = this.host.tasks(name).cards.find((c) => c.id === id);
    if (!card) throw new Error("Tugas tidak ditemukan.");
    if (!notes.trim()) throw new Error("Tulis apa yang perlu diubah.");
    if (card.status !== "review" && card.status !== "terblokir") throw new Error("Hanya tugas di Review atau Terblokir yang bisa diminta revisi.");
    card.reviewer = "";
    card.notes = [...card.notes, `Pemilik meminta revisi: ${notes.trim()}`];
    this.work(root, name, card);
    this.log(name, `${card.id} dikembalikan pemilik`);
    return this.host.open(root, name);
  };

  flowCardUse = async (root: string, name: string, id: string, version: number) => {
    const card = this.host.tasks(name).cards.find((c) => c.id === id);
    if (!card?.versions?.[version]) throw new Error("Versi itu tidak ada.");
    Object.assign(card, { used: version, reviewer: "" });
    for (const c of this.host.tasks(name).cards) if (card.chain?.includes(c.id)) c.status = "selesai";
    this.done(root, name, card);
    return this.host.open(root, name);
  };
  flowVersionDiff = async () => ({ text: sampleDiff(), cut: false });
  flowLeft = async (root: string, name: string, action: "task" | "accept", id = "", at = 0) => {
    const { cards } = this.host.tasks(name);
    for (const card of [...cards]) {
      if (id && card.id !== id) continue;
      for (const [i, x] of (card.left ?? []).entries()) {
        if (x.state || (id && i !== at)) continue;
        x.state = action === "task" ? "task" : "ok";
        if (action === "task") cards.push({ id: `ISS-0${28 + cards.filter((c) => c.priority === "P2").length}`, title: x.text, body: "", criteria: [x.text], priority: "P2", deps: [], labels: [], estimate: "", status: "backlog", session: "", notes: [], module: "" });
      }
    }
    return this.host.open(root, name);
  };

  /** Issues just written: semi-automatic and dark factory start by themselves. */
  issuesWritten(root: string, name: string): void {
    const s = this.settings.get(root) ?? DEFAULT_ORCHESTRATION;
    if (s.auto_start && s.mode !== "manual" && this.agentFor(root, name, null)) void this.flowOrchestrate(root, name, true, "", 0);
  }
}
