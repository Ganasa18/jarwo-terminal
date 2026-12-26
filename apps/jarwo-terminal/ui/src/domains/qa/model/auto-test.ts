// An automatic web test in words: what each worker does now, why a scenario
// did not run, how it ended. No DOM. The engine's own sentences come from the
// backend (domains/qa/auto); shared/i18n/en/qa-auto.ts has their English.
import type { FeatureTest, FeatureTestAction } from "@shared/api/feature-test-types";
import type { StepRow } from "./feature-test";

const DOING: Record<FeatureTestAction["aksi"], string> = {
  klik: 'menekan "{0}"', isi: 'mengisi "{0}"', pilih: 'memilih di "{0}"', centang: 'mencentang "{0}"',
  gulir: "menggulir", kembali: "kembali ke halaman sebelumnya", tunggu: "menunggu halaman",
  periksa: "memeriksa hasilnya",
};

export function doing(act: FeatureTestAction): string {
  // "Phone number *": the star says it is required, not its name.
  return DOING[act.aksi].replace("{0}", () => (act.di?.name ?? "").replace(/\s*\*$/, ""));
}

/** The engine's verdict in front of a step's detail ("BLOCKED: …"), taken apart. */
function verdict(row: StepRow): StepRow {
  const [, word, rest] = /^(FAIL|BLOCKED|INCONCLUSIVE|TIMEOUT|CANCELLED): ([\s\S]*)$/.exec(row.detail) ?? [];
  if (!word) return row;
  const needs = /^butuh "(.*)" lulus dulu$/.exec(rest);
  if (word === "CANCELLED") return { ...row, kind: "wait", at: null, notes: ["dihentikan"] };
  if (needs) return { ...row, kind: "wait", at: null, notes: [`tidak dijalankan: butuh ${needs[1]} lulus`] };
  const said = { BLOCKED: "terhalang", INCONCLUSIVE: "tidak pasti", TIMEOUT: "waktu habis" }[word];
  // "Title of the check: what was seen": the title is on the defect.
  const seen = rest.replace(word === "FAIL" ? /^.*?: (?=\S)/ : /^tidak bisa dibuktikan: .*?: (?=\S)/, "");
  return { ...row, notes: said ? (word === "TIMEOUT" ? [said] : [said, seen]) : [seen] };
}

/** The rows of a run with what its workers say of themselves. */
export function autoRows(run: FeatureTest, rows: StepRow[]): StepRow[] {
  const auto = run.auto;
  if (!auto) return rows;
  return rows.map((row) => {
    if (row.kind === "ok") return row;
    if (row.kind === "bad") return verdict(row);
    const worker = run.state === "berjalan" ? auto.workers[row.name] : undefined;
    if (worker?.status === "berjalan" && worker.apa) {
      const notes = [doing(worker.apa), `langkah ${worker.langkah}`];
      return { ...row, kind: "now", notes: worker.oleh === "jev" ? [...notes, "pilihan Jev"] : notes };
    }
    const before = run.state === "berjalan" ? auto.needs[row.name]?.find((n) => run.waiting.includes(n)) : undefined;
    return { ...row, kind: "wait", notes: before ? [`menunggu ${before}`] : [] };
  });
}

export interface Screen {
  worker: number;
  /** The scenario. */
  name: string;
  step: number;
  file: string;
  stamp: number;
}

/** What each worker sees now, when at least `least` are at it; else none. */
export function screens(run: FeatureTest, least = 2): Screen[] {
  if (run.state !== "berjalan" || !run.auto) return [];
  const all = Object.entries(run.auto.workers)
    .filter(([, w]) => w.status === "berjalan" && w.gambar)
    .sort(([, a], [, b]) => (a.pekerja ?? 0) - (b.pekerja ?? 0))
    .flatMap(([name, w]): Screen[] => {
      const picture = run.pictures.find((p) => p.file === w.gambar);
      return picture ? [{ worker: w.pekerja ?? 0, name, step: w.langkah ?? 0, file: picture.file, stamp: picture.stamp }] : [];
    });
  return all.length >= least ? all : [];
}

/** Between two scenarios a worker has no picture for a moment: its last one stays this long. */
const GAP = 4_000;

/**
 * The screens to draw, given those drawn before (empty: none yet). A run once
 * shown side by side stays so until it ends, and a worker keeps its place.
 */
export function hold(before: Held[], run: FeatureTest, now: number): Held[] {
  const live = screens(run, before.length ? 1 : 2).map((s) => ({ ...s, seen: now }));
  if (run.state !== "berjalan") return [];
  const gone = before.filter((b) => now - b.seen < GAP && !live.some((s) => s.worker === b.worker));
  return [...live, ...gone].sort((a, b) => a.worker - b.worker);
}

export interface Held extends Screen {
  seen: number;
}

/** 0.00023 → "$0,00023"; nothing after the last digit that says something. */
export function dollars(cost: number, lang: string): string {
  return `$${cost.toLocaleString(lang, { maximumSignificantDigits: 2, maximumFractionDigits: 6 })}`;
}
