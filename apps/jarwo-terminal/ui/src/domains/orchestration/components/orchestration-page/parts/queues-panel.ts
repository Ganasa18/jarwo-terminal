// The queues that run by themselves: Dikerjakan, the AI review (when cards
// get one) and QA (when it is on). Each runs a number of sessions at once (3
// until the owner raises it) with its own agent; every queue together stays
// under the workspace's sessions at once. A card waits in its queue for a slot.
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { stepper } from "@shared/ui/atoms/stepper/stepper";
import { tile } from "@shared/ui/molecules/tile/tile";
import { QA_VMS_DEFAULT, QUEUE_DEFAULT, QUEUE_MAX } from "../../../model/modes";
import type { QueueCount } from "../../../hooks/use-orchestration";
import { agentPicker, type OrchCtx } from "../context";

/** The slots of a queue: one bar per session it may run, filled while one runs. */
function slots(count: QueueCount, max: number): HTMLElement {
  const box = el("div", "orch-q-now");
  const bars = el("span", "orch-slots");
  bars.setAttribute("aria-hidden", "true");
  for (let i = 0; i < Math.min(max, QUEUE_MAX); i++) bars.append(el("i", i < count.run ? "on" : ""));
  const text = el("small");
  text.append(el("b", "no-i18n", `${count.run}/${max}`), ` jalan · ${count.wait} antre`);
  box.append(bars, text);
  return box;
}

function limit(value: number, label: string, change: (n: number) => void, base = QUEUE_DEFAULT, max = QUEUE_MAX): HTMLElement {
  const box = el("div", "orch-q-max");
  box.append(stepper(value, 1, max, label, change), el("small", "", value === base ? "bawaan" : `bawaan ${base}`));
  return box;
}

function queue(tone: string, name: string, sub: string, now: HTMLElement, max: HTMLElement, agent: HTMLElement, extra = ""): HTMLElement {
  const row = el("div", "orch-q");
  const head = el("div", "orch-q-name");
  const text = el("div");
  text.append(el("b", "", name), el("small", "", sub));
  head.append(el("span", `orch-q-dot ${tone}`), text);
  const who = el("div", "orch-q-agent");
  who.append(agent);
  if (extra) who.append(el("small", "", extra));
  row.append(head, now, max, who);
  return row;
}

export function queuesPanel(ctx: OrchCtx): HTMLElement {
  const { hook } = ctx;
  const s = ctx.s.settings!;
  const q = ctx.s.queues;
  const rows: HTMLElement[] = [];
  const head = el("div", "orch-q orch-q-head");
  for (const t of ["Antrean", "Sekarang", "Paralel maks", "Agen"]) head.append(el("span", "", t));
  rows.push(head);
  const labels = s.labels.filter((r) => r.label.trim()).length;
  rows.push(queue("work", "Dikerjakan", "kartu dari Backlog, sesuai dependensi", slots(q.work, s.parallel),
    limit(s.parallel, "Paralel Dikerjakan", (n) => hook.change({ parallel: n })),
    agentPicker(ctx, s.executor, "Agen eksekutor utama", (agent) => hook.change({ executor: agent }), "Belum dipilih", true),
    labels ? `+ ${labels} aturan per label` : ""));
  if (s.after_done === "ai") {
    rows.push(queue("review", "Review oleh agen", "sebelum kartu dianggap lulus", slots(q.review, s.review_parallel),
      limit(s.review_parallel, "Paralel AI review", (n) => hook.change({ review_parallel: n })),
      agentPicker(ctx, s.reviewer, "AI reviewer kartu", (agent) => hook.change({ reviewer: agent }), "", true)));
  }
  if (s.qa.enabled) {
    rows.push(queue("qa", "QA · VM Docker", "kartu yang perlu dites", slots(q.qa, s.qa.parallel),
      limit(s.qa.parallel, "Paralel QA", (n) => hook.changeQa({ parallel: n }), QA_VMS_DEFAULT),
      agentPicker(ctx, s.qa.agent, "Agen penguji QA", (agent) => hook.changeQa({ agent }), "Sama dengan reviewer", true),
      `${s.qa.ram_gb} GB tiap VM`));
  }
  const foot = el("div", "orch-q-foot");
  foot.append(el("small", "", "Kartu menunggu di antreannya sampai ada slot kosong; urutan: prioritas, lalu waktu masuk. Perubahan berlaku seketika; menurunkan tidak menghentikan sesi yang sedang jalan."));
  const cap = el("div", "orch-q-cap");
  const capText = el("div");
  capText.append(el("b", "", "Sesi agen sekaligus"), el("small", "", "semua antrean bersama; kartu tetap antre di atas batas ini"));
  cap.append(capText, limit(s.max_sessions, "Sesi agen sekaligus", (n) => hook.change({ max_sessions: n }), 8, 3 * QUEUE_MAX));
  rows.push(foot, cap);
  const total = q.work.run + q.review.run + q.qa.run;
  const waiting = q.work.wait + q.review.wait + q.qa.wait;
  const t = tile("Antrean jalan", rows, pill(`${total} sesi jalan · ${waiting} antre`, total ? "info" : "off"));
  t.classList.add("orch-queues");
  return t;
}
