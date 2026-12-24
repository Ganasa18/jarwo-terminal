// The browser preview's feature tests (dev/sample-backend.ts): one that runs,
// one with pictures that failed, a unit test run. The pictures are drawn here.
import type { FeatureTest, FeatureTestFile } from "@shared/api/feature-test-types";

const STEPS = ["Halaman cuti terbuka", "Cuti sakit tersimpan", "Tanggal terbalik ditolak"];
const base = { manual: false, commit: "edf561d", branch: "feat/cuti", dirty: false, code: 0, failed: 0, waiting: [], video: null, log: true, line: "", output: [] };
const run = { ...base, title: "Form cuti", command: "npx tsx scripts/uji-cuti.mts" };
const MIN = 60_000;

function drawn(text: string): string {
  const c = document.createElement("canvas");
  [c.width, c.height] = [960, 600];
  const g = c.getContext("2d")!;
  g.fillStyle = "#17171b";
  g.fillRect(0, 0, 960, 600);
  g.fillStyle = "#e6e6ea";
  g.font = "28px sans-serif";
  g.fillText(text, 40, 70);
  return c.toDataURL("image/png").split(",")[1];
}

export class SampleFeatureTests {
  private runs: FeatureTest[] = [
    {
      ...run, id: "u3", state: "berjalan", started: Date.now() - 34_000, ended: null, code: null, passed: 1, line: "mengisi tanggal",
      steps: [{ name: STEPS[0], ok: true, at: 12_000 }], waiting: STEPS.slice(1), pictures: [{ file: "01-halaman-cuti.png", at: 12_000, stamp: 1 }],
    },
    {
      ...run, id: "u2", state: "gagal", started: Date.now() - 60 * MIN, ended: Date.now() - 59 * MIN, code: 1, passed: 2, failed: 1,
      steps: STEPS.map((name, i) => ({ name, ok: i < 2, at: 12_000 * (i + 1), detail: i < 2 ? "" : "Form diterima, cuti tersimpan -1 hari" })),
      pictures: STEPS.map((s, i) => ({ file: `0${i + 1}-${s.toLowerCase().replace(/ /g, "-")}.png`, at: 12_000 * (i + 1), stamp: i })),
    },
    {
      ...base, id: "u1", title: "Tes unit", state: "lulus", command: "npm test", started: Date.now() - 121 * MIN, ended: Date.now() - 120 * MIN, passed: 246,
      steps: Array.from({ length: 60 }, (_, i) => ({ name: `tes ${187 + i}`, ok: true, at: 400 * i })), pictures: [], output: ["ℹ tests 246", "ℹ pass 246", "ℹ fail 0"],
    },
  ];

  featureTests = async (_root: string): Promise<FeatureTest[]> => structuredClone(this.runs);
  featureTestFile = async (_root: string, _id: string, file: string, _offset: number): Promise<FeatureTestFile> => {
    const data = drawn(file);
    return { data, mime: "image/png", size: atob(data).length };
  };
  featureTestStop = async (_root: string, id: string): Promise<void> => {
    this.runs = this.runs.map((r) => (r.id === id ? { ...r, state: "dihentikan", ended: Date.now() } : r));
  };
  featureTestAgain = async (_root: string, id: string, _command: string): Promise<{ id: string }> => {
    const old = this.runs.find((r) => r.id === id)!;
    const next: FeatureTest = { ...old, id: `u${Date.now()}`, state: "berjalan", started: Date.now(), ended: null, code: null, passed: 0, failed: 0, steps: [], waiting: STEPS, pictures: [], output: [] };
    this.runs = [next, ...this.runs];
    return { id: next.id };
  };
}
