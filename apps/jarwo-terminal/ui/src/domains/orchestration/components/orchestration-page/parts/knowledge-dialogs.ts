// Pengetahuan produk's dialogs: link repos (each with its role), one repo's
// settings, unlinking it with what happens to its notes, and a note the owner
// writes or an agent's proposal the owner edits before keeping it. Drawn over the
// page with a scrim; Esc or a click on the scrim closes.
import { el } from "@shared/helpers/dom";
import { segment } from "@shared/ui/atoms/segment/segment";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import type { KnowledgeKind, UnlinkNotes } from "@shared/api/knowledge-types";
import { ROLES, type KnowledgeDialog } from "../../../hooks/use-knowledge";
import { optionRow } from "../context";
import { act, raw, ROLE_NAMES, type KnowledgeCtx } from "./knowledge-section";

function roleSelect(value: string, label: string, change: (role: string) => void): HTMLSelectElement {
  const select = el("select", "vsel kn-roles");
  select.setAttribute("aria-label", label);
  for (const r of ["", ...ROLES]) {
    const o = el("option", "", ROLE_NAMES[r]);
    o.value = r;
    select.append(o);
  }
  select.value = value;
  select.addEventListener("change", () => change(select.value));
  return select;
}

function foot(ctx: KnowledgeCtx, label: string, run: () => void, danger = false, disabled = false): HTMLElement {
  const row = el("div", "kn-foot");
  const cancel = el("button", "btn ghost", "Batal");
  cancel.type = "button";
  cancel.addEventListener("click", () => ctx.hook.close());
  const go = el("button", danger ? "btn dmg-danger-solid" : "btn pri", label);
  go.type = "button";
  go.disabled = disabled || ctx.s.busy;
  go.addEventListener("click", run);
  row.append(cancel, go);
  return row;
}

function errorLine(ctx: KnowledgeCtx): HTMLElement[] {
  if (!ctx.s.error) return [];
  const p = el("p", "flow-error", ctx.s.error);
  p.setAttribute("role", "alert");
  return [p];
}

function linkBox(ctx: KnowledgeCtx, d: Extract<KnowledgeDialog, { kind: "link" }>): HTMLElement[] {
  const product = ctx.s.view?.product;
  const rows = (ctx.s.view?.candidates ?? []).map((c) => {
    const on = c.path in d.picks;
    const elsewhere = c.product !== "" && c.product !== product?.name;
    const row = el("div", `kn-pick${on ? " on" : ""}${elsewhere ? " off" : ""}`);
    const box = el("input", "kn-box");
    box.type = "checkbox";
    box.checked = on;
    box.disabled = elsewhere;
    box.setAttribute("aria-label", `Pilih ${c.name}`);
    box.addEventListener("change", () => ctx.hook.togglePick(c.path));
    const text = el("div", "kn-t");
    const sub = elsewhere ? el("small", "") : raw(el("small", "", c.path));
    if (elsewhere) sub.append(el("span", "", "sudah di produk"), raw(el("span", "", ` ${c.product}`)));
    text.append(raw(el("b", "", c.name)), sub);
    row.append(box, text);
    if (on) row.append(roleSelect(d.picks[c.path], `Peran ${c.name}`, (r) => ctx.hook.setRole(c.path, r)));
    return row;
  });
  const count = Object.keys(d.picks).length;
  const list = el("div", "kn-picks");
  list.append(...rows);
  return [
    el("h2", "", product ? "Tautkan repo ke produk" : "Buat produk dari repo"),
    el("p", "", "Pilih repo yang satu produk. Jarwo mengindeksnya di PC ini, hanya file yang berubah yang dibaca ulang. Tidak ada yang dikirim ke luar."),
    list,
    ...errorLine(ctx),
    foot(ctx, count === 1 ? "Tautkan 1 repo" : `Tautkan ${count} repo`, () => void ctx.hook.confirmLink(), false, count === 0),
  ];
}

