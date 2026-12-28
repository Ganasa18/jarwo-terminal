// The agent's edits beside the conversation, as Copilot shows them: every
// file with its changed parts in colour, each to accept or to put back. The
// edits are in the files already. The bar over the message box says how many
// wait, and opens it.
import { el, reconcile } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { AgentEdits } from "../../../hooks/use-agent-edits";
import { baseName } from "../../../model/chat-model";
import { editKey, paint, patchParts, waiting, type AgentEdit, type EditDiff, type PatchPart } from "../../../model/edits";

const I = {
  check: "M5 12l5 5 9-10", undo: "M4 9h10a5 5 0 0 1 0 10h-3|M8 5L4 9l4 4", down: "M6 9l6 6 6-6", right: "M9 6l6 6-6 6",
  up: "M6 15l6-6 6 6", close: "M6 6l12 12|M18 6L6 18", warn: "M12 3l10 18H2z|M12 10v5|M12 18h.01",
};
/** Files whose code shows without a click. */
const OPEN = 3;
/** Lines drawn at once per part; the rest behind a button. */
const LINES = 400;
const WAIT = "Agen masih bekerja. Kembalikan setelah selesai.";

export function editCounts(add: number, del: number): HTMLElement {
  const box = el("span", "ed-n no-i18n");
  if (add) box.append(el("b", "", `+${add}`));
  if (del) box.append(el("u", "", `−${del}`));
  return box;
}

function button(text: string, look: string, path: string, onclick: () => void): HTMLButtonElement {
  const b = el("button", `ed-b ${look}`.trim());
  b.type = "button";
  if (path) b.append(icon(path));
  b.append(el("span", "", text));
  b.onclick = onclick;
  return b;
}

function iconButton(label: string, path: string, onclick: () => void): HTMLButtonElement {
  const b = el("button", "ed-i");
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.append(icon(path));
  b.onclick = onclick;
  return b;
}

function codeLines(part: PatchPart, path: string): HTMLElement {
  const box = el("div", "ed-c no-i18n");
  const inner = box.appendChild(el("div", "ed-lines"));
  const rows = (from: number, to: number) => part.lines.slice(from, to).map((line) => {
    const row = el("div", line.kind === "+" ? "l a" : line.kind === "-" ? "l d" : "l");
    const code = el("code");
    for (const token of paint(line.text, path)) code.append(token.as ? el("i", `c-${token.as}`, token.text) : token.text);
    row.append(el("em"), el("span", "", String(line.no)), code);
    return row;
  });
  inner.append(...rows(0, LINES));
  const rest = part.lines.length - LINES;
  if (rest <= 0) return box;
  const more = button(rest === 1 ? "1 baris lagi" : `${rest} baris lagi`, "plain ed-rest", I.down, () => {
    more.remove();
    inner.append(...rows(LINES, part.lines.length));
  });
  const wrap = el("div");
  wrap.append(box, more);
  return wrap;
}

export interface EditsReviewHost {
  edits: AgentEdits;
  busy(): boolean;
  openFile(path: string): void;
  openGit(): void;
  /** Shown or gone: the chat makes room. */
  toggled(open: boolean): void;
}

type View = { diff: EditDiff | null; error: string } | null;

export class EditsReview {
  readonly bar = el("div", "ed-bar");
  readonly panel = el("section", "ed");
  private readonly sub = el("p");
  private readonly body = el("div", "ed-body");
  private readonly at = el("span", "ed-at");
  private readonly foot = el("footer");
  private readonly rest = el("span", "ed-all");
  private readonly steps: HTMLButtonElement[];
  private sections = new Map<string, { look: string; node: HTMLElement }>();
  /** Files the owner opened or folded. */
  private folds = new Map<string, boolean>();
  /** Files shown open at first: they stay so when the list gets shorter. */
  private first = new Set<string>();
  /** Files whose newer edits are shown. */
  private newer = new Set<string>();
  /** The part the arrows stand on: its place among those that wait. */
  private place = 0;
  /** The file to stay at until its code is here. */
  private target = "";
  /** Until then the view scrolls because of the arrows, not the owner. */
  private steered = 0;
  private barLook = "";
  shown = false;

