// Sample data for Spec (outside Buddy): one blueprint in its interview with
// a question waiting, one finished with its documents. Answering moves the
// interview on, as an agent would, and the last answer "writes" the rest.
import type { IssueMetric, TestRun } from "@shared/api/metric-types";
import { sampleAlone, sampleCast, sampleHolds, samplePackages, samplePlan } from "./packages";
import { sampleWaiting } from "./waiting-cards";
import type { FlowCard, FlowOpened, FlowReview, FlowSettings, NewFlowCard, ReviewStage, ReviewVerdict, SpecOpened, SpecQuestion, SpecState } from "@shared/api/types";

const FLOW = `# USER_FLOW.md — OfficeHub

## Alur 3 · Reimburse dengan approval

| # | Langkah | Sistem | Layar |
|---|---|---|---|
| 1 | Karyawan mengisi form dan bukti | Validasi, simpan draf | reimburse-form.html |
| 2 | Manager menyetujui | \`approved_manager\` | approval-inbox.html |
| 3 | Finance menyetujui bila di atas Rp 5 juta | \`approved_finance\` | belum ada |
| 4 | Pembayaran dan notifikasi | \`paid\` | payout.html |

\`\`\`mermaid
flowchart TD
  A([Mulai]) --> B[Isi form]
  B --> C{Di atas 5 juta?}
  C -- ya --> D[Finance setuju]
  C -- tidak --> E[Bayar]
  D --> E
  E --> F([Selesai])
\`\`\`

## Alur 2 · Pengajuan cuti

\`\`\`mermaid
flowchart TD
  A([Ajukan cuti]) --> B[Manager menyetujui]
  B --> C[HR memproses]
  C --> D([Selesai])
\`\`\`
`;

const PRD = `# PRD — OfficeHub

## 1. Tujuan

Aplikasi internal untuk **booking ruang**, **cuti**, **reimburse**, dan **import karyawan**. Fokus pada empat alur kritis; login dan navigasi dasar tidak dibahas.

## 2. Pengguna

- Karyawan
- Manager
- HR dan Finance
- Admin fasilitas

## 3. Ruang lingkup

1. Booking ruang dengan approval admin fasilitas
2. Cuti dengan approval manager, lalu HR (DEC-004)
3. Reimburse dengan approval finance di atas Rp 5 juta (DEC-002)
4. Import karyawan dari Excel oleh HR
`;

const QUESTIONS: Omit<SpecQuestion, "id" | "root" | "at">[] = [
  {
    blueprint: "officehub", name: "OfficeHub", session: "s1", topic: "Approval cuti", number: 4, total: 6,
    question: "Siapa yang menyetujui cuti sebelum diproses HR?",
    options: [{ teks: "Manager langsung, lalu HR", keterangan: "dua tahap", disarankan: true }, { teks: "Langsung HR", keterangan: "manager hanya diberi tahu" }, { teks: "Manager saja", keterangan: "HR hanya mencatat" }],
  },
  {
    blueprint: "officehub", name: "OfficeHub", session: "s1", topic: "Import karyawan", number: 5, total: 6,
    question: "Kalau baris Excel bentrok dengan karyawan yang sudah ada, apa yang terjadi?",
    options: [{ teks: "Tampilkan bentrok, HR memilih", disarankan: true }, { teks: "Data Excel menimpa" }, { teks: "Baris dilewati" }],
  },
  {
    // The style the agent decided from the analysis (domains/spec/mod.rs: gaya_desain, then tanya_pengguna with gaya).
    blueprint: "officehub", name: "OfficeHub", session: "s1", topic: "Gaya desain", number: 6, total: 6,
    question: "Gaya desain untuk OfficeHub",
    options: [{ teks: "Pakai Bento Grid + Swiss Design", disarankan: true }, { teks: "Pilih gaya lain" }],
    styles: ["Bento Grid", "Swiss Design"],
    reasons: ["Dashboard HR dengan banyak ringkasan: kotak-kotak bento membuat tiap angka punya tempatnya.", "Dipakai tiap hari di kantor: grid Swiss yang tenang membuat daftar dan form mudah dibaca."],
  },
];

