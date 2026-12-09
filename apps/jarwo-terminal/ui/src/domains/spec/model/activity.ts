// What the Spec page says about the writer agent (no DOM): what it is doing
// now, whether it seems stuck, and the blueprint's steps so far, from
// spec.json's events, the documents written and the agent's session.
import type { SpecEvent, SpecOpened } from "@shared/api/types";
import { STEPS } from "./steps";

/** No step and no terminal output for this long: the agent seems stopped. */
export const STALL_MS = 5 * 60_000;

/** The agent's session as the page needs it. */
export interface Writer {
  alive: boolean;
  last_ms: number;
  state?: string;
  detail?: string;
}

export type NowTone = "busy" | "stalled" | "ask" | "off";

export interface NowStatus {
  tone: NowTone;
  /** What the agent is doing, in a few words. */
  title: string;
  /** A line under it: its current step, or what to do. */
  detail: string;
  /** How far the stage is, 0..1, when it can be counted. */
  progress: number | null;
  /** When the blueprint last moved (a step or a document), 0 when never. */
  lastStep: number;
  /** The last terminal output of its session, 0 when unknown. */
  terminal: number;
}

/** A piece of a line: the app's words are translated, the agent's and owner's (raw) are not. */
export interface Piece {
  text: string;
  raw?: boolean;
}

export interface Step {
  at: number;
  kind: string;
  title: string;
  detail: Piece[];
  tone: "" | "ok" | "warn";
}

/** Session details that say nothing about the step itself. */
const GENERIC = new Set(["", "ada output", "tidak ada output", "no output", "menunggu input", "berpikir…", "siap"]);

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const events = (spec: SpecOpened): SpecEvent[] => spec.state.events ?? [];

/** Planned documents already written, and how many are planned. */
export function docCount(spec: SpecOpened): { written: number; planned: number } {
  const files = new Set(spec.files.map((f) => f.file));
  const planned = spec.state.docs.length;
  return { written: planned ? spec.state.docs.filter((d) => files.has(d.file)).length : files.size, planned };
}

/** The interview's size as the agent last said it ("question 2 of 8"). */
export function interviewTotal(spec: SpecOpened): number | null {
  const asks = events(spec).filter((e) => e.kind === "ask");
  return num(asks[asks.length - 1]?.data?.total);
}

/** When the blueprint last moved: a step, an answer or a document. */
export function lastStepAt(spec: SpecOpened): number {
  return Math.max(0, ...events(spec).map((e) => e.at), ...spec.state.answers.map((a) => a.at), ...spec.files.map((f) => f.modified_ms));
}

export function nowStatus(spec: SpecOpened, who: Writer | undefined, now: number): NowStatus {
  const s = spec.state;
  const lastStep = lastStepAt(spec);
  const terminal = who?.last_ms ?? 0;
  const base = { lastStep, terminal, progress: null };
  if (!who?.alive) {
    return { ...base, tone: "off", title: "Sesi agen tidak berjalan", detail: "Buka sesi agen untuk memeriksa atau melanjutkan pekerjaan blueprint." };
  }
  if (who.state === "ask") {
    return { ...base, tone: "ask", title: "Agen menunggu izin di terminalnya", detail: who.detail && !GENERIC.has(who.detail) ? who.detail : "Buka sesinya untuk mengizinkan atau menolak." };
  }
  const answered = s.answers.length;
  const total = interviewTotal(spec);
  const { written, planned } = docCount(spec);
  let title = "Menganalisis deskripsi";
  let progress: number | null = null;
  if (s.stage === "interview") {
    title = total ? `Menyiapkan pertanyaan ${answered + 1} dari sekitar ${total}` : `Menyiapkan pertanyaan ${answered + 1}`;
    progress = total ? Math.min(1, answered / total) : null;
  } else if (s.stage === "stack") {
    title = "Memilih stack";
  } else if (s.stage === "menulis") {
    title = planned ? `Menulis dokumen ${written} dari ${planned}` : "Menulis dokumen";
    progress = planned ? written / planned : null;
  }
  if (now - Math.max(lastStep, terminal) > STALL_MS) {
    const last = events(spec).at(-1);
    const lostQuestion = last?.kind === "ask";
    return {
      ...base,
      tone: "stalled",
      title: "Agen sepertinya berhenti",
      detail: lostQuestion
        ? "Langkah terakhirnya mengirim pertanyaan, tapi tidak ada yang menunggu jawaban di Spec. Buka sesinya untuk memeriksa, atau minta agen melanjutkan."
        : "Tidak ada langkah baru dan tidak ada output terminal. Buka sesinya untuk memeriksa, atau minta agen melanjutkan.",
      progress,
    };
  }
  const doing = who.detail && !GENERIC.has(who.detail) ? who.detail : "";
  return { ...base, tone: "busy", title, detail: doing || "Bekerja di terminalnya. Langkah berikutnya muncul di sini.", progress };
}

