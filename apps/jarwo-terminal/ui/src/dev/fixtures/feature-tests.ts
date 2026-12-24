// The browser preview's feature tests (dev/sample-backend.ts): one that runs,
// one with pictures that failed, a unit test run, an automatic web test with a
// defect. The pictures are drawn here.
import type { FeatureTest, FeatureTestAuto, FeatureTestFile } from "@shared/api/feature-test-types";

const STEPS = ["Halaman cuti terbuka", "Cuti sakit tersimpan", "Tanggal terbalik ditolak"];
const base = { manual: false, commit: "edf561d", branch: "feat/cuti", dirty: false, code: 0, failed: 0, waiting: [], video: null, log: true, line: "", output: [] };
const run = { ...base, title: "Form cuti", command: "npx tsx scripts/uji-cuti.mts" };
const MIN = 60_000;
const WEB = ["Kolom wajib ditolak bila kosong", "Buat merchant", "Tampilan HP", "Telepon ganda ditolak", "Cari merchant", "Hapus merchant"];
const NEEDS = { [WEB[3]]: [WEB[1]], [WEB[4]]: [WEB[3]] };
const web = { ...base, title: "Pendaftaran merchant", command: "jarwo-terminal.exe uji-otomatis plan.json" };
const auto: FeatureTestAuto = { app: "127.0.0.1:8790", version: "uji-1", paused: false, asked: 1, cost: 0.0000253, workers: {}, needs: NEEDS, defects: [], report: false };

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
      ...web, id: "u5", state: "berjalan", started: Date.now() - 37_000, ended: null, code: null, passed: 1,
      steps: [{ name: WEB[0], ok: true, at: 9_000 }], waiting: WEB.slice(1), pictures: [{ file: "12-buat-merchant.png", at: 30_000, stamp: 1 }, { file: "13-tampilan-hp.png", at: 31_000, stamp: 2 }, { file: "14-cari-merchant.png", at: 32_000, stamp: 3 }, { file: "15-hapus-merchant.png", at: 33_000, stamp: 4 }],
      auto: { ...auto, needs: { [WEB[3]]: [WEB[1]] }, workers: {
        [WEB[1]]: { status: "berjalan", pekerja: 1, gambar: "12-buat-merchant.png", langkah: 8, apa: { aksi: "isi", di: { role: "input", name: "Phone number *" } }, oleh: "aturan" },
        [WEB[2]]: { status: "berjalan", pekerja: 2, gambar: "13-tampilan-hp.png", langkah: 3, apa: { aksi: "klik", di: { role: "button", name: "Sign in" } }, oleh: "jev" },
        [WEB[4]]: { status: "berjalan", pekerja: 3, gambar: "14-cari-merchant.png", langkah: 5, apa: { aksi: "isi", di: { role: "input search", name: "Search merchants" } }, oleh: "aturan" },
        [WEB[5]]: { status: "berjalan", pekerja: 4, gambar: "15-hapus-merchant.png", langkah: 4, apa: { aksi: "klik", di: { role: "button", name: "Delete" } }, oleh: "aturan" },
      } },
    },
    {
      ...web, id: "u4", state: "gagal", started: Date.now() - 12 * MIN, ended: Date.now() - 11 * MIN, code: 1, passed: 2, failed: 3,
      steps: [
        { name: WEB[2], ok: true, at: 6_000 }, { name: WEB[0], ok: true, at: 9_000 },
        { name: WEB[1], ok: false, at: 23_000, detail: "FAIL: Tersimpan tepat satu di server: 0 data tersimpan, seharusnya 1" },
        { name: WEB[3], ok: false, at: 23_000, detail: `BLOCKED: butuh "${WEB[1]}" lulus dulu` }, { name: WEB[4], ok: false, at: 23_000, detail: `BLOCKED: butuh "${WEB[3]}" lulus dulu` },
      ],
      pictures: [{ file: "20-merchant-created.png", at: 23_000, stamp: 1 }],
      auto: { ...auto, report: true, defects: [{ title: "Tersimpan tepat satu di server", severity: "tinggi", expected: "/api/merchants menyimpan tepat 1 data", seen: "0 data tersimpan, seharusnya 1", again: true, scenarios: [WEB[1]] }] },
    },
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
  featureTestPause = async (_root: string, id: string, held: boolean): Promise<void> => {
    this.runs = this.runs.map((r) => (r.id === id && r.auto ? { ...r, auto: { ...r.auto, paused: held } } : r));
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