function repoBox(ctx: KnowledgeCtx, d: Extract<KnowledgeDialog, { kind: "repo" }>): HTMLElement[] {
  const { hook } = ctx;
  const r = d.draft;
  const title = el("h2");
  title.append(el("span", "", "Atur"), raw(el("span", "", ` ${r.name}`)));
  const row = (label: string, ...control: HTMLElement[]) => {
    const line = el("div", "kn-row");
    const right = el("div", "kn-chips");
    right.append(...control);
    line.append(el("span", "", label), right);
    return line;
  };
  const chips = r.exclude.map((p) => {
    const chip = el("span", "kn-chip");
    const x = el("button", "kn-x", "✕");
    x.type = "button";
    x.setAttribute("aria-label", `Hapus pola ${p}`);
    x.addEventListener("click", () => hook.removeExclude(p));
    chip.append(raw(el("span", "", p)), x);
    return chip;
  });
  const add = el("input", "vin kn-add");
  add.placeholder = "mis. build/ atau *.g.dart";
  add.setAttribute("aria-label", "Pola yang tidak diindeks");
  add.maxLength = 120;
  add.value = d.adding;
  add.addEventListener("input", () => hook.setAdding(add.value));
  add.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); hook.addExclude(); } });
  const danger = el("div", "kn-danger");
  const words = el("div");
  words.append(el("b", "", "Lepas dari produk"), el("small", "", "Folder dan repo tidak dihapus. Kamu bisa menautkannya lagi kapan saja."));
  danger.append(words, act("Lepas…", () => hook.openUnlink()));
  return [
    title,
    raw(el("p", "", r.path)),
    row("Peran", roleSelect(r.role, "Peran", (role) => hook.patchRepo({ role }))),
    optionRow("Agen di repo ini membaca pengetahuan produk", "Catatan bersama dan file repo lain bisa dicari dari sesi di repo ini.", toggle(r.read, "Agen di repo ini membaca pengetahuan produk", (read) => hook.patchRepo({ read }))),
    optionRow("Repo lain boleh membaca repo ini", "Mati: file dan catatan dari repo ini tidak muncul untuk agen di repo lain.", toggle(r.shared, "Repo lain boleh membaca repo ini", (shared) => hook.patchRepo({ shared }))),
    optionRow("Agen boleh mengusulkan catatan dari repo ini", "Usulan tetap menunggu kamu simpan.", toggle(r.propose, "Agen boleh mengusulkan catatan dari repo ini", (propose) => hook.patchRepo({ propose }))),
    row("Indeks", segment([["auto", "Otomatis"], ["paused", "Jeda"]] as const, r.paused ? "paused" : "auto", "Indeks", (v) => hook.patchRepo({ paused: v === "paused" })), act("Indeks ulang semua", () => void hook.reindex(r.path))),
    row("Jangan diindeks", ...chips, add, act("+ Tambah", () => hook.addExclude())),
    danger,
    ...errorLine(ctx),
    foot(ctx, "Simpan", () => void hook.saveRepo()),
  ];
}

const UNLINK_CHOICES: [UnlinkNotes, string, string][] = [
  ["archive", "Arsipkan", "Tetap terlihat di sini dengan tanda arsip, tapi agen tidak membacanya. Aktif lagi kalau repo ditautkan lagi."],
  ["keep", "Tetap dipakai agen", "Untuk kontrak yang masih berlaku walau repo-nya dilepas."],
  ["delete", "Hapus catatannya", "Tidak bisa dibatalkan."],
];

function unlinkBox(ctx: KnowledgeCtx, d: Extract<KnowledgeDialog, { kind: "unlink" }>): HTMLElement[] {
  const notes = (ctx.s.view?.product?.notes ?? []).filter((n) => n.repo.toLowerCase() === d.path.toLowerCase()).length;
  const title = el("h2");
  title.append(el("span", "", "Lepas dari produk:"), raw(el("span", "", ` ${d.name}`)));
  const list = el("ul", "kn-list");
  for (const t of ["Agen di repo lain tidak bisa lagi mencari file repo ini.", "Agen di repo ini tidak lagi membaca pengetahuan produk.", "Indeks repo ini di PC dihapus. Folder dan kode tidak disentuh."]) list.append(el("li", "", t));
  const out: HTMLElement[] = [title, list];
  if (notes) {
    out.push(el("b", "kn-sub", notes === 1 ? "1 catatan bersama berasal dari repo ini" : `${notes} catatan bersama berasal dari repo ini`));
    const group = el("div", "kn-choices");
    group.setAttribute("role", "radiogroup");
    for (const [key, name, note] of UNLINK_CHOICES) {
      const b = el("button", `kn-choice${d.notes === key ? " on" : ""}`);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(d.notes === key));
      b.append(el("span", "kn-radio"), el("b", "", name), el("small", "", note));
      b.addEventListener("click", () => ctx.hook.setUnlinkNotes(key));
      group.append(b);
    }
    out.push(group);
  }
  out.push(...errorLine(ctx), foot(ctx, "Lepas repo", () => void ctx.hook.confirmUnlink(), true));
  return out;
}

const NOTE_KINDS: readonly (readonly [KnowledgeKind, string])[] = [["contract", "Kontrak"], ["decision", "Keputusan"], ["rule", "Aturan"]];
const TITLE_MAX = 200;
const BODY_MAX = 4000;

