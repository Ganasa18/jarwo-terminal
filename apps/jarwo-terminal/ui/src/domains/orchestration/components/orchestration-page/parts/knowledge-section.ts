// Pengetahuan produk: the product's repos (each with its settings), whether
// agents read it, the agents' proposals, and the shared notes with a search
// over every repo. Note text, titles, repo and file names are content, so they
// are not translated. The dialogs are in knowledge-dialogs.ts.
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { segment } from "@shared/ui/atoms/segment/segment";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { button } from "@shared/ui/atoms/button/button";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { KnowledgeFileHit, KnowledgeKind, KnowledgeNote, KnowledgeProduct, KnowledgeRepo } from "@shared/api/knowledge-types";
import type { KnowledgeHook, KnowledgeState } from "../../../hooks/use-knowledge";
import { optionRow } from "../context";

export interface KnowledgeCtx {
  hook: KnowledgeHook;
  s: KnowledgeState;
}

export const ROLE_NAMES: Record<string, string> = { pc: "Aplikasi PC", mobile: "Aplikasi HP", backend: "Backend", frontend: "Frontend", web: "Web", library: "Library", other: "Lainnya", "": "Tanpa peran" };
const ROLE_MARK: Record<string, string> = { pc: "PC", mobile: "HP", backend: "BE", frontend: "FE", web: "WB", library: "LB" };
const KIND_NAMES: Record<KnowledgeKind, string> = { contract: "kontrak", decision: "keputusan", rule: "aturan" };
const KINDS: readonly (readonly [KnowledgeKind | "", string])[] = [["", "Semua"], ["contract", "Kontrak"], ["decision", "Keputusan"], ["rule", "Aturan"]];

/** Content the i18n walker must leave alone. */
export function raw<T extends HTMLElement>(node: T): T {
  node.dataset.noI18n = "";
  return node;
}

export function act(label: string, run: () => void, aria = "", primary = false): HTMLButtonElement {
  const b = el("button", `btn ${primary ? "sm" : "ghost"} mem-act`, label);
  b.type = "button";
  if (aria) b.setAttribute("aria-label", aria);
  b.addEventListener("click", run);
  return b;
}

/** "2 menit lalu" and the like, as the i18n patterns know them. */
function ago(ms: number): string {
  const min = Math.floor((Date.now() - ms) / 60_000);
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} menit lalu`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} jam lalu`;
  return `${Math.floor(min / (24 * 60))} hari lalu`;
}

function indexPill(r: KnowledgeRepo): HTMLElement {
  if (r.missing) return pill("folder tidak ada", "warn");
  if (r.indexing) return pill(r.pending ? `mengindeks ${r.pending} file berubah` : "mengindeks…", "info");
  if (r.error) return pill("gagal mengindeks", "warn");
  if (r.paused) return pill("indeks dijeda", "off");
  if (!r.indexed_ms) return pill("belum terindeks", "off");
  return pill(`terindeks · ${ago(r.indexed_ms)}`, "ok");
}

function repoRow(ctx: KnowledgeCtx, r: KnowledgeRepo): HTMLElement {
  const row = el("div", "kn-repo");
  const mark = raw(el("span", "kn-ic", ROLE_MARK[r.role] ?? r.name.slice(0, 2).toUpperCase()));
  mark.setAttribute("aria-hidden", "true");
  const text = el("div", "kn-t");
  const sub = el("small");
  sub.append(el("span", "", ROLE_NAMES[r.role] ?? r.role), raw(el("span", "", " · ")), el("span", "", `${r.files.toLocaleString()} file`));
  text.append(raw(el("b", "", r.name)), sub);
  const side = el("div", "kn-side");
  side.append(indexPill(r), act("Atur", () => ctx.hook.openRepo(r.path), `Atur ${r.name}`));
  row.append(mark, text, side);
  return row;
}

function productTile(ctx: KnowledgeCtx, p: KnowledgeProduct): HTMLElement {
  const t = tile("", p.repos.map((r) => repoRow(ctx, r)), act("+ Tautkan repo", () => ctx.hook.openLink()));
  t.querySelector(".h > span")!.append(el("span", "", "Produk:"), raw(el("span", "", ` ${p.name}`)));
  return t;
}

