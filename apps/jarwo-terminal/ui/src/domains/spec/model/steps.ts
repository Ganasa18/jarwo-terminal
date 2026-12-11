// A blueprint's steps and the rules for starting one (no DOM, no state).

/** The interview's steps, in order: [stage, label]. */
export const STEPS: [string, string][] = [["analisis", "Analisis"], ["interview", "Interview"], ["stack", "Stack"], ["menulis", "Tulis dokumen"], ["selesai", "Selesai"]];

/** A stage in a word, for the blueprint list. */
export const STAGE_LABEL: Record<string, string> = { analisis: "analisis", interview: "interview", stack: "stack", menulis: "menulis", selesai: "siap" };

/** What is wrong with a new blueprint's fields, or null when it can start. */
export const nameProblem = (title: string): string | null => /^[\p{L}\p{N} _-]{1,80}$/u.test(title.trim()) ? null : "Nama hanya huruf, angka, spasi, - dan _.";

export function blueprintProblem(title: string, description: string, platform: string): string | null {
  const name = nameProblem(title);
  if (name) return name;
  if (description.trim().length < 20) return "Deskripsinya terlalu pendek untuk dianalisis.";
  if (!platform) return "Pilih target platform terlebih dahulu.";
  return null;
}

/** A blueprint's folder name, as the backend makes it ("Office Hub" → "office-hub"). */
export const blueprintKey = (name: string) => name.trim().toLowerCase().split(/\s+/).join("-");

/** USER_FLOW.md among a blueprint's documents. */
export const isUserFlow = (file: string) => file.toUpperCase() === "USER_FLOW.MD";
