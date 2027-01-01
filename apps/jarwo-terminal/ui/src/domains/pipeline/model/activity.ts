import { workflowIssueIds, workflowLog } from "./progress";

const transitions: Record<string, string> = {
  backlog: "Masuk antrean",
  dikerjakan: "Mulai dikerjakan",
  review: "Masuk review kode",
  selesai: "Issue ditandai selesai",
  terblokir: "Issue terblokir",
};

function describe(text: string, issue: string | undefined): { event: string; source: string; verbatim?: true } {
  if (issue && text.startsWith(`${issue} `)) {
    const action = text.slice(issue.length + 1);
    const launch = /^dijalankan(?: \([^,]+, ([^)]+)\))?$/.exec(action);
    if (launch) return { event: "Pengerjaan dimulai", source: launch[1] ?? "" };
    if (action.startsWith("dikembalikan reviewer")) return { event: "Reviewer meminta revisi", source: "AI reviewer" };
    if (action.startsWith("dikembalikan pemilik")) return { event: "Pemilik meminta revisi", source: "Pemilik" };
    if (action === "selesai dikerjakan → AI review") return { event: "Masuk review AI", source: "Orchestrator" };
    if (action === "terblokir, dicoba lagi di sesi baru") return { event: "Issue terblokir; dicoba ulang", source: "Orchestrator" };
    if (action === "dibuat oleh pemilik") return { event: "Issue dibuat", source: "Pemilik" };
    if (action === "selesai") return { event: transitions.selesai, source: "" };
    const move = /^dipindahkan pemilik ke (\w+)(?: dan dijalankan \(.+\))?$/.exec(action);
    const status = move?.[1] ?? /^→ (\w+)$/.exec(action)?.[1];
    if (status && Object.hasOwn(transitions, status)) return { event: transitions[status], source: move ? "Pemilik" : "" };
  }
  const generated = /^(\d+) issue ditulis oleh sesi .+$/.exec(text);
  if (generated) return { event: `${generated[1]} issue dibuat`, source: "Issue Generator" };
  const started = /^Orchestrator mulai: (\d+) paralel, agen .+$/.exec(text);
  if (started) return { event: `Eksekusi dimulai · maksimal ${started[1]} sesi paralel`, source: "Orchestrator" };
  if (text.startsWith("Orchestrator dihentikan pemilik")) return { event: "Eksekusi dijeda oleh pemilik", source: "Pemilik" };
  if (text.startsWith("Semua proses dihentikan pemilik")) return { event: "Semua proses dihentikan", source: "Pemilik" };
  if (issue && text.startsWith(`${issue}: pemeriksaan akhir `)) return { event: "Pemeriksaan akhir ditambahkan", source: "Orchestrator" };
  if (issue && text.startsWith(`${issue}: akhir paket, `)) return { event: "Akhir paket: seluruh tes dijalankan", source: "Orchestrator" };
  if (text.endsWith(" digabung menjadi satu kartu oleh pemilik")) return { event: "Issue digabung menjadi satu kartu", source: "Pemilik" };
  if (/^Isi kartu .+ diubah pemilik$/.test(text)) return { event: "Isi kartu diubah", source: "Pemilik" };
  if (text === "Pemilik meminta issue dibagi ulang") return { event: text, source: "Pemilik" };
  if (/diminta dilengkapi$/.test(text)) return { event: "Laporan tidak lengkap, diminta dilengkapi", source: "Orchestrator" };
  if (text.startsWith("Dijeda: kuota ")) return { event: "Eksekusi dijeda karena kuota agen", source: "Orchestrator" };
  if (text.startsWith("Orchestrator dijeda:")) return { event: "Orchestrator dijeda", source: "Orchestrator" };
  if (text.startsWith("Berhenti: agen tidak bisa dijalankan")) return { event: "Agen eksekusi gagal dimulai", source: "Orchestrator" };
  if (text.startsWith("Semua issue selesai.")) return { event: "Semua issue selesai", source: "Orchestrator" };
  if (text === "Kanban dikosongkan pemilik") return { event: "Kanban dikosongkan", source: "Pemilik" };
  if (/^Berhenti: \d+ kartu terblokir berturut-turut\. Periksa blueprint atau repo, lalu mulai lagi\.$/.test(text)
    || /^Berhenti: tidak ada issue yang bisa dijalankan \(terblokir: [^)]+\)\. Pindahkan ke backlog untuk mencoba lagi\.$/.test(text)) {
    return { event: text, source: "Orchestrator" };
  }
  return { event: text, source: text.startsWith("Berhenti:") ? "Orchestrator" : "", verbatim: true };
}

export function workflowActivity(lines: string[], issueIds: string[], filter?: string) {
  const known = new Set(issueIds);
  return workflowLog(lines, filter).map(({ time, text }) => {
    const issues = workflowIssueIds(text).filter((id) => known.has(id));
    return { time, issues, ...describe(text, issues[0]) };
  });
}