function agentsTile(ctx: KnowledgeCtx, p: KnowledgeProduct): HTMLElement {
  return tile("Untuk agen", [
    optionRow(
      "Agen bisa membaca pengetahuan produk",
      "Agen di repo mana pun dalam produk ini bisa mencari catatan bersama dan file repo lain. Hanya petunjuk: kode tetap dibaca langsung dari repo.",
      toggle(p.enabled, "Agen bisa membaca pengetahuan produk", (on) => void ctx.hook.setEnabled(on)),
    ),
  ]);
}

/** Where a note came from: "ditulis pemilik", its repo, file and card, and "diubah pemilik" when the owner changed an agent's note. */
function source(n: KnowledgeNote): HTMLElement {
  const src = el("span", "kn-src");
  const owner = !n.by;
  const where = [n.repo_name, n.file, n.card].filter(Boolean).join(" · ");
  if (owner) src.append(el("span", "", "ditulis pemilik"));
  if (where) src.append(raw(el("span", "", owner ? ` · ${where}` : where)));
  if (!owner && n.edited) src.append(raw(el("span", "", " · ")), el("span", "", "diubah pemilik"));
  return src;
}

function proposalsTile(ctx: KnowledgeCtx, p: KnowledgeProduct): HTMLElement | null {
  if (!p.proposals.length) return null;
  const rows = p.proposals.map((n) => {
    const row = el("div", "kn-prop");
    const acts = el("div", "kn-acts");
    // "Simpan" here keeps a proposal ("Keep"), not "Save" as elsewhere.
    acts.dataset.i18nCtx = "usulan";
    acts.append(act("Simpan", () => void ctx.hook.note(n.id, "keep"), `Simpan ${n.id}`, true), act("Ubah", () => ctx.hook.openEdit(n.id), `Ubah ${n.id}`), act("Tolak", () => void ctx.hook.note(n.id, "reject"), `Tolak ${n.id}`));
    row.append(raw(el("b", "", n.title)), source(n), acts);
    return row;
  });
  rows.push(el("p", "kn-hint", "Agen mengusulkan catatan saat kartu selesai. Agen lain baru melihatnya setelah kamu simpan."));
  return tile("Usulan dari agen", rows, pill(`${p.proposals.length} menunggu`, "warn"));
}

function noteRow(ctx: KnowledgeCtx, n: KnowledgeNote, hit: boolean): HTMLElement {
  const open = ctx.s.open.includes(n.id);
  const off = n.status !== "active";
  const row = el("div", `kn-note${hit ? " hit" : ""}${open ? " open" : ""}${off ? " off" : ""}`);
  const title = raw(el("button", "kn-title", n.title));
  title.type = "button";
  title.setAttribute("aria-expanded", String(open));
  title.addEventListener("click", () => ctx.hook.toggleNote(n.id));
  const tags = el("div", "tags");
  tags.append(pill(KIND_NAMES[n.kind], "info"));
  if (n.stale && !open) tags.append(pill("sumber berubah", "warn"));
  if (n.status === "archived") tags.append(pill("diarsipkan", "off"));
  if (n.status === "forgotten") tags.append(pill("dilupakan", "off"));
  if (!off) {
    const change = act("Ubah", () => ctx.hook.openEdit(n.id), "Ubah catatan");
    change.dataset.i18nCtx = "usulan";
    tags.append(change);
  }
  tags.append(off ? act("Pulihkan", () => void ctx.hook.note(n.id, "restore"), "Pulihkan catatan") : act("Lupakan", () => void ctx.hook.note(n.id, "forget"), "Lupakan catatan"));
  row.append(title, source(n), tags);
  if (!open) return row;
  row.append(raw(el("p", "kn-body", n.body)));
  if (n.stale) {
    const warn = el("div", "kn-warn");
    const acts = el("div", "kn-acts");
    acts.append(act("Perbarui dari sumber", () => void ctx.hook.note(n.id, "refresh"), "", true), act("Tetap pakai", () => void ctx.hook.note(n.id, "accept")));
    warn.append(el("span", "", "Sumber berubah sejak catatan ini dibuat."), acts);
    row.append(warn);
  }
  const used = el("div", "kn-used");
  if (n.last_read) used.append(el("span", "", "Terakhir dibaca agen:"), raw(el("span", "", ` ${n.last_read.agent} · ${n.last_read.repo.split(/[\\/]/).pop()}`)));
  else used.append(el("span", "", "Belum pernah dibaca agen."));
  if (n.reads_today) used.append(el("span", "", `${n.reads_today} kali hari ini`));
  row.append(used);
  return row;
}

