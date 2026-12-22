// Memori agen: whether agents get the history of finished cards, and what
// they can find there, with a way to make them forget a note or a whole card.
// The notes are shown as plain text; they are agents' words, not instructions.
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { MemoryCard, MemoryNote } from "@shared/api/types";
import { optionRow, type OrchCtx } from "../context";

/** Notes shown per card before "Tampilkan semua". */
const SHOWN = 2;

export function memorySection(ctx: OrchCtx): HTMLElement[] {
  const s = ctx.s.settings!;
  const use = tile("Riwayat untuk agen", [
    optionRow(
      "Pakai riwayat kartu selesai",
      "Reviewer membaca catatan terakhir kartunya, dan agen bisa mencari kartu lama lewat kanban_baca. Riwayat hanya petunjuk: agen tetap wajib memeriksa sendiri.",
      toggle(s.memory, "Pakai riwayat kartu selesai", (on) => ctx.hook.change({ memory: on })),
    ),
  ]);
  return [use, listTile(ctx)];
}

function listTile(ctx: OrchCtx): HTMLElement {
  const { memory, memoryQuery, memoryError } = ctx.s;
  const search = el("input", "vin mem-find");
  search.type = "search";
  search.placeholder = "Cari seperti agen mencari: kode, judul, atau kata di catatan";
  search.setAttribute("aria-label", "Cari riwayat");
  search.maxLength = 512;
  search.value = memoryQuery;
  search.addEventListener("input", () => ctx.hook.searchMemory(search.value));
  const body: HTMLElement[] = [search];
  if (!ctx.s.settings!.memory) body.push(el("p", "mem-off", "Riwayat sedang mati: agen tidak melihat apa pun di bawah ini."));
  if (memoryError) body.push(el("p", "flow-error", memoryError));
  else if (!memory) body.push(el("p", "sp-dim", "Memuat riwayat…"));
  else if (!memory.cards.length) body.push(el("p", "sp-dim", memoryQuery.trim() ? "Tidak ada kartu yang cocok." : "Belum ada kartu selesai di workspace ini."));
  else body.push(...memory.cards.map((c) => cardRow(ctx, c)));
  const count = memory ? pill(memory.total > memory.cards.length ? `${memory.cards.length} dari ${memory.total} kartu` : `${memory.total} kartu`, "off") : undefined;
  return tile("Yang diingat agen", body, count);
}

function cardRow(ctx: OrchCtx, c: MemoryCard): HTMLElement {
  const key = `${c.blueprint}/${c.id}`;
  const row = el("div", `mem-card${c.forgotten ? " off" : ""}`);
  const head = el("div", "mem-head");
  const text = el("div", "mem-title");
  const where = el("small", "", `${c.blueprint} · ${c.id} · ${new Date(c.updated_ms).toLocaleDateString()}`);
  where.dataset.noI18n = "";
  const title = el("b", "", c.title);
  title.dataset.noI18n = "";
  text.append(title, where);
  head.append(text);
  if (c.forgotten) head.append(pill("dilupakan", "off"));
  head.append(action(c.forgotten ? "Pulihkan" : "Lupakan kartu", `${c.forgotten ? "Pulihkan" : "Lupakan"} ${c.id}`, () => ctx.hook.forget(c, "", !c.forgotten)));
  row.append(head);
  if (c.forgotten) return row;
  const all = ctx.s.memoryOpen.includes(key);
  const picked = all ? c.notes : c.notes.filter((n, i) => n.hit || i >= c.notes.length - SHOWN);
  for (const n of picked) row.append(noteRow(ctx, c, n));
  if (picked.length < c.notes.length) {
    const more = el("button", "mem-more", `Tampilkan semua catatan (${c.notes.length})`);
    more.type = "button";
    more.addEventListener("click", () => ctx.hook.toggleMemoryCard(key));
    row.append(more);
  }
  return row;
}

function noteRow(ctx: OrchCtx, c: MemoryCard, n: MemoryNote): HTMLElement {
  const row = el("div", `mem-note${n.forgotten ? " off" : ""}${n.hit ? " hit" : ""}`);
  const text = el("p", "", n.text);
  text.dataset.noI18n = "";
  const tags = el("div", "mem-tags");
  if (n.evidence) tags.append(pill(n.evidence === "qa" ? "hasil QA" : "hasil Review", "ok"));
  if (n.hit) tags.append(pill("cocok", "info"));
  if (n.forgotten) tags.append(pill("dilupakan", "off"));
  tags.append(action(n.forgotten ? "Pulihkan" : "Lupakan", n.forgotten ? "Pulihkan catatan" : "Lupakan catatan", () => ctx.hook.forget(c, n.ref, !n.forgotten)));
  row.append(text, tags);
  return row;
}

function action(label: string, aria: string, run: () => void): HTMLButtonElement {
  const b = el("button", "btn ghost mem-act", label);
  b.type = "button";
  b.setAttribute("aria-label", aria);
  b.addEventListener("click", run);
  return b;
}
