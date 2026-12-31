// The words for what got stuck (domains/pipeline/stuck.rs keeps codes). No DOM.
import type { StuckEvent } from "@shared/api/package-types";

const CAUSES: Record<string, string> = {
  usage_limit: "Batas pemakaian agen",
  needs_owner: "Menunggu keputusanmu",
  file_conflict: "Bentrok file",
  silent: "Agen diam",
  silent_with_open_task: "Perintah latar belakang tidak selesai",
  agent_ended: "Agen berhenti tanpa laporan",
  service_down: "Layanan agen terganggu",
  incomplete_report: "Laporan agen tidak lengkap",
  app_closed: "Jarwo ditutup",
};

const DID: Record<string, string> = {
  again: "Dijalankan lagi",
  owner: "Kamu memutuskan di PC",
  owner_phone: "Kamu memutuskan dari HP",
  merged: "Digabung oleh pekerja",
  completed: "Diminta melengkapi",
  blocked: "Diserahkan kepadamu",
  paused: "Kamu menjeda eksekusi",
  quota_back: "Kuota pulih",
};

/** Why the agent before stopped, for "Pindah dari … karena …". */
export function movedBecause(cause: string): string {
  if (cause === "usage_limit") return "karena batas pemakaian.";
  if (cause.startsWith("silent")) return "karena agennya diam.";
  if (cause === "service_down") return "karena layanannya terganggu.";
  return "karena agennya berhenti.";
}

export const causeText = (cause: string): string => CAUSES[cause] ?? cause;

const file = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** One event's cause, with the file or the agent it is about. */
export function eventText(e: StuckEvent, agent: string): string {
  if (e.cause === "file_conflict" && e.rule) {
    const files = e.rule.split(", ").map(file);
    return files.length > 2 ? `Bentrok di ${files.length} file` : `Bentrok di ${files.join(", ")}`;
  }
  if (e.cause === "usage_limit" && agent) return `Batas pemakaian ${agent}`;
  return causeText(e.cause);
}

export function didText(e: StuckEvent, to: string): string {
  if (!e.until) return "Masih berlangsung";
  return e.did === "moved" ? `Pindah ke ${to}` : DID[e.did] ?? e.did;
}

/** The events as they are in the log file, one per line. */
export const asLines = (events: StuckEvent[]): string => events.map((e) => JSON.stringify(e)).join("\n");