function fileRow(f: KnowledgeFileHit): HTMLElement {
  const row = el("div", "kn-note kn-file");
  const src = el("span", "kn-src");
  src.append(raw(el("span", "", `${f.repo_name} · `)), el("span", "", `${f.count} baris cocok`));
  const tags = el("div", "tags");
  tags.append(pill("file", "off"));
  row.append(raw(el("b", "", f.file)), src, tags);
  if (f.lines.length) row.append(raw(el("pre", "kn-lines", f.lines.map(([n, t]) => `${n}  ${t}`).join("\n"))));
  return row;
}

function notesTile(ctx: KnowledgeCtx, p: KnowledgeProduct): HTMLElement {
  const { s, hook } = ctx;
  const find = el("input", "vin");
  find.type = "search";
  find.placeholder = "Cari di semua repo produk: kontrak, keputusan, nama file";
  find.setAttribute("aria-label", "Cari pengetahuan produk");
  find.maxLength = 512;
  find.value = s.query;
  find.addEventListener("input", () => hook.setQuery(find.value));
  const tools = el("div", "kn-tools");
  tools.append(find, segment(KINDS, s.kind, "Jenis catatan", (k) => hook.setKind(k)));
  const body: HTMLElement[] = [tools];
  const searching = s.query.trim() !== "" && s.found !== null;
  const notes = searching ? s.found!.notes : p.notes.filter((n) => !s.kind || n.kind === s.kind);
  const files = searching ? s.found!.files : [];
  body.push(...notes.map((n) => noteRow(ctx, n, searching)), ...files.map(fileRow));
  if (!notes.length && !files.length) body.push(el("p", "sp-dim", searching ? "Tidak ada yang cocok." : "Belum ada catatan bersama. Agen mengusulkannya saat kartu selesai."));
  const count = searching ? `${notes.length + files.length} cocok` : `${p.notes.length} catatan`;
  const side = el("div", "kn-head");
  side.append(act("+ Tulis catatan", () => hook.openWrite()), pill(count, "off"));
  return tile("Catatan bersama", body, side);
}

/** The page when the workspace is in no product yet. */
function emptyTile(ctx: KnowledgeCtx): HTMLElement {
  return tile("Belum tertaut ke produk", [
    el("p", "", "Tautkan repo yang satu produk, misalnya aplikasi PC, aplikasi HP dan backend-nya. Agen di tiap repo lalu bisa mencari kontrak, keputusan dan file repo lain."),
    button("Tautkan repo", () => ctx.hook.openLink(), { primary: true }),
  ]);
}

export function knowledgeSection(ctx: KnowledgeCtx): HTMLElement[] {
  const { s } = ctx;
  const out: HTMLElement[] = [];
  if (s.error && !s.dialog) {
    const notice = el("p", "flow-error", s.error);
    notice.setAttribute("role", "alert");
    out.push(notice);
  }
  if (!s.view) return [...out, el("p", "sp-dim", "Memuat pengetahuan produk…")];
  const p = s.view.product;
  if (!p) return [...out, emptyTile(ctx)];
  const cols = el("div", "kn-cols");
  const left = el("div", "kn-col");
  const right = el("div", "kn-col");
  left.append(productTile(ctx, p), agentsTile(ctx, p));
  const proposals = proposalsTile(ctx, p);
  if (proposals) right.append(proposals);
  right.append(notesTile(ctx, p));
  cols.append(left, right);
  return [...out, cols];
}
