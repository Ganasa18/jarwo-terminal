// The pipeline's pages and the words for its statuses (no DOM, no state).
import type { ReviewStage } from "@shared/api/types";

/** The three review gates, in order. */
export const stages = {
  prd: { label: "Review PRD", document: "PRD.md", approve: "Setujui PRD" },
  alur: { label: "Review alur", document: "USER_FLOW.md", approve: "Setujui alur" },
  ui: { label: "Review UI", document: "", approve: "Setujui UI" },
} as const;

export type WorkPage = "issues" | "tasks" | "workflow";
export type Page = "spec" | ReviewStage | WorkPage;
export const reviewStages: ReviewStage[] = ["prd", "alur", "ui"];
export const isStage = (page: Page): page is ReviewStage => reviewStages.includes(page as ReviewStage);
export const reviewComplete = (status: string): boolean => status === "disetujui" || status === "dilewati";

/** What comes after approving a gate. */
export const nextAfterApproval: Record<ReviewStage, Page> = { prd: "alur", alur: "ui", ui: "issues" };

export const statusText: Record<string, string> = {
  berjalan: "Menunggu suara", disetujui: "Disetujui", revisi: "Perlu revisi", ditolak: "Ditolak", seri: "Seri", setuju: "Setuju", tolak: "Tolak", dilewati: "Dilewati",
};

/** Two spellings of one workspace path (`\\?\C:\…` and `C:/…`) compare equal. */
export const samePath = (a: string, b: string) => {
  const normalized = (path: string) => path.replace(/^\\\\\?\\/, "").replaceAll("\\", "/").toLowerCase();
  return normalized(a) === normalized(b);
};
