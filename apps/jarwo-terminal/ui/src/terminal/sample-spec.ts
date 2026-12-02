// Sample data for Spec (outside Buddy): one blueprint in its interview with
// a question waiting, one finished with its documents. Answering moves the
// interview on, as an agent would, and the last answer "writes" the rest.
import type { SpecOpened, SpecQuestion, SpecState } from "./model";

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
];

export class SampleSpec {
  private states = new Map<string, SpecState>();
  private files = new Map<string, Map<string, string>>();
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

  create = async (root: string, name: string, description: string, session: string) => {
    const key = name.toLowerCase().replace(/\s+/g, "-");
    this.states.set(key, { name, description, stage: "analisis", roles: [], features: [], complexity: "", stack: [], docs: [], answers: [], session });
    this.files.set(key, new Map());
    return this.open(root, name);
  };

  doc = async (_root: string, name: string, file: string) => {
    const text = this.files.get(name.toLowerCase().replace(/\s+/g, "-"))?.get(file);
    if (text === undefined) throw new Error(`${file} belum ditulis`);
    return text;
  };

  answer = async (id: number, answer: string) => {
    const q = this.asked;
    if (!q || q.id !== id) throw new Error("pertanyaan ini sudah tidak menunggu");
    const s = this.states.get(q.blueprint)!;
    s.answers.push({ question: q.question, answer, at: Date.now() });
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
