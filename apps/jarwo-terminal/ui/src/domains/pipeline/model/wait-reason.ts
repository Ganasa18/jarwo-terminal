// Why a card waits for the owner (Review without an AI reviewer, Blocked), or
// for another AI review: read from the last lines the pipeline wrote in its
// notes (domains/pipeline/{convergence,branches,waits,test_gate,security}.rs).
// Unknown words give no reason: the card then only says that it waits.
import type { FlowCard } from "@shared/api/types";

export interface WaitReason {
  /** On the card, in a few words. */
  short: string;
  /** In the drawer: what happened, the file it is about, what to check. */
  what: string;
  file?: string;
  todo: string;
}

type Rule = [RegExp, (m: RegExpExecArray) => WaitReason];
const say = (short: string, what: string, todo: string, file?: string): WaitReason => ({ short, what, todo, ...(file ? { file } : {}) });

const TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|(^|\/)test_|\.(test|spec)\.|_test\.|(^|\/)tests\.rs$/;

const REVIEW: Rule[] = [
  [/^Periksa alasan perubahan validasi di (.+) sebelum menyetujui\.$/m, ([, file]) => TEST_FILE.test(file) && !file.startsWith("docs/spec/")
    ? say("Agen mengubah tes lama", "Agen mengubah atau menghapus baris tes yang sudah ada:", "Pastikan tesnya tidak dilonggarkan. Kalau perubahannya wajar, setujui.", file)
    : say("Agen mengubah aturan proyek", "Agen mengubah file yang dipakai untuk menilai pekerjaannya:", "Pastikan perubahannya memang diminta. Kalau wajar, setujui.", file)],
  [/^Hasil tes wajib belum dilaporkan\./m, () => say("Hasil tes belum dilaporkan", "Agen melapor selesai tanpa hasil tes yang bisa dibaca Jarwo.", "Baca laporannya. Kalau tesnya sudah lulus, setujui; kalau belum, minta revisi.")],
  [/^(Belum ada tes Jarwo yang lulus|Pekerjaan berubah setelah tes Jarwo lulus)/m, () => say("Tes Jarwo belum lulus", "Belum ada tes Jarwo yang lulus untuk versi terakhir pekerjaan ini.", "Minta revisi supaya tesnya dijalankan lagi, atau setujui bila kamu sudah memeriksanya.")],
  [/^Periksa perubahan yang belum di-commit/m, () => say("Ada perubahan belum di-commit", "Di folder kartu masih ada perubahan yang belum di-commit.", "Buka sesinya, atau minta revisi supaya agen meng-commit pekerjaannya.")],
  [/^Tidak ada perubahan terhadap cabang integrasi/m, () => say("Tidak ada perubahan kode", "Branch kartu ini tidak berisi perubahan apa pun.", "Baca laporannya. Setujui bila memang tidak perlu perubahan, atau minta revisi.")],
  [/owner review required before completion\./, () => say("Temuan pemeriksaan keamanan", "Safe Anything menemukan hal yang perlu kamu periksa.", "Baca temuannya di laporan sebelum menyetujui.")],
  [/^AI reviewer tidak bisa dijalankan \(/m, () => say("AI reviewer gagal dijalankan", "AI reviewer tidak bisa dijalankan, jadi pekerjaan ini belum diperiksa AI.", "Periksa sendiri pekerjaannya, atau cek agen reviewer di halaman Orkestrasi.")],
  [/^Pemilik memindahkan ke review\.$/m, () => say("Kamu memindahkannya ke Review", "Kartu ini dipindahkan ke Review dengan tangan, tanpa AI reviewer.", "Periksa pekerjaannya, lalu setujui atau minta revisi.")],
];

const REVIEW_AGAIN = "Pindahkan ke Review untuk mencoba AI reviewer lagi, atau periksa sendiri lalu selesaikan.";
const BLOCKED: Rule[] = [
  [/; AI review sudah diulang (\d+) kali\.$/m, ([, n]) => say(`AI reviewer ${Number(n) + 1}× berhenti tanpa hasil`, "Setiap AI reviewer berhenti sebelum memberi keputusan.", REVIEW_AGAIN)],
  [/^AI reviewer (tidak merespons|berakhir tanpa laporan)\.$/m, () => say("AI reviewer berhenti tanpa hasil", "AI reviewer berhenti sebelum memberi keputusan.", REVIEW_AGAIN)],
  [/; QA sudah dicoba \d+ kali\.$/m, () => say("QA berhenti tanpa hasil", "Penguji QA berhenti berulang kali sebelum memberi keputusan.", "Pindahkan ke QA untuk mencoba lagi, atau coba sendiri hasilnya.")],
  [/^Sesi dihentikan pemilik\./m, () => say("Kamu menghentikan sesinya", "Sesi agen untuk kartu ini dihentikan dengan tangan.", "Pindahkan ke backlog untuk melanjutkan.")],
  [/^Tes Jarwo (gagal|tidak selesai|tidak bisa dijalankan)/m, () => say("Tes Jarwo gagal", "Tes proyek yang dijalankan Jarwo tidak lulus.", "Lihat keluaran tesnya, lalu jalankan lagi dengan catatan.")],
  [/^(Laporan selesai masih memuat BLOCKING|Pemeriksaan gagal)\./m, () => say("Ada pemeriksaan yang gagal", "Laporan terakhir menyebut pemeriksaan yang gagal.", "Baca laporannya, lalu jalankan lagi dengan catatan.")],
  [/^Hasil verifikasi belum lengkap\./m, () => say("Hasil pemeriksaan belum lengkap", "Pemeriksa melapor selesai tanpa bukti hasilnya.", "Pindahkan ke Review untuk diperiksa ulang, atau periksa sendiri.")],
  [/^Konflik integrasi berulang\./m, () => say("Bentrok kode berulang", "Branch kartu ini terus bentrok dengan pekerjaan lain.", "Selesaikan bentroknya di sesinya, atau jalankan lagi dengan catatan.")],
  [/^(Batas revisi atau QA tercapai|Batas perbaikan otomatis kartu tercapai|Tidak ada bukti BLOCKING baru|Isi pekerjaan sama dengan versi yang ditolak)/m, () => say("Perbaikan otomatis sudah habis", "Agen sudah memperbaiki, tapi hasilnya masih ditolak.", "Baca temuan terakhir, lalu jalankan lagi dengan catatan.")],
  [/Batas pemulihan (kartu|agen|setelah mulai ulang) tercapai/, () => say("Sesi agen terlalu sering gagal", "Sesi agen untuk kartu ini sudah terlalu sering diulang.", "Periksa agen dan kuotanya, lalu jalankan lagi dengan catatan.")],
  [/^(Kriteria atau dokumen blueprint berubah|Revisi berubah selama verifikasi)/m, () => say("Berubah saat diperiksa", "Pekerjaan atau kriterianya berubah ketika sedang diperiksa.", "Pindahkan ke Review untuk diperiksa ulang.")],
  [/^\W*REQUIREMENT\b/m, () => say("Agen butuh keputusanmu", "Agen berhenti karena ada yang harus kamu putuskan.", "Jawab pertanyaannya lewat catatan, lalu jalankan lagi.")],
  [/^(\W*ENVIRONMENT\b|Infrastruktur QA belum siap)/m, () => say("Lingkungan belum siap", "Ada alat atau layanan di PC yang belum siap.", "Siapkan yang disebut di laporan, lalu jalankan lagi.")],
];

/** Notes that begin a new round of work: what was said before them is over. */
const NEW_ROUND = /^(Dijalankan |Dependensi selesai; dijalankan |Pemilik meminta revisi|Temuan dikirim ke sesi pekerja|Jarwo ditutup saat dikerjakan; dilanjutkan |Bentrok dengan )|diteruskan ke agen berikutnya/;

export function waitReason(card: Pick<FlowCard, "status" | "reviewer" | "ai_waiting" | "notes">): WaitReason | null {
  if (card.status === "review" && (card.reviewer || card.ai_waiting)) return null;
  const rules = card.status === "review" ? REVIEW : card.status === "terblokir" ? BLOCKED : [];
  if (!rules.length) return null;
  for (const note of [...card.notes].reverse()) {
    for (const [words, reason] of rules) {
      const hit = words.exec(note);
      if (hit) return reason(hit);
    }
    if (NEW_ROUND.test(note)) return null;
  }
  return null;
}

/** An AI review waiting to be repeated: which try it is, and why. */
export function reviewRetry(card: Pick<FlowCard, "ai_waiting" | "notes">): string {
  const last = card.ai_waiting ? /^(.+) → AI review diulang di sesi baru(?: setelah \d+ menit)? \((\d+)\/(\d+)\)\.$/.exec(card.notes.at(-1) ?? "") : null;
  if (!last) return "";
  return last[1].startsWith("batas pemakaian") ? `Diulang ${last[2]} dari ${last[3]}, menunggu batas pemakaian pulih` : `Diulang ${last[2]} dari ${last[3]}, reviewer sebelumnya berhenti`;
}