function noteBox(ctx: KnowledgeCtx, d: Extract<KnowledgeDialog, { kind: "note" }>): HTMLElement[] {
  const { hook } = ctx;
  const n = d.draft;
  const row = (label: string, control: HTMLElement, top = false, id = "") => {
    const line = el("div", `kn-row${top ? " kn-top" : ""}`);
    const name = el("span", "", label);
    if (id) name.id = id;
    line.append(name, control);
    return line;
  };
  const title = el("input", "vin kn-wide");
  title.value = n.title;
  title.maxLength = TITLE_MAX;
  title.setAttribute("aria-label", "Judul catatan");
  title.addEventListener("input", () => hook.patchNote({ title: title.value }));
  const bodyWrap = el("div");
  const body = el("textarea", "vin kn-text");
  body.value = n.body;
  body.maxLength = BODY_MAX;
  body.placeholder = "Apa yang harus diketahui agen di repo lain. Singkat dan pasti.";
  // The walker leaves a textarea's own attributes alone: named by its row's label.
  body.setAttribute("aria-labelledby", "kn-note-body");
  const count = raw(el("small", "kn-count", `${n.body.length} / ${BODY_MAX}`));
  body.addEventListener("input", () => {
    hook.patchNote({ body: body.value });
    count.textContent = `${body.value.length} / ${BODY_MAX}`;
  });
  bodyWrap.append(body, count);
  const src = el("div", "kn-srcrow");
  const repo = el("select", "vsel");
  repo.setAttribute("aria-label", "Repo sumber");
  const none = el("option", "", "Tanpa sumber");
  none.value = "";
  repo.append(none);
  for (const r of ctx.s.view?.product?.repos ?? []) {
    const o = raw(el("option", "", r.name));
    o.value = r.path;
    repo.append(o);
  }
  // A note kept when its repo was unlinked still names that repo.
  if (n.repo && ![...repo.options].some((o) => o.value === n.repo)) {
    const o = raw(el("option", "", n.repo.split(/[\\/]/).pop()));
    o.value = n.repo;
    repo.append(o);
  }
  repo.value = n.repo;
  repo.addEventListener("change", () => hook.patchNote({ repo: repo.value, file: repo.value ? n.file : "" }, true));
  const file = el("input", "vin kn-wide");
  file.value = n.file;
  file.placeholder = "path/ke/file (opsional)";
  file.setAttribute("aria-label", "File sumber");
  file.disabled = !n.repo;
  file.addEventListener("input", () => hook.patchNote({ file: file.value }));
  src.append(repo, file);
  const out: HTMLElement[] = [];
  const proposal = !!d.id && !!ctx.s.view?.product?.proposals.some((x) => x.id === d.id);
  if (!d.id) {
    out.push(el("h2", "", "Tulis catatan bersama"), el("p", "", "Langsung dipakai agen di semua repo produk, tanpa menunggu. Dengan sumber, catatan ditandai saat file-nya berubah."));
  } else if (d.by && !proposal) {
    const by = el("div", "kn-by");
    by.append(el("span", "", "Dari"), raw(el("span", "", ` ${[d.by, d.from].filter(Boolean).join(" · ")}. `)), el("span", "", "Agen langsung memakai versi baru, dan catatan ditandai “diubah pemilik”."));
    out.push(el("h2", "", "Ubah catatan bersama"), by);
  } else if (d.by) {
    const by = el("div", "kn-by");
    by.append(el("span", "", "Diusulkan"), raw(el("span", "", ` ${[d.by, d.from].filter(Boolean).join(" · ")}. `)), el("span", "", "Setelah kamu ubah, tertulis “diubah pemilik”."));
    out.push(el("h2", "", "Ubah usulan sebelum disimpan"), by);
  } else {
    out.push(el("h2", "", "Ubah catatan bersama"), el("p", "", "Agen langsung memakai versi baru."));
  }
  out.push(
    row("Jenis", segment(NOTE_KINDS, n.kind, "Jenis catatan", (kind) => hook.patchNote({ kind }, true))),
    row("Judul", title),
    row("Isi", bodyWrap, true, "kn-note-body"),
    row("Sumber", src),
    ...errorLine(ctx),
    foot(ctx, proposal ? "Simpan & pakai" : "Simpan catatan", () => void hook.saveNote()),
  );
  return out;
}

/** The open dialog with its scrim, or nothing. */
export function knowledgeDialog(ctx: KnowledgeCtx): HTMLElement[] {
  const d = ctx.s.dialog;
  if (!d) return [];
  const scrim = el("div", "scrim");
  scrim.addEventListener("mousedown", () => ctx.hook.close());
  const box = el("div", `dlg kn-dlg kn-d-${d.kind}`);
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  // "Isi" is Body here and the kinds are singular, not as elsewhere.
  if (d.kind === "note") box.dataset.i18nCtx = "catatan";
  box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); ctx.hook.close(); } });
  box.append(...(d.kind === "link" ? linkBox(ctx, d) : d.kind === "repo" ? repoBox(ctx, d) : d.kind === "unlink" ? unlinkBox(ctx, d) : noteBox(ctx, d)));
  return [scrim, box];
}
