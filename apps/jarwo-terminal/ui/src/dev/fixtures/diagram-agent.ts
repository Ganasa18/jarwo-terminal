// A stand-in agent for the Diagram page's Agen tab when the page runs
// outside Buddy: what a session typed a diagram request would call, as the
// tool calls domains/diagram/mod.rs would pass on. Always the backup flow.

export interface SampleToolCall {
  tool: string;
  args: Record<string, unknown>;
}

const SEQUENCE = `title Backup
actor Pengguna
participant "Jarwo backup" as App
database Disk

Pengguna->App: mulai backup
App->Disk: cek file
alt ada file
  Disk-->App: daftar file
  App->App: hitung md5
  App->Disk: tulis manifest
else tidak ada
  App-->Pengguna: lewati
end
App-->Pengguna: selesai
`;

const FLOW = `flowchart TD
  a([Mulai backup]) --> b{Ada file?}
  b -->|ya| c[Hitung md5]
  b -->|tidak| d[Lewati]
  c --> f{md5 cocok?}
  f -->|ya| e[Tulis manifest]
  f -->|tidak| g[Catat file rusak]
  g --> h[Kirim peringatan]
`;

/** The calls for a request typed into a session, or null when it is not one. */
export function sampleDiagramCalls(text: string): SampleToolCall[] | null {
  const name = /diagram_tulis nama "([^"]+)"/.exec(text)?.[1];
  const read = /diagram_baca nama "([^"]+)"/.exec(text)?.[1];
  if (!name || !read) return null;
  const from = /dari "([^"]+)"/.exec(text)?.[1];
  const write: SampleToolCall = from
    ? { tool: "diagram_tulis", args: { nama: name, urutan: SEQUENCE, dari: from, catatan: "Tiap bagian alur jadi peserta; pilihan Ada file? jadi alt/else.", asumsi: "Disk dianggap database; Hitung md5 dikerjakan App sendiri." } }
    : { tool: "diagram_tulis", args: { nama: name, mermaid: FLOW, catatan: "Menambah cek md5 setelah dihitung, dan jalur gagal: catat file rusak lalu kirim peringatan.", asumsi: "Peringatan dikirim ke pemilik lewat notifikasi; file rusak tidak masuk manifest." } };
  return [{ tool: "diagram_baca", args: { nama: read } }, write];
}