/** Made-up times and attempts, enough to see the Metrik view. */
function sampleMetric(card: FlowCard, i: number): IssueMetric {
  const minutes = [[4, 38, 9, 0, 6], [12, 74, 21, 18, 35], [6, 41, 8, 14, 0], [9, 63, 12, 26, 11], [3, 29, 0, 0, 52]][i % 5];
  const again = i % 2 === 1;
  if (card.status === "backlog") return { issue_id: card.id, attempts: 0, reviews: 0, qa_attempts: 0, first_pass: null, stage_ms: { backlog: 60_000 } };
  const done = card.status === "selesai";
  const [worker_queue, worker, review, qa, owner_review] = minutes.map((m) => m * 60_000);
  const [calls, work, checked] = [[46, 1_500_000, 400_000], [118, 3_200_000, 900_000], [71, 2_090_000, 510_000], [19, 820_000, 0], [64, 1_700_000, 220_000]][i % 5];
  return {
    issue_id: card.id, attempts: again ? 2 : 1, reviews: done ? 1 : 0, qa_attempts: done && minutes[3] ? 1 : 0, qa_rejections: again ? 1 : 0,
    first_pass: done ? !again : null, stage_ms: done ? { worker_queue, worker, review, qa, owner_review } : { worker_queue, worker },
    usage: { calls, input: (work + checked) * 0.08, output: (work + checked) * 0.02, cache_read: (work + checked) * 0.9, cache_write: 0, cost: again ? 0.42 : null, roles: { worker: work, review: checked }, sessions: 2, unread: 0 },
  };
}

/** The project's tests as Jarwo ran them: two cards passed, a reworked one failed. */
function sampleTests(cards: FlowCard[]): Record<string, TestRun> {
  const at = Date.now() - 25 * 60_000;
  return Object.fromEntries(cards.filter((c) => c.status !== "backlog").map((c, i): [string, TestRun] => {
    const failed = c.status === "dikerjakan" || c.status === "terblokir";
    return [c.id, {
      state: failed ? "failed" : "passed", command: "npm test", commit: "7e87d42", code: failed ? 1 : 0, started: at + i * 60_000, ended: at + i * 60_000 + 42_000, fails: failed ? 1 : 0,
      output: failed ? "FAIL  bayar.test.ts > kurang bayar ditolak\nexpected 409, got 200\nTests  1 failed | 37 passed (38)" : "Tests  38 passed (38)\nDuration  41.8s",
    }];
  }));
}

export class SampleSpec {
  private states = new Map<string, SpecState>();
  private files = new Map<string, Map<string, string>>();
  private reviews = new Map<string, FlowReview>();
  /** Blueprint → the design its Review UI uses (when not its own name). */
  readonly linkedDesigns = new Map<string, string>();
  private tasks = new Map<string, Pick<FlowOpened["pipeline"], "cards" | "orch" | "settings" | "issue_session">>();
  flowChanged: (e: { root: string; name: string }) => void = () => {};
  /** The issues were written (dev/fixtures/kanban.ts starts the orchestrator when the workspace says so). */
  issuesWritten: (root: string, name: string) => void = () => {};

  taskState(name: string) {
    if (!this.tasks.has(name)) this.tasks.set(name, { cards: sampleWaiting(), orch: { running: samplePackages().length > 0, agent: "", parallel: 1, log: [] }, settings: { reviewers: {}, generator: "", worker: "", parallel: 1 }, issue_session: "" });
    return this.tasks.get(name)!;
  }

  ready(cards: FlowCard[]) {
    return cards.filter((card) => card.status === "backlog" && card.deps.every((id) => cards.some((item) => item.id === id && item.status === "selesai"))).sort((a, b) => a.priority.localeCompare(b.priority)).map(({ id }) => id);
  }
  private asked: SpecQuestion | null = null;
  private step = 0;
  private listeners: { changed: (e: { root: string; name: string }) => void; asked: (q: SpecQuestion) => void; done: (id: number) => void } | null = null;