/** The line sent to a stalled agent: where it was and how to go on. */
export function continueText(spec: SpecOpened): string {
  const { name, stage } = spec.state;
  return `Lanjutkan blueprint "${name}" (tahap ${stage}): kalau ada yang belum jelas, tanya lewat tanya_pengguna; laporkan kemajuan lewat rencana_spec.`;
}

const stageLabel = (stage: string) => STEPS.find(([k]) => k === stage)?.[1] ?? stage;
/** A file size for a row: "840 B", "1.3 KB". */
export const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);

function fromEvent(e: SpecEvent): Step | null {
  const d = e.data ?? {};
  const n = num(d.number);
  switch (e.kind) {
    case "start":
      return { at: e.at, kind: e.kind, title: "Blueprint dimulai", detail: [], tone: "" };
    case "plan": {
      const pieces: Piece[] = [];
      if (typeof d.stage === "string") pieces.push({ text: stageLabel(d.stage) });
      if (num(d.docs)) pieces.push({ text: `${d.docs} dokumen` });
      if (num(d.roles)) pieces.push({ text: `${d.roles} peran` });
      if (num(d.features)) pieces.push({ text: `${d.features} fitur` });
      if (Array.isArray(d.stack)) pieces.push({ text: d.stack.join(", "), raw: true });
      return { at: e.at, kind: e.kind, title: typeof d.stage === "string" ? "Tahap baru" : "Rencana diperbarui", detail: pieces, tone: "" };
    }
    case "ask":
      return { at: e.at, kind: e.kind, title: n ? `Pertanyaan ${n} dikirim` : "Pertanyaan dikirim", detail: [{ text: String(d.question ?? ""), raw: true }], tone: "" };
    case "answer":
      return { at: e.at, kind: e.kind, title: n ? `Kamu menjawab pertanyaan ${n}` : "Kamu menjawab", detail: [{ text: String(d.answer ?? ""), raw: true }], tone: "" };
    case "timeout":
      return { at: e.at, kind: e.kind, title: "Pertanyaan tidak dijawab dalam 30 menit", detail: [], tone: "warn" };
    default:
      return null;
  }
}

/** The blueprint's steps, newest first. A blueprint from before events shows its answers. */
export function activity(spec: SpecOpened, limit = 12): Step[] {
  const list = events(spec);
  const steps: Step[] = list.map(fromEvent).filter((x): x is Step => x !== null);
  if (!list.some((e) => e.kind === "answer")) {
    spec.state.answers.forEach((a, i) => steps.push({ at: a.at, kind: "answer", title: `Kamu menjawab pertanyaan ${i + 1}`, detail: [{ text: a.answer, raw: true }], tone: "" }));
  }
  for (const f of spec.files) {
    steps.push({ at: f.modified_ms, kind: "doc", title: `${f.file} ditulis`, detail: [{ text: size(f.bytes) }], tone: "ok" });
  }
  return steps.sort((a, b) => b.at - a.at).slice(0, limit);
}
