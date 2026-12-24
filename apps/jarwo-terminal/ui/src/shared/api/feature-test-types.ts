// Uji fitur: a feature test an agent ran on this PC, with its proof
// (backend: domains/qa/feature.rs).

/** kurang: it ended well, but not every planned check was reported; terputus: it went silent. */
export type FeatureTestState = "menunggu" | "berjalan" | "lulus" | "gagal" | "kurang" | "dihentikan" | "terputus";

export interface FeatureTestStep {
  name: string;
  ok: boolean;
  detail?: string;
  /** Milliseconds since the run began. */
  at: number;
}

export interface FeatureTestPicture {
  file: string;
  at: number;
  /** When the file was written: a picture saved again is another picture. */
  stamp: number;
}

export interface FeatureTest {
  id: string;
  title: string;
  state: FeatureTestState;
  /** What ran; "" for a test done by hand. */
  command: string;
  manual: boolean;
  commit: string;
  branch: string;
  /** Files were changed and not committed. */
  dirty: boolean;
  started: number;
  ended: number | null;
  code: number | null;
  passed: number;
  failed: number;
  /** Every failure and the last that passed (60 at most). */
  steps: FeatureTestStep[];
  /** Planned checks not reported yet. */
  waiting: string[];
  pictures: FeatureTestPicture[];
  /** ended: when a video of the test's own stopped, since the run began; null: it starts with the run. */
  video: { file: string; ended: number | null } | null;
  log: boolean;
  /** The last line printed, while it runs. */
  line: string;
  /** The last lines printed, when there is no picture. */
  output: string[];
}

export interface FeatureTestFile {
  size: number;
  mime: string;
  /** Base64, 2 MB at most from the offset asked for. */
  data: string;
}