  constructor(private root: string) {
    this.states.set("officehub", {
      name: "OfficeHub", description: "Aplikasi internal kantor: booking ruang, cuti, reimburse, import karyawan dari Excel.", stage: "interview",
      roles: ["Karyawan", "Manager", "HR", "Finance", "Admin fasilitas"], features: ["Booking ruang", "Cuti", "Reimburse", "Import Excel"], complexity: "menengah", stack: [],
      docs: ["PRD.md", "FEATURES.md", "REQUIREMENTS.md", "USER_FLOW.md", "BUSINESS_RULES.md", "DATABASE.md", "API.md", "ARCHITECTURE.md"].map((file) => ({ file, note: "" })).concat([{ file: "INTEGRATIONS.md", note: "karena import Excel" }, { file: "DECISIONS.md", note: "" }]),
      answers: [
        { question: "Booking ruang perlu approval admin fasilitas?", answer: "Ya", at: Date.now() - 300000 },
        { question: "Batas reimburse tanpa finance?", answer: "Rp 5 juta", at: Date.now() - 200000 },
        { question: "Cara login?", answer: "SSO Google Workspace", at: Date.now() - 100000 },
      ],
      session: "s1",
    });
    this.files.set("officehub", new Map());
    // A blueprint whose PRD and flows are approved: Review UI is next.
    this.states.set("daftar-tugas-harian", {
      name: "Daftar Tugas Harian", platform: "web-responsive", description: "Daftar tugas pribadi: tambah, tandai selesai, hapus, filter.", stage: "selesai",
      roles: ["Pengguna"], features: ["Tambah tugas", "Tandai selesai", "Hapus", "Filter"], complexity: "sederhana", stack: [],
      docs: [{ file: "PRD.md", note: "" }, { file: "USER_FLOW.md", note: "" }], answers: [], session: "s1",
    });
    this.files.set("daftar-tugas-harian", new Map([
      ["PRD.md", "# Daftar Tugas Harian\n\nPengguna mencatat tugas hari ini dan menandainya selesai.\n"],
      ["USER_FLOW.md", [
        "# Alur pengguna", "",
        "## Alur 1 · Tambah tugas", "| Langkah | Layar |", "|---|---|", "| Buka daftar | Daftar tugas |", "| Isi judul | Form tambah |", "| Judul kosong | Validasi |", "",
        "## Alur 2 · Tandai selesai", "| Langkah | Layar |", "|---|---|", "| Centang tugas | Daftar tugas |", "",
        "## Alur 3 · Hapus tugas", "| Langkah | Layar |", "|---|---|", "| Hapus | Konfirmasi hapus |", "",
        "## Alur 4 · Filter Semua/Aktif/Selesai", "| Langkah | Layar |", "|---|---|", "| Pilih filter | Daftar terfilter |", "| Tidak ada hasil | Keadaan kosong |", "",
      ].join("\n")],
    ]));
    // Two blueprints without a question on screen: one writing its documents (the agent busy),
    // one whose agent went quiet after asking (the page says it seems stopped).
    const ago = (min: number) => Date.now() - min * 60_000;
    this.states.set("kasir-kopi", {
      name: "Kasir Kopi", platform: "web-responsive", description: "Kasir kedai kopi: pesanan, pembayaran QRIS, laporan harian.", stage: "menulis",
      roles: ["Kasir", "Pemilik"], features: ["Pesanan", "Pembayaran QRIS", "Laporan harian", "Stok bahan"], complexity: "menengah", stack: ["Vite", "Rust", "SQLite"],
      docs: ["PRD.md", "FEATURES.md", "USER_FLOW.md", "BUSINESS_RULES.md", "DATABASE.md", "DECISIONS.md"].map((file) => ({ file, note: "" })),
      answers: [
        { question: "Pembayaran apa saja yang diterima?", answer: "Tunai dan QRIS", at: ago(30) },
        { question: "Stok bahan dikurangi otomatis per pesanan?", answer: "Ya, dari resep", at: ago(24) },
      ],
      session: "s1",
      events: [
        { kind: "start", at: ago(40), data: null },
        { kind: "plan", at: ago(37), data: { stage: "interview", docs: 6, roles: 2, features: 4 } },
        { kind: "ask", at: ago(33), data: { question: "Pembayaran apa saja yang diterima?", number: 1, total: 2 } },
        { kind: "answer", at: ago(30), data: { answer: "Tunai dan QRIS", number: 1 } },
        { kind: "ask", at: ago(27), data: { question: "Stok bahan dikurangi otomatis per pesanan?", number: 2, total: 2 } },
        { kind: "answer", at: ago(24), data: { answer: "Ya, dari resep", number: 2 } },
        { kind: "plan", at: ago(12), data: { stage: "menulis", stack: ["Vite", "Rust", "SQLite"] } },
      ],
    });
    this.files.set("kasir-kopi", new Map([["PRD.md", "# PRD — Kasir Kopi\n\n".padEnd(2400, ".")], ["FEATURES.md", "# Fitur\n\n".padEnd(1500, ".")], ["USER_FLOW.md", "# Alur\n\n".padEnd(3100, ".")]]));
    this.states.set("robot-studio", {
      name: "Robot Studio", platform: "desktop", description: "Alat uji robot: skenario, mock hardware, safety engine.", stage: "interview",
      roles: ["Developer robot", "QA"], features: ["Skenario uji", "Mock hardware", "Safety engine"], complexity: "rumit", stack: [],
      docs: [{ file: "PRD.md", note: "" }, { file: "ARCHITECTURE.md", note: "" }],
      answers: [{ question: "Robot dijalankan lewat ROS 2?", answer: "Ya, Humble", at: ago(22) }],
      session: "s3",
      events: [
        { kind: "start", at: ago(32), data: null },
        { kind: "plan", at: ago(29), data: { stage: "interview", docs: 2, roles: 2, features: 3 } },
        { kind: "ask", at: ago(25), data: { question: "Robot dijalankan lewat ROS 2?", number: 1, total: 8 } },
        { kind: "answer", at: ago(22), data: { answer: "Ya, Humble", number: 1 } },
        { kind: "ask", at: ago(20), data: { question: "Sensor apa yang dipasang?", number: 2, total: 8 } },
      ],
    });
    this.files.set("robot-studio", new Map());
    const approved = (): FlowReview => ({ status: "disetujui", mode: "pemilik", round: 1, reviewers: [], votes: [{ reviewer: "pemilik", agent: "", verdict: "setuju", notes: "", findings: [] }], history: [] });
    this.reviews.set("prd:Daftar Tugas Harian", approved());
    this.reviews.set("alur:Daftar Tugas Harian", approved());
    this.asked = { ...QUESTIONS[0], id: 1, root, at: Date.now() };
  }

