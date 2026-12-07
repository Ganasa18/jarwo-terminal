// The playground: one VM on demand to try one thing at a time. An agent is
// told what to try (it drives the VM with the computer tools), or the owner
// takes the live view and clicks. Not a Pipeline queue; its recording is
// kept when it stops. Beside it: the VM's size and how it is kept apart.
import type { QaStatus } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { pill } from "@shared/ui/atoms/pill/pill";
import { segment } from "@shared/ui/atoms/segment/segment";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { QaHook, QaState } from "../../../hooks/use-qa";
import { screen } from "./screen";

function askBar(hook: QaHook, s: QaState, running: boolean): HTMLElement {
  const bar = el("form", "qa-ask");
  const input = el("input", "vin");
  input.placeholder = s.driver === "agen" ? "Suruh agen coba satu hal… (mis. \"ajukan cuti sakit tanpa lampiran\")" : "Kamu yang pegang: klik dan ketik langsung di layar VM";
  input.setAttribute("aria-label", "Yang dicoba agen");
  input.disabled = !running || s.driver === "aku" || s.busy === "ask";
  const send = button(s.busy === "ask" ? "Mengirim…" : "Coba", () => undefined, { primary: true });
  send.type = "submit";
  send.disabled = input.disabled;
  bar.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text) void hook.ask(text).then((ok) => { if (ok) input.value = ""; });
  });
  bar.append(input, segment([["agen", "Agen"], ["aku", "Aku pegang"]] as const, s.driver, "Yang mengendalikan VM", (d) => hook.setDriver(d)), send);
  return bar;
}

function sideCards(status: QaStatus): HTMLElement {
  const q = status.qa;
  const col = el("div", "qa-side");
  const kv = (k: string, v: string) => {
    const row = el("div", "qa-kv");
    row.append(el("span", "", k), el("b", "no-i18n", v));
    return row;
  };
  col.append(tile("VM playground", [
    kv("RAM", `${q.ram_gb} GB`), kv("CPU", String(q.cpus)), kv("Disk", `${q.disk_gb} GB`), kv("Layar", q.screen.replace("x", "×")), kv("App", q.app_url),
    el("p", "qa-note", "Ukurannya diatur di Orkestrasi › QA; berlaku setelah VM dinyalakan ulang."),
  ]));
  const iso = el("div", "qa-iso");
  iso.append(el("b", "", "Terpisah dari PC kamu"), el("small", "", "Container Docker sendiri dengan user qa tanpa hak root. Tidak ada folder, akun, atau kunci PC yang dipasang; app dibuka lewat host.docker.internal saja."));
  col.append(iso);
  return col;
}

export function playground(hook: QaHook, s: QaState, head: HTMLElement): HTMLElement[] {
  const status = s.status!;
  const p = status.playground;
  const up = status.vm.docker === "jalan";
  const title = el("div", "qa-h-text");
  title.append(el("b", "", "Playground"), el("small", "", "Satu VM untuk mencoba satu hal, oleh kamu atau agen · tidak masuk antrean Pipeline"));
  const acts = el("div", "qa-h-acts");
  if (p.running) {
    acts.append(pill("● LIVE", "ok"), pill("REC", "warn"));
    const reset = button(s.busy === "start" ? "Menyalakan…" : "Reset VM", () => void hook.reset());
    const off = button(s.busy === "stop" ? "Mematikan…" : "Matikan", () => void hook.stop());
    reset.disabled = off.disabled = Boolean(s.busy);
    acts.append(reset, off);
  } else {
    const on = button(s.busy === "start" ? "Menyalakan…" : "Nyalakan VM", () => void hook.start(), { primary: true });
    on.disabled = !up || Boolean(s.busy);
    acts.append(on);
  }
  head.replaceChildren(title, acts);
  const main = el("div", "qa-pg");
  const left = el("div", "qa-pg-main");
  const url = p.running ? (s.driver === "aku" ? p.control : p.view) : null;
  const empty = !up ? "Docker belum jalan. Buka Docker Desktop, lalu nyalakan VM di sini."
    : p.running ? "Live view tampil di sini saat VM jalan di aplikasi."
    : "VM mati. Nyalakan untuk mencoba satu hal: kamu yang pegang, atau suruh agen.";
  left.append(screen(url, "Layar VM playground", empty), askBar(hook, s, p.running));
  if (s.asked) {
    const last = el("p", "qa-note");
    last.append("Terakhir disuruh: ", el("span", "no-i18n", s.asked), " — lihat sesinya di Sesi.");
    left.append(last);
  }
  main.append(left, sideCards(status));
  return [main];
}