  constructor(private host: EditsReviewHost) {
    this.bar.hidden = true;
    this.panel.setAttribute("aria-label", "Perubahan dari agen");
    const head = el("header");
    const words = el("div");
    words.append(el("h3", "", "Perubahan dari agen"), this.sub);
    head.append(words, el("span", "fill"), iconButton("Tutup", I.close, () => this.close()));
    this.steps = [iconButton("Bagian sebelumnya", I.up, () => this.step(-1)), iconButton("Bagian berikutnya", I.down, () => this.step(1))];
    this.foot.append(...this.steps, this.at, el("span", "fill"), this.rest);
    this.panel.append(head, this.body, this.foot);
    this.panel.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      this.close();
    });
    this.body.addEventListener("scroll", () => { if (performance.now() > this.steered) this.standing(); }, { passive: true });
  }

  /** At `edit`'s file when one is named. */
  open(edit?: AgentEdit): void {
    if (edit) this.folds.set(editKey(edit), true);
    if (!this.shown) {
      this.shown = true;
      this.first = new Set(edit ? [] : waiting(this.host.edits.list).slice(0, OPEN).map(editKey));
      this.host.toggled(true);
      this.host.edits.refresh();
    }
    if (edit) this.target = editKey(edit);
    this.draw();
  }

  close(): void {
    if (!this.shown) return;
    this.shown = false;
    this.sections.clear();
    this.body.replaceChildren();
    this.host.toggled(false);
    this.draw();
  }

  draw(): void {
    const { edits } = this.host;
    const { list } = edits;
    if (this.shown && !list.files.length) return this.close();
    this.drawBar();
    if (!this.shown) return;
    const open = waiting(list);
    const decided = list.files.filter((f) => f.did).length;
    this.sub.textContent = list.locked ? "Dikerjakan untuk kartu Kanban. Keputusannya di papan."
      : !decided ? "Sudah diterapkan ke file. Kembalikan yang tidak kamu mau."
      : open.length ? `${decided} dari ${decided + open.length} file sudah diputuskan` : "Semua sudah diputuskan";
    const next = new Map<string, { look: string; node: HTMLElement }>();
    let places = 0;
    for (const edit of list.files) {
      const key = editKey(edit);
      const unfolded = this.folds.get(key) ?? (!edit.did && this.first.has(key));
      if (key === this.target && !edit.did && !edit.running) this.place = places;
      const view = unfolded ? edits.diff(edit) : null;
      const look = JSON.stringify([edit, unfolded, list.locked, this.host.busy(), edits.deciding, this.newer.has(key), places, view?.error, view?.diff]);
      const old = this.sections.get(key);
      next.set(key, old?.look === look ? old : { look, node: this.section(edit, key, unfolded, view, places) });
      if (!edit.did && !edit.running) places += Math.max(1, edit.parts);
    }
    this.sections = next;
    const rows = [...next.values()].map((s) => s.node);
    if (edits.others) rows.push(this.others(edits.others));
    const top = this.body.scrollTop;
    reconcile(this.body, rows);
    this.body.scrollTop = top;
    if (this.target) {
      this.steered = performance.now() + 400;
      next.get(this.target)?.node.scrollIntoView({ block: "start" });
      // Its code has no height until it is here.
      const edit = list.files.find((f) => editKey(f) === this.target);
      if (!edit || edits.diff(edit).diff) this.target = "";
    }
    this.drawFoot();
  }

  private drawBar(): void {
    const { list, deciding } = this.host.edits;
    const open = waiting(list);
    const files = open.length ? open : list.files.filter((f) => f.running);
    const busy = this.host.busy();
    const look = JSON.stringify([files.map((f) => [f.add, f.del, f.can_revert]), !!open.length, list.locked, busy, deciding, this.shown]);
    if (look === this.barLook) return;
    this.barLook = look;
    this.bar.hidden = !files.length;
    if (!files.length) return this.bar.replaceChildren();
    const n = files.length, one = n === 1;
    const text = !open.length ? (one ? "1 file sedang diubah" : `${n} file sedang diubah`)
      : list.locked ? (one ? "1 file diubah agen" : `${n} file diubah agen`)
      : one ? "1 file menunggu keputusanmu" : `${n} file menunggu keputusanmu`;
    const sum = (k: "add" | "del") => files.reduce((all, f) => all + f[k], 0);
    this.bar.replaceChildren(el("b", "", text), editCounts(sum("add"), sum("del")), el("span", "fill"));
    if (this.shown) return;
    if (open.length && !list.locked && !busy) this.bar.append(...this.all("Kembalikan semua", "Terima semua", false));
    this.bar.append(button("Tinjau", "pri", "", () => this.open()));
  }

  /** The two buttons for everything that is open. */
  private all(back: string, keep: string, main: boolean): HTMLButtonElement[] {
    const { edits } = this.host;
    const revert = button(back, main ? "" : "plain", main ? I.undo : "", () => void edits.decide("revert"));
    const accept = button(keep, main ? "pri" : "", main ? I.check : "", () => void edits.decide("keep"));
    revert.disabled = edits.deciding || this.host.busy() || !waiting(edits.list).some((f) => f.can_revert);
    accept.disabled = edits.deciding;
    if (this.host.busy()) revert.title = WAIT;
    return [revert, accept];
  }

  private drawFoot(): void {
    const { list } = this.host.edits;
    const open = waiting(list);
    const places = open.reduce((n, f) => n + Math.max(1, f.parts), 0);
    this.place = Math.min(this.place, Math.max(0, places - 1));
    this.foot.hidden = !open.length;
    this.at.textContent = places ? `Bagian ${this.place + 1} dari ${places}` : "";
    this.steps[0].disabled = this.place <= 0;
    this.steps[1].disabled = this.place >= places - 1;
    const some = list.files.some((f) => f.did || f.touched);
    this.rest.replaceChildren(...(list.locked ? [] : some ? this.all("Kembalikan sisanya", "Terima sisanya", true) : this.all("Kembalikan semua", "Terima semua", true)));
    this.mark();
  }

  private mark(): void {
    for (const part of this.body.querySelectorAll<HTMLElement>(".ed-part")) part.classList.toggle("hot", part.dataset.at === String(this.place));
  }

  /** To the part before or after, opening its file when it is folded. */
  private step(by: number): void {
    this.place = Math.max(0, this.place + by);
    let first = 0;
    for (const edit of waiting(this.host.edits.list)) {
      const parts = Math.max(1, edit.parts);
      if (this.place >= first + parts) {
        first += parts;
        continue;
      }
      const key = editKey(edit);
      const part = this.sections.get(key)?.node.querySelector<HTMLElement>(`.ed-part[data-at="${this.place}"]`);
      this.folds.set(key, true);
      // A file's first part with the file's name over it; the others under the name that stays.
      if (this.place === first || !part) this.target = key;
      this.draw();
      this.steered = performance.now() + 400;
      if (this.place !== first && part) this.body.scrollTop += part.getBoundingClientRect().top - this.body.getBoundingClientRect().top - 46;
      return;
    }
  }

  /** Which part the owner scrolled to. */
  private standing(): void {
    const top = this.body.getBoundingClientRect().top + 90;
    let at = 0;
    for (const part of this.body.querySelectorAll<HTMLElement>(".ed-part[data-at]")) if (part.getBoundingClientRect().top <= top) at = Number(part.dataset.at);
    if (at === this.place) return;
    this.place = at;
    this.drawFoot();
  }

  /** A button that decides: off while another decision is on its way, and what writes to files while the agent works. */
  private act(text: string, look: string, path: string, writes: boolean, run: () => void): HTMLButtonElement {
    const b = button(text, look, path, run);
    const off = writes && this.host.busy();
    b.disabled = off || this.host.edits.deciding;
    if (off) b.title = WAIT;
    return b;
  }

  private section(edit: AgentEdit, key: string, unfolded: boolean, view: View, first: number): HTMLElement {
    const node = el("section", edit.did ? "over" : "");
    node.append(this.fileHead(edit, key, unfolded));
    if (!unfolded) return node;
    if (edit.changed) node.append(this.warning(key, edit, view?.diff?.newer));
    if (!view?.diff) {
      node.append(el("p", "ed-note", view?.error || "Memuat…"));
      return node;
    }
    const { diff } = view;
    const parts = patchParts(diff.patch);
    parts.forEach((part, index) => {
      const box = el("div", "ed-part");
      if (!edit.did && !edit.running) box.dataset.at = String(first + index);
      if (edit.state !== "new" || parts.length > 1) box.append(this.partHead(edit, part, index, diff.stamp, diff.parts && parts.length > 1 && !this.host.edits.list.locked));
      box.append(codeLines(part, edit.path));
      node.append(box);
    });
    if (diff.hidden) node.append(el("p", "ed-note", "Isi file ini tidak ditampilkan karena bisa berisi rahasia."));
    else if (!parts.length) node.append(el("p", "ed-note", "File kosong."));
    if (diff.truncated) {
      const note = el("div", "ed-note");
      note.append(el("span", "", "Perubahan ini terlalu besar untuk ditampilkan semua."), button("Buka file", "plain", "", () => this.host.openFile(edit.path)));
      node.append(note);
    }
    return node;
  }

  private fileHead(edit: AgentEdit, key: string, unfolded: boolean): HTMLElement {
    const { edits } = this.host;
    const head = el("div", "ed-f");
    const fold = el("button", "ed-tg");
    fold.type = "button";
    fold.title = edit.path;
    fold.setAttribute("aria-expanded", String(unfolded));
    const note = edit.running ? "sedang dikerjakan" : edit.outside ? "di luar folder sesi" : edit.state === "new" ? "file baru" : edit.state === "gone" ? "file dihapus" : "";
    fold.append(icon(unfolded ? I.down : I.right), el("b", "no-i18n", baseName(edit.path)),
      note ? el("span", "ed-d", note) : el("span", "ed-d no-i18n", edit.path.split("/").slice(0, -1).join("/")));
    fold.onclick = () => { this.folds.set(key, !unfolded); this.draw(); };
    head.append(fold, editCounts(edit.add, edit.del), el("span", "fill"));
    if (edit.running || edits.list.locked) return head;
    const decide = (action: "keep" | "revert" | "undo", force = false) => {
      this.folds.delete(key);
      if (action === "undo") this.first.add(key);
      void edits.decide(action, { path: edit.path, ...(action === "undo" ? {} : { stamp: edit.stamp, force }) });
    };
    const undo = this.act("Batalkan", "plain", "", edit.can_revert, () => decide("undo"));
    if (edit.did) {
      const kept = edit.did === "kept";
      const state = el("span", kept ? "ed-st ok" : "ed-st");
      state.dataset.i18nCtx = "editan";
      state.append(icon(kept ? I.check : I.undo), el("span", "", kept ? "Diterima" : "Dikembalikan"));
      head.append(state, undo);
      return head;
    }
    if (edit.touched) head.append(undo);
    if (edit.can_revert) head.append(this.act("Kembalikan", "", I.undo, true, () => {
      if (!edit.changed || unfolded) return decide("revert", edit.changed);
      // The newer edits go too: that is said first, in the open file.
      this.folds.set(key, true);
      this.draw();
    }));
    head.append(this.act("Terima", "ok", I.check, false, () => decide("keep")));
    return head;
  }

  private partHead(edit: AgentEdit, part: PatchPart, index: number, stamp: string, own: boolean): HTMLElement {
    const { edits } = this.host;
    const bar = el("div", "ed-p");
    const where = el("span", "ed-w");
    where.append(el("span", "", `Baris ${part.line}`));
    if (part.title) where.append(el("span", "no-i18n", ` · ${part.title.replace(/\s*[{:(]\s*$/, "")}`));
    bar.append(where);
    if (!own) return bar;
    const both = el("span", "ed-pa");
    const on = { path: edit.path, part: index, stamp };
    both.append(this.act("Kembalikan bagian ini", "", I.undo, true, () => void edits.decide("revert", on)), this.act("Terima", "", I.check, false, () => void edits.decide("keep", on)));
    bar.append(both);
    return bar;
  }

  private warning(key: string, edit: AgentEdit, newer = ""): HTMLElement {
    const box = el("div");
    const note = el("div", "ed-warn");
    note.append(icon(I.warn), el("span", "", "File ini berubah lagi setelah agen selesai. Mengembalikannya juga menghapus editan barumu."));
    box.append(note);
    if (!newer) return box;
    const open = this.newer.has(key);
    note.append(button(open ? "Tutup editannya" : "Lihat editannya", "plain", "", () => {
      if (!this.newer.delete(key)) this.newer.add(key);
      this.draw();
    }));
    if (open) {
      box.className = "ed-newer";
      for (const part of patchParts(newer)) box.append(codeLines(part, edit.path));
    }
    return box;
  }

  private others(count: number): HTMLElement {
    const box = el("div", "ed-note");
    box.append(icon(ICONS.branch), el("span", "", count === 1 ? "1 file lain juga berubah menurut Git, lewat perintah atau diedit sendiri." : `${count} file lain juga berubah menurut Git, lewat perintah atau diedit sendiri.`),
      button("Buka Git", "plain", "", () => this.host.openGit()));
    return box;
  }
}