  list = async (_root?: string) => [...this.states.entries()].map(([k, s]) => ({ name: s.name, stage: s.stage, docs: this.files.get(k)?.size ?? 0 }));

  open = async (_root: string, name: string): Promise<SpecOpened> => {
    const key = name.toLowerCase().replace(/\s+/g, "-");
    const state = this.states.get(key);
    if (!state) throw new Error(`blueprint "${name}" belum ada`);
    const files = [...(this.files.get(key) ?? new Map()).entries()].map(([file, text]) => ({ file, bytes: text.length, modified_ms: Date.now() }));
    return { state: structuredClone(state), files, dir: `docs/spec/${key}`, question: this.asked?.blueprint === key ? this.asked : null };
  };

  create = async (root: string, name: string, description: string, session: string, platform = "") => {
    const key = name.toLowerCase().replace(/\s+/g, "-");
    this.states.set(key, { name, platform, description, stage: "analisis", roles: [], features: [], complexity: "", stack: [], docs: [], answers: [], session });
    this.files.set(key, new Map());
    // The real text comes from domains/spec `kickoff`; the sample only needs one to send.
    return { ...(await this.open(root, name)), kickoff: `Buat blueprint proyek "${name}" dengan alat jarwo-terminal rencana_spec dan tanya_pengguna (blueprint "${name}"). Deskripsi dari pemilik: ${description.replace(/\s*\n\s*/g, " ")}.` };
  };

  remove = async (root: string, name: string) => {
    const key = name.toLowerCase().replace(/\s+/g, "-");
    if (!this.states.has(key)) throw new Error("Blueprint tidak ditemukan.");
    this.states.delete(key);
    this.files.delete(key);
    this.tasks.delete(name);
    for (const stage of ["prd", "alur", "ui"]) this.reviews.delete(`${stage}:${name}`);
    if (this.asked?.blueprint === key) { this.listeners?.done(this.asked.id); this.asked = null; }
    this.listeners?.changed({ root, name });
    return { archive: `docs/spec/.archive/${key}-sample` };
  };

  doc = async (_root: string, name: string, file: string) => {
    const text = this.files.get(name.toLowerCase().replace(/\s+/g, "-"))?.get(file);
    if (text === undefined) throw new Error(`${file} belum ditulis`);
    return text;
  };

