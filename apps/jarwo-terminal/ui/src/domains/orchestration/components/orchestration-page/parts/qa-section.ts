// Orkestrasi › QA: after review, a card that changed what people see is
// tested by an agent with computer use in a Docker VM of its own; the rest is
// done at once. Whether QA runs, which cards go, the tester, the VM's size,
// and what happens when it fails. The VMs themselves are on the QA page.
import type { OrchestrationQa, QaStatus } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { segment } from "@shared/ui/atoms/segment/segment";
import { stepper } from "@shared/ui/atoms/stepper/stepper";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { field } from "@shared/ui/molecules/field/field";
import { tile } from "@shared/ui/molecules/tile/tile";
import { agentPicker, choice, optionRow, type OrchCtx } from "../context";

/** Docker and the image, in a word each. */
function dockerState(qa: QaStatus | null): HTMLElement {
  const row = el("div", "orch-qa-state");
  if (!qa) {
    row.append(pill("memeriksa Docker…", "off"));
    return row;
  }
  const up = qa.vm.docker === "jalan";
  row.append(pill(up ? "Docker jalan" : "Docker belum jalan", up ? "ok" : "warn"));
  if (up) {
    const image = qa.vm.image;
    row.append(image === "ada" ? pill("image QA siap", "ok") : image === "dibuat" ? pill("image QA sedang dibuat", "info") : image === "belum" ? pill("image dibuat saat QA pertama", "off") : pill("image QA gagal", "warn"));
  }
  if (!up) row.append(el("small", "", qa.vm.docker));
  else if (!["ada", "dibuat", "belum"].includes(qa.vm.image)) row.append(el("small", "", qa.vm.image));
  return row;
}

function testing(ctx: OrchCtx, q: OrchestrationQa): HTMLElement {
  const { hook } = ctx;
  const rows: HTMLElement[] = [
    optionRow("Uji di VM setelah review", "Kartu yang lulus review dan mengubah tampilan app dicoba agen di VM sebelum Selesai; sisanya langsung Selesai.", toggle(q.enabled, "Uji di VM setelah review", (on) => hook.changeQa({ enabled: on }))),
    dockerState(ctx.s.qa),
  ];
  if (!q.enabled) return tile("QA · computer use", rows);
  const routes = el("div", "orch-choices");
  routes.setAttribute("role", "radiogroup");
  routes.append(
    choice("Otomatis", "Docs dan tes → Selesai. Yang mengubah tampilan diputuskan Jev (bila API key terpasang dan yakin), selain itu agen yang meluluskan kartu: cukup dengan tesnya → Selesai, perlu dicoba di browser → VM", q.route === "auto", () => hook.changeQa({ route: "auto" })),
    choice("Semua kartu", "Setiap kartu yang lulus review dites", q.route === "all", () => hook.changeQa({ route: "all" })),
  );
  rows.push(field("Masuk QA atau langsung Selesai", routes));
  const labels = el("p", "orch-note");
  labels.append("Label menang: ", el("code", "no-i18n", "perlu-qa"), " selalu dites, ", el("code", "no-i18n", "tanpa-qa"), " selalu Selesai.");
  rows.push(labels);
  rows.push(field("Agen penguji", agentPicker(ctx, q.agent, "Agen penguji QA", (agent) => hook.changeQa({ agent }), "Sama dengan AI reviewer, lalu eksekutor")));
  return tile("QA · computer use", rows);
}

function vm(ctx: OrchCtx, q: OrchestrationQa): HTMLElement {
  const { hook } = ctx;
  const size = (label: string, values: number[], on: number, unit: string, change: (n: number) => void) =>
    optionRow(label, "", segment(values.map((v) => [v, `${v}${unit}`] as const), on, label, change));
  const url = el("input", "vin no-i18n");
  url.value = q.app_url;
  url.spellcheck = false;
  url.setAttribute("aria-label", "Alamat app dari VM");
  url.addEventListener("change", () => hook.changeQa({ app_url: url.value.trim() }));
  const iso = el("div", "orch-iso");
  iso.append(el("b", "", "Terpisah dari PC kamu"), el("small", "", "Container Docker sendiri dengan user qa tanpa hak root. Tidak ada folder, akun, atau kunci PC yang dipasang; app dibuka lewat host.docker.internal saja, dan live view hanya di PC ini."));
  const many = q.parallel > 1 ? `Sampai ${q.parallel} VM jalan bersamaan: ${q.parallel * q.ram_gb} GB RAM.` : "Satu per satu: kartu lain menunggu di antrean QA.";
  return tile("VM uji", [
    optionRow("VM sekaligus", many, stepper(q.parallel, 1, 8, "VM sekaligus", (n) => hook.changeQa({ parallel: n }))),
    size("RAM", [2, 4, 8, 16], q.ram_gb, " GB", (n) => hook.changeQa({ ram_gb: n })),
    size("CPU", [1, 2, 4], q.cpus, "", (n) => hook.changeQa({ cpus: n })),
    size("Disk", [10, 20, 40], q.disk_gb, " GB", (n) => hook.changeQa({ disk_gb: n })),
    optionRow("Layar", "", segment([["1280x800", "1280×800"], ["1440x900", "1440×900"], ["390x844", "HP 390×844"]] as const, q.screen, "Layar", (screen) => hook.changeQa({ screen }))),
    field("Alamat app dari VM", url),
    el("p", "orch-note", "Berlaku untuk VM berikutnya. Batas disk butuh Docker di Linux (overlay2 di xfs); di Docker Desktop VM jalan tanpa batas disk."),
    iso,
  ]);
}

function failing(ctx: OrchCtx, q: OrchestrationQa): HTMLElement {
  const { hook } = ctx;
  return tile("Kalau gagal", [
    optionRow("Kembali ke pekerja", "Dengan temuan dan rekaman layar; lewat batas ini kartu menunggu kamu.", stepper(q.max_fails, 0, 5, "Batas kembali dari QA", (n) => hook.changeQa({ max_fails: n }))),
    optionRow("Simpan rekaman", "Di .jarwo/qa/recordings workspace ini.", segment([[7, "7 hari"], [14, "14 hari"], [30, "30 hari"]] as const, q.keep_days, "Simpan rekaman", (n) => hook.changeQa({ keep_days: n }))),
  ]);
}

export function qaSection(ctx: OrchCtx): HTMLElement {
  const q = ctx.s.settings!.qa;
  const cols = el("div", "orch-cols");
  const left = el("div", "orch-col");
  const right = el("div", "orch-col");
  left.append(testing(ctx, q));
  // The VM's size also sizes the QA page's playground, which runs without Pipeline QA.
  right.append(vm(ctx, q));
  if (q.enabled) right.append(failing(ctx, q));
  cols.append(left, right);
  return cols;
}
