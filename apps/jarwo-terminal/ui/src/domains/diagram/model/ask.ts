// What the Diagram page types into an agent's session when the owner asks
// for a change: the diagram's files, the request, and how to answer it with
// diagram_baca / diagram_tulis. One line (a line break would reach the CLI
// as Enter).
import { sequenceName } from "./agent-change";

/** The quick asks under the thread, by the kind of diagram open. */
export const QUICK = {
  flow: [
    { id: "sequence", label: "Jadikan sequence" },
    { id: "tidy", label: "Rapikan tata letak", text: "Rapikan tata letaknya: langkah berurutan dari atas ke bawah, jalur utama lurus, cabang di samping; isinya jangan diubah." },
    { id: "fail", label: "Tambah jalur gagal", text: "Tambahkan jalur gagal untuk tiap langkah yang bisa gagal: sebuah pilihan dan langkah penanganannya." },
  ],
  sequence: [
    { id: "fail", label: "Tambah jalur gagal", text: "Tambahkan alt/else untuk jawaban gagal pada tiap panggilan yang bisa gagal." },
    { id: "notes", label: "Tambah catatan", text: "Tambahkan note singkat yang menjelaskan langkah-langkah penting." },
  ],
} as const;

export interface AskInput {
  name: string;
  sequence: boolean;
  /** The exported Markdown and picture beside the diagram. */
  mermaid: string;
  png: string;
  /** What the owner typed, or a quick ask's words. */
  request: string;
  /** "Jadikan sequence": a new diagram made from this flow. */
  toSequence?: boolean;
}

export function askText(a: AskInput): string {
  const files = `${a.mermaid}${a.png ? ` dan gambarnya ${a.png}` : ""}`;
  const after = "Isi catatan dengan apa yang kamu ubah dan asumsi dengan yang kamu tebak (pemilik memeriksanya). Jangan bertanya di chat.";
  if (a.toSequence) {
    const target = sequenceName(a.name);
    return clean(`Buat sequence diagram dari alur "${a.name}" (${files}). Baca alurnya dengan diagram_baca nama "${a.name}", lalu tulis sebagai diagram BARU dengan diagram_tulis nama "${target}", urutan = teks sequence (participant/actor/database, A->B: pesan, B-->A: balasan, alt/else/end untuk cabang), dari "${a.name}". Alur "${a.name}" jangan diubah. ${a.request ? `Permintaan pemilik: ${a.request} ` : ""}${after}`);
  }
  const how = a.sequence ? "urutan (seluruh teks sequence)" : "mermaid (seluruh flowchart)";
  return clean(`Diagram "${a.name}" di Jarwo (${files}). Permintaan pemilik: ${a.request} Baca dulu dengan diagram_baca nama "${a.name}", lalu tulis ulang seluruhnya dengan diagram_tulis nama "${a.name}", ${how}. ${after}`);
}

const clean = (s: string) => s.replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").trim();