  flowOpen = async (root: string, name: string): Promise<FlowOpened> => {
    const spec = await this.open(root, name);
    const read = (stage: ReviewStage): FlowReview => this.reviews.get(`${stage}:${name}`) ?? { status: samplePackages().length ? "disetujui" : "", mode: "", round: 0, reviewers: [], votes: [], history: [] };
    const prd = read("prd");
    const alur = read("alur");
    const ui = read("ui");
    const tasks = this.taskState(name);
    return {
      pipeline: structuredClone({ name, prd, alur, ui, ...tasks }),
      platform: spec.state.platform,
      question: spec.question,
      gates: {
        prd: spec.files.some(({ file }) => file === "PRD.md") ? null : "PRD.md belum ditulis.",
        alur: prd.status !== "disetujui" ? "Review PRD belum disetujui." : spec.files.some(({ file }) => file === "USER_FLOW.md") ? null : "USER_FLOW.md belum ditulis.",
        ui: alur.status === "disetujui" ? null : "Review alur belum disetujui.",
        issues: alur.status !== "disetujui" || !["disetujui", "dilewati"].includes(ui.status) ? "Selesaikan review PRD, alur, dan UI." : null,
      },
      diagrams: [],
      design: this.linkedDesigns.get(name) ?? name,
      designs: [],
      design_ready: this.linkedDesigns.has(name),
      issue_running: tasks.issue_session !== "" && !tasks.cards.length,
      ready: this.ready(tasks.cards),
      packages: samplePackages(),
      alone: sampleAlone(),
      holds: sampleHolds(),
      cast: sampleCast(tasks.cards),
      plan: samplePlan(tasks.cards),
      issue_metrics: tasks.cards.map(sampleMetric),
      test_runs: sampleTests(tasks.cards),
    };
  };

  flowReviewStart = async (root: string, name: string, stage: ReviewStage, agents: string[]) => {
    const { pipeline, gates } = await this.flowOpen(root, name);
    if (gates[stage]) throw new Error(gates[stage]);
    const previous = pipeline[stage];
    if (previous.status === "berjalan" || agents.length < 2) throw new Error("Review memerlukan putaran baru dan dua reviewer.");
    if (previous.votes.length) previous.history.push({ round: previous.round, mode: previous.mode, status: previous.status, votes: previous.votes });
    const review = { ...previous, status: "berjalan", mode: "ai", round: previous.round + 1, reviewers: agents.map((_, i) => `sample-review-${i}`), votes: [] } satisfies FlowReview;
    const key = `${stage}:${name}`;
    this.reviews.set(key, review);
    const round = review.round;
    agents.forEach((agent, i) => window.setTimeout(() => {
      const current = this.reviews.get(key);
      if (!current || current.round !== round || current.status !== "berjalan") return;
      current.votes.push({ reviewer: current.reviewers[i], agent, verdict: "setuju", notes: "Kriteria penerimaan dapat diuji.", findings: [] });
      if (current.votes.length === agents.length) current.status = "disetujui";
      this.flowChanged({ root, name });
    }, 800 * (i + 1)));
    return this.flowOpen(root, name);
  };

  flowReviewDecide = async (root: string, name: string, stage: ReviewStage, verdict: ReviewVerdict, notes: string) => {
    const { pipeline, gates } = await this.flowOpen(root, name);
    if (gates[stage]) throw new Error(gates[stage]);
    const review = pipeline[stage];
    review.round ||= 1;
    review.mode ||= "manusia";
    review.votes.push({ reviewer: "pemilik", agent: "", verdict, notes, findings: [] });
    review.status = { setuju: "disetujui", revisi: "revisi", tolak: "ditolak" }[verdict];
    review.revision_sent_to = "";
    review.revision_sent_at = 0;
    this.reviews.set(`${stage}:${name}`, review);
    return this.flowOpen(root, name);
  };

  flowRevise = async (root: string, name: string, stage: ReviewStage, session: string, notes: string) => {
    const opened = await this.flowOpen(root, name);
    const review = opened.pipeline[stage];
    if (!notes.trim() && !review.votes.some((vote) => ["revisi", "tolak"].includes(vote.verdict) && (vote.notes.trim() || vote.findings.length))) throw new Error("Tuliskan catatan revisi terlebih dahulu.");
    review.status = "revisi";
    review.revision_sent_to = session;
    review.revision_sent_at = Date.now();
    this.reviews.set(`${stage}:${name}`, review);
    return this.flowOpen(root, name);
  };

