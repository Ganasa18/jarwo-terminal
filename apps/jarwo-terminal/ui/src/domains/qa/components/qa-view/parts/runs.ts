// The VMs that run now (a Pipeline card's test, the playground), each with its
// live view to watch; and the recordings of the runs that ended.
import type { QaRecording, QaStatus, QaVm } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { pill } from "@shared/ui/atoms/pill/pill";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { QaHook, QaState } from "../../../hooks/use-qa";
import { setScreen } from "./screen";

/** "jarwo-qa-5f2a91c0-iss-003" → "ISS-003"; the playground by name. */
export function vmLabel(vm: QaVm | { name: string }, status: QaStatus): string {
  if (vm.name === status.playground.name) return "Playground";
  const card = /-[0-9a-f]{8}-(.+)$/.exec(vm.name)?.[1];
  return card ? card.toUpperCase() : vm.name;
}

export function runs(hook: QaHook, s: QaState, head: HTMLElement): HTMLElement[] {
  const status = s.status!;
  const title = el("div", "qa-h-text");
  title.append(el("b", "", "VM jalan"), el("small", "", "Kartu yang sedang dites agen, live; rekaman disimpan saat tes selesai"));
  head.replaceChildren(title);
  const tests = status.vms.filter((v) => v.name !== status.playground.name);
  if (!tests.length) return [tile("Belum ada VM jalan", "Kartu yang lulus review dan perlu QA dites di sini. Antrean dan batasnya diatur di Orkestrasi.")];
  const vm = tests.find((v) => v.name === s.vm) ?? tests[0];
  const out: HTMLElement[] = [];
  const pick = el("div", "qa-vms");
  for (const v of tests) {
    const b = el("button", `qa-vm${v.name === vm.name ? " on" : ""}`);
    b.type = "button";
    b.append(el("b", "no-i18n", vmLabel(v, status)), el("small", "", `jalan ${v.since}`));
    b.addEventListener("click", () => hook.setSection("vm", v.name));
    pick.append(b);
  }
  out.push(pick);
  const bar = el("div", "qa-vm-bar");
  bar.append(el("b", "no-i18n", vmLabel(vm, status)), pill("● LIVE", "ok"), el("small", "no-i18n", vm.name));
  const stop = button(s.busy === "stop" ? "Menghentikan…" : "Hentikan VM", () => void hook.stopVm(vm.name));
  stop.disabled = Boolean(s.busy);
  stop.title = "Tes kartu ini berhenti; kartunya menunggu kamu di Kanban.";
  bar.append(stop);
  // One box per VM, kept between draws: its live view does not reload.
  for (const name of [...boxes.keys()]) if (!tests.some((v) => v.name === name)) boxes.delete(name);
  let box = boxes.get(vm.name);
  if (!box) boxes.set(vm.name, (box = el("div", "qa-screen")));
  setScreen(box, vm.view, `Layar VM ${vmLabel(vm, status)}`, "Live view tampil di sini saat VM jalan di aplikasi.");
  out.push(bar, box);
  return out;
}

const boxes = new Map<string, HTMLElement>();

function size(bytes: number): string {
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

function when(at: number): string {
  const d = new Date(at);
  return `${d.toLocaleDateString("id-ID", { day: "numeric", month: "short" })} ${d.toTimeString().slice(0, 5)}`;
}

export function recordings(hook: QaHook, s: QaState, head: HTMLElement): HTMLElement[] {
  const status = s.status!;
  const title = el("div", "qa-h-text");
  title.append(el("b", "", "Rekaman"), el("small", "", `Layar tiap tes, di workspace ini (.jarwo/qa/recordings, tidak ikut git), dihapus otomatis setelah ${status.qa.keep_days} hari`));
  head.replaceChildren(title);
  if (!status.recordings.length) return [tile("Belum ada rekaman", "Rekaman muncul di sini setelah tes QA atau playground selesai.")];
  const total = status.recordings.reduce((n, r) => n + r.bytes, 0);
  const all = button("Hapus semua", () => {
    if (window.confirm(`Hapus ${status.recordings.length} rekaman (${size(total)}) dari workspace ini?`)) void hook.deleteRecording("");
  });
  all.disabled = Boolean(s.busy);
  const acts = el("div", "qa-h-acts");
  acts.append(el("span", "qa-rec-total", `${size(total)} terpakai`), all);
  head.append(acts);
  const list = el("div", "qa-recs");
  for (const r of status.recordings) list.append(recording(hook, s, r));
  return [list];
}

function recording(hook: QaHook, s: QaState, r: QaRecording): HTMLElement {
  const row = el("div", "qa-rec");
  const name = /^(ISS-\d+|playground)/i.exec(r.file)?.[1] ?? r.file;
  const label = name.startsWith("play") ? "Playground" : name;
  const text = el("div");
  text.append(el("b", "no-i18n", label), el("small", "no-i18n", `${when(r.at)} · ${size(r.bytes)}`));
  const acts = el("div", "qa-rec-acts");
  const drop = button("Hapus", () => {
    if (window.confirm(`Hapus rekaman ${label} (${size(r.bytes)})?`)) void hook.deleteRecording(r.file);
  });
  drop.disabled = Boolean(s.busy);
  acts.append(button("Putar", () => hook.openRecording(r.file)), drop);
  row.append(text, acts);
  return row;
}
