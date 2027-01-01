// The three ways agents run issues and what each sets (the same as
// domains/pipeline/orchestration.rs preset()). No DOM, no state.
import type { Orchestration, OrchestrationMode, OrchestrationModels, OrchestrationQa } from "@shared/api/types";

export interface ModeInfo {
  key: OrchestrationMode;
  name: string;
  /** What the owner still does. */
  you: string;
  /** What runs by itself. */
  auto: string;
}

export const MODES: ModeInfo[] = [
  { key: "manual", name: "Manual", you: "Pindah kartu, setujui Review", auto: "Agen jalan saat kartu dipindah" },
  { key: "semi", name: "Semi-otomatis", you: "Hanya menyetujui Review", auto: "Antrean jalan sendiri, agen lapor ke Review" },
  { key: "dark", name: "Dark factory", you: "Hanya menangani pengecualian", auto: "AI reviewer menyetujui, gagal kembali ke agen" },
];

/** Each queue runs this many at once until the owner raises it (orchestration.rs QUEUE_DEFAULT). */
export const QUEUE_DEFAULT = 3;
/** QA VMs at once until the owner raises it (orchestration.rs QA_VMS_DEFAULT). */
export const QA_VMS_DEFAULT = 1;
/** The most one queue may run (model.rs MAX_PARALLEL). */
export const QUEUE_MAX = 8;

export const DEFAULT_QA: OrchestrationQa = {
  enabled: false, agent: "", route: "auto", parallel: QA_VMS_DEFAULT, ram_gb: 4, cpus: 2, disk_gb: 10, screen: "1280x800",
  app_url: "http://host.docker.internal:3000", max_fails: 2, keep_days: 14,
};

/** Model per tugas before the owner makes a config (orchestration.rs Models::default). */
export const DEFAULT_MODELS: OrchestrationModels = { configs: [], jev: true, fallback: "", escalate: true, review_level: "" };

export const DEFAULT_ORCHESTRATION: Orchestration = {
  mode: "semi", executor: "", reviewer: "", parallel: QUEUE_DEFAULT, review_parallel: QUEUE_DEFAULT, max_sessions: 8, qa: DEFAULT_QA, labels: [], auto_start: true, after_done: "review", on_blocked: "stop",
  branch_per_issue: true, package_max: 4, final_check: true, tests_required: true, quota_pause: 85, stop_after_blocked: 3, notify: true, reviewers: {}, generator: "", models: DEFAULT_MODELS,
  memory: true,
};

/** A mode's own choices over `s` (its agents stay). */
export function preset(mode: OrchestrationMode, s: Orchestration): Orchestration {
  const choices: Record<OrchestrationMode, Pick<Orchestration, "auto_start" | "after_done" | "on_blocked">> = {
    manual: { auto_start: false, after_done: "review", on_blocked: "stop" },
    semi: { auto_start: true, after_done: "review", on_blocked: "stop" },
    dark: { auto_start: true, after_done: "ai", on_blocked: "retry" },
  };
  return { ...s, mode, ...choices[mode] };
}

/** The advanced rows, each with what it is set to now. */
export type AdvancedKey = "start" | "after" | "blocked" | "workspace" | "safety";
export function advancedRows(s: Orchestration, gate = false): [AdvancedKey, string, string][] {
  return [
    ["start", "Kapan agen jalan", s.auto_start ? "otomatis setelah issue dibuat" : "saat kamu menekan Mulai"],
    ["after", "Setelah agen melapor", s.after_done === "ai" ? "AI review" : s.after_done === "selesai" ? "langsung Selesai" : "masuk Review"],
    ["blocked", "Kalau terblokir", s.on_blocked === "retry" ? "coba ulang sekali" : "berhenti, beri tahu aku"],
    ["workspace", "Workspace kerja", [s.branch_per_issue ? "branch per issue" : "", gate ? "tes oleh Jarwo" : s.tests_required ? "tes wajib" : ""].filter(Boolean).join(" · ") || "tanpa aturan"],
    ["safety", "Rem pengaman", s.quota_pause ? `jeda di kuota ${s.quota_pause}%` : "tanpa jeda kuota"],
  ];
}

/** The card's way, as the flow strip shows it. */
export function flowSteps(s: Orchestration): { text: string; who: "agent" | "you" | "ai" | "" }[] {
  const tail: { text: string; who: "agent" | "you" | "ai" | "" }[] = s.after_done === "ai"
    ? [{ text: "AI review", who: "ai" }, { text: "Selesai", who: "" }]
    : s.after_done === "selesai" ? [{ text: "Selesai", who: "" }] : [{ text: "Review · kamu", who: "you" }, { text: "Selesai", who: "" }];
  // QA sits between passing review and Selesai, for the cards that need it.
  if (s.qa?.enabled) tail.splice(tail.length - 1, 0, { text: "QA · agen di VM", who: "ai" });
  return [{ text: "Backlog", who: "" }, { text: "Dikerjakan · agen", who: "agent" }, ...tail];
}

export function flowNote(s: Orchestration): string[] {
  const qa = s.qa?.enabled ? ["Lulus review: yang mengubah tampilan app dites dulu di VM QA, sisanya langsung Selesai."] : [];
  return [flowNoteBase(s), ...qa];
}

function flowNoteBase(s: Orchestration): string {
  if (s.after_done === "ai") return "Gagal review: temuan dikirim balik ke agen, paling banyak 2 putaran. Masih gagal atau terblokir dua kali: kartu menunggu kamu.";
  if (s.after_done === "selesai") return "Kartu selesai begitu agen melapor; tidak ada yang memeriksa hasilnya.";
  return s.auto_start
    ? "Orkestrator mulai sendiri setelah issue dibuat. Kartu yang bergantung jalan begitu kamu menyetujui Review."
    : "Agen mulai saat kamu memindah kartu ke Dikerjakan. Kartu yang bergantung jalan begitu kamu menyetujui Review.";
}
