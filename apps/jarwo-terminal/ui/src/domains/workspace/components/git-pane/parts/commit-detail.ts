// The commit picked in Riwayat: its whole message, who wrote it and when,
// its hash, the files it changed (each opens its diff), and what can be
// done from it: a branch from here, cherry-pick, revert (asked twice).
import type { GitView } from "../../../hooks/use-git";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { GitCtx } from "../context";
import { authorMark } from "../../../helpers/author-mark";
import { fileRow } from "../../../helpers/diff-block";
import { diffViewer } from "../../diff-viewer";

const COPY = "M8 8h12v12H8z|M4 16V4h12";
const CHERRY = "M7 17a3 3 0 1 0 0 .1z|M17 17a3 3 0 1 0 0 .1z|M7 14c1-6 4-9 8-10|M17 14c0-5-1-8-2-10";
const UNDO = "M9 14L4 9l5-5|M4 9h11a5 5 0 0 1 0 10h-3";
const BACK = "M15 6l-6 6 6 6";

export function commitDetail(ctx: GitCtx) {
  const { hook } = ctx;
  const root = el("div", "gitp-detail");
  /** A second click within a few seconds confirms (revert, cherry-pick). */
  let armed = "";
  let armTimer = 0;
  /** The "Branch dari sini" name box, kept while it is open. */
  const nameRow = el("div", "gitp-row gitp-name-row");
  const name = el("input", "gitp-input mono no-i18n");
  name.placeholder = "nama-branch-baru";
  name.spellcheck = false;
  let naming = "";
  name.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && name.value.trim()) {
      void hook.branchFrom(naming, name.value.trim());
      naming = "";
      hook.state.notify();
    } else if (e.key === "Escape") {
      naming = "";
      hook.state.notify();
    }
  });
  let drawn = "";
  const viewer = diffViewer({ store: ctx.store, view: ctx.detailView });
  const back = action(BACK, "Kembali ke commit", () => void hook.pick(hook.state.value.hash), "gitp-link gitp-back");

  function arm(key: string, run: () => void, b: HTMLButtonElement, label: string): void {
    if (armed === key) {
      armed = "";
      run();
      return;
    }
    armed = key;
    b.lastElementChild!.textContent = label;
    clearTimeout(armTimer);
    armTimer = window.setTimeout(() => {
      armed = "";
      drawn = "";
      hook.state.notify();
    }, 3500);
  }

  function action(path: string, text: string, run: (b: HTMLButtonElement) => void, cls = "btn"): HTMLButtonElement {
    const b = el("button", cls);
    b.type = "button";
    b.append(icon(path), el("span", "", text));
    b.addEventListener("click", () => run(b));
    return b;
  }

  function update(v: GitView): void {
    const d = v.detail;
    root.classList.toggle("file", !!(d && v.detailFile));
    if (d && v.detailFile) {
      // A file of the commit: the viewer (it keeps its scroll across redraws).
      if (root.lastElementChild !== viewer.root) root.replaceChildren(back, viewer.root);
      const repo = v.status?.root ?? ctx.folder;
      ctx.detailView.show(repo, v.detailFile, false);
      viewer.update({ root: repo, path: v.detailFile, diff: v.detailDiff, loading: !v.detailDiff, badge: d.hash.slice(0, 7), commit: true, who: authorMark(ctx.store, d), tools: false });
      drawn = "";
      return;
    }
    const key = JSON.stringify([v.hash, !!d, v.detailFile, v.detailDiff.length, naming, v.busy]);
    if (key === drawn) return;
    drawn = key;
    if (!v.hash) return void root.replaceChildren(el("div", "gitp-loading", "Pilih commit di kiri."));
    if (!d) return void root.replaceChildren(el("div", "gitp-loading", "Memuat commit…"));
    const title = el("div", "gitp-d-title no-i18n", d.subject);
    const body = d.body ? el("pre", "gitp-d-body no-i18n", d.body) : null;
    const meta = el("div", "gitp-meta");
    const who = el("div", "");
    who.append(authorMark(ctx.store, d), el("span", "no-i18n", d.author), el("small", "no-i18n", d.email));
    const when = el("div", "");
    when.append(el("span", "no-i18n", new Date(d.time * 1000).toLocaleString()));
    const hash = el("div", "");
    const copy = el("button", "gitp-icon sm");
    copy.type = "button";
    copy.title = "Salin hash";
    copy.append(icon(COPY));
    copy.addEventListener("click", () => void navigator.clipboard.writeText(d.hash));
    hash.append(el("code", "no-i18n", d.hash.slice(0, 10)), copy);
    if (d.parents.length) hash.append(el("span", "", d.parents.length > 1 ? "gabungan dari" : "induk"), ...d.parents.map((p) => el("code", "no-i18n", p.slice(0, 7))));
    meta.append(who, when, hash);
    const add = d.files.reduce((n, f) => n + f.add, 0);
    const del = d.files.reduce((n, f) => n + f.del, 0);
    const label = el("div", "gitp-label");
    label.append(el("span", "", `${d.files.length} file`), el("span", "add no-i18n", ` +${add}`), el("span", "del no-i18n", ` −${del}`));
    const files = el("div", "gitp-d-files");
    for (const f of d.files) files.append(fileRow(f, false, () => void hook.pickDetailFile(f.path)));
    const acts = el("div", "gitp-d-acts");
    const busy = !!v.busy;
    const branch = action(ICONS.branch, "Branch dari sini", () => {
      naming = d.hash;
      drawn = "";
      hook.state.notify();
      name.value = "";
      name.focus();
    });
    const pick = action(CHERRY, "Cherry-pick", (b) => arm(`pick:${d.hash}`, () => void hook.cherryPick(d.hash), b, "Yakin? Klik lagi"));
    const revert = action(UNDO, "Revert", (b) => arm(`revert:${d.hash}`, () => void hook.revert(d.hash), b, "Yakin? Klik lagi"), "btn danger");
    pick.title = "Ambil perubahan commit ini ke branch sekarang";
    revert.title = "Buat commit baru yang membalik commit ini";
    for (const b of [branch, pick, revert]) b.disabled = busy;
    acts.append(branch, pick, revert);
    nameRow.replaceChildren(el("span", "gitp-label", "Nama branch"), name);
    nameRow.hidden = naming !== d.hash;
    root.replaceChildren(...([title, body, meta, label, files, acts, nameRow].filter(Boolean) as HTMLElement[]));
    if (!nameRow.hidden) name.focus();
  }

  return { root, update };
}