  flowReviewSkip = async (root: string, name: string) => {
    const opened = await this.flowOpen(root, name);
    if (opened.gates.ui) throw new Error(opened.gates.ui);
    this.reviews.set(`ui:${name}`, { ...opened.pipeline.ui, status: "dilewati" });
    return this.flowOpen(root, name);
  };

  flowLinkDesign = async (root: string, name: string, target: string) => {
    this.linkedDesigns.set(name, target);
    return this.flowOpen(root, name);
  };

  flowIssuesStart = async (root: string, name: string, agent: string) => {
    const tasks = this.taskState(name);
    tasks.issue_session = "sample-generator";
    tasks.settings.generator = agent;
    window.setTimeout(() => {
      tasks.cards = [
        { id: "ISS-001", title: "Siapkan skema data karyawan", priority: "P0", deps: [], body: "Tambahkan migrasi untuk data karyawan.", criteria: ["Migrasi dapat dijalankan ulang."], labels: ["db"], estimate: "3 jam", status: "backlog", session: "", notes: [] },
        { id: "ISS-002", title: "API pengajuan cuti dan validasi saldo", priority: "P1", deps: ["ISS-001"], body: "Simpan pengajuan setelah saldo dan tanggal lolos validasi.", criteria: ["Saldo kurang menghasilkan pesan kesalahan."], labels: ["backend"], estimate: "4 jam", status: "backlog", session: "", notes: [] },
        { id: "ISS-003", title: "Form pengajuan cuti", priority: "P2", deps: ["ISS-002"], body: "Tampilkan formulir cuti dan pesan validasi.", criteria: ["Pengajuan valid muncul di riwayat cuti."], labels: ["frontend"], estimate: "4 jam", status: "backlog", session: "", notes: [] },
      ];
      this.issuesWritten(root, name);
      this.flowChanged({ root, name });
    }, 1100);
    return this.flowOpen(root, name);
  };

  flowCardAdd = async (root: string, name: string, issue: NewFlowCard) => {
    const { cards } = this.taskState(name);
    const id = `ISS-${String(cards.length + 1).padStart(3, "0")}`;
    cards.push({ id, title: issue.judul, body: issue.deskripsi, criteria: issue.kriteria, priority: issue.prioritas, deps: issue.tergantung, labels: [], estimate: issue.perkiraan ?? "", status: "backlog", session: "", notes: [] });
    return this.flowOpen(root, name);
  };

  flowSettingsSave = async (root: string, name: string, settings: FlowSettings) => {
    this.taskState(name).settings = structuredClone(settings);
    return this.flowOpen(root, name);
  };

  answer = async (id: number, answer: string) => {
    const q = this.asked;
    if (!q || q.id !== id) throw new Error("pertanyaan ini sudah tidak menunggu");
    const s = this.states.get(q.blueprint)!;
    s.answers.push({ question: q.question, answer, at: Date.now() });
    // A style question's answer: the agent's looks, or the ones the owner picked instead.
    if (q.styles?.length) s.style = answer.startsWith("Gaya desain:") ? answer.slice(12).split("+").map((w) => w.replace("(utama)", "").trim()) : q.styles;
    this.asked = null;
    this.listeners?.done(id);
    this.step += 1;
    window.setTimeout(() => {
      const next = QUESTIONS[this.step];
      if (next) {
        this.asked = { ...next, id: id + 1, root: this.root, at: Date.now() };
        this.listeners?.asked(this.asked);
      } else {
        s.stage = "selesai";
        const files = this.files.get(q.blueprint)!;
        files.set("PRD.md", PRD);
        files.set("USER_FLOW.md", FLOW);
        for (const d of s.docs) if (!files.has(d.file)) files.set(d.file, `# ${d.file.replace(".md", "")} — OfficeHub\n\nDitulis agen.\n`);
      }
      this.listeners?.changed({ root: this.root, name: s.name });
    }, 900);
  };

  on = (changed: (e: { root: string; name: string }) => void, asked: (q: SpecQuestion) => void, done: (id: number) => void) => {
    this.listeners = { changed, asked, done };
  };
}
