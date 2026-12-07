// The Perubahan tab: the changed files (each can be left out), the picked
// file's diff, the commit message (or the agent's words) and the buttons.
// On the default branch a new branch is offered, for a pull request later.
// The text boxes are made once and kept: redraws never steal the caret.
import type { GitView } from "../../../hooks/use-git";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { GitCtx } from "../context";
import { diffBlock } from "../../../helpers/diff-block";

const CHECK = "M5 12l5 5 9-10";
const COMMIT = "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M2 12h6|M16 12h6";
const SPARK = "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z";
const UP = "M12 19V5|M6 11l6-6 6 6";
const PR = "M6 3v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 15V8a3 3 0 0 0-3-3h-4|M13 2l-2 3 2 3";
const WARN = "M12 3l10 18H2z|M12 10v5|M12 18h.01";

function check(on: boolean, partly = false): HTMLElement {
  const box = el("span", `gitp-check${on ? " on" : ""}${partly ? " part" : ""}`);
  if (on) box.append(icon(partly ? "M6 12h12" : CHECK));
  return box;
}

function btn(path: string, text: string, run: () => void, cls = "btn"): HTMLButtonElement {
  const b = el("button", cls);
  b.type = "button";
  b.append(icon(path), el("span", "", text));
  b.addEventListener("click", run);
  return b;
}

export function changesPart(ctx: GitCtx) {
  const { hook } = ctx;
  const root = el("div", "gitp-body gitp-changes");
  const banner = el("div", "gitp-onbase");
  const branchField = el("label", "gitp-field");
  const branchInput = el("input", "gitp-input mono no-i18n");
  branchInput.spellcheck = false;
  branchInput.placeholder = "feat/nama-branch";
  branchInput.addEventListener("input", () => hook.setNewBranch(branchInput.value));
  branchField.append(el("span", "gitp-label", "Branch baru"), branchInput, el("small", "gitp-hint", "Ditebak dari pesan commit · kosongkan untuk commit langsung ke branch ini"));
  const files = el("div", "gitp-files");
  const diff = el("div", "gitp-diffbox");
  const msgHead = el("div", "gitp-row");
  const fromAgent = btn(SPARK, "Tulis dari ringkasan agen", () => void hook.writeFromAgent(), "gitp-link");
  msgHead.append(el("span", "gitp-label", "Pesan commit"), el("span", "fill"), fromAgent);
  const message = el("textarea", "gitp-msg no-i18n");
  message.placeholder = "Baris pertama: ringkas apa yang berubah";
  message.spellcheck = false;
  message.rows = 3;
  message.addEventListener("input", () => hook.setMessage(message.value));
  message.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.ctrlKey) {
      e.preventDefault();
      void hook.commit("");
    }
  });
  const acts = el("div", "gitp-acts");
  const empty = el("div", "gitp-empty");
  root.append(banner, branchField, files, diff, msgHead, message, acts, empty);

  function update(v: GitView): void {
    const s = v.status;
    const list = s?.files ?? [];
    const onBase = !!s?.branch && s.branch === s.base;
    const has = list.length > 0;
    for (const n of [files, diff, msgHead, message, acts]) n.hidden = !has;
    empty.hidden = has;
    empty.replaceChildren(el("b", "", s ? "Tidak ada perubahan" : v.error || "Memuat…"), el("span", "", s ? "Semua sudah di-commit. Riwayatnya ada di tab Riwayat." : ""));
    banner.hidden = !(has && onBase);
    branchField.hidden = banner.hidden;
    if (!banner.hidden) {
      banner.replaceChildren(icon(WARN), el("div", "", ""));
      (banner.lastElementChild as HTMLElement).append(el("b", "", `Kamu sedang di ${s!.branch}`), el("small", "", "Untuk pull request, commit ke branch baru. Perubahan yang belum di-commit ikut pindah."));
      if (document.activeElement !== branchInput && branchInput.value !== v.newBranch) branchInput.value = v.newBranch;
    }
    if (document.activeElement !== message && message.value !== v.message) message.value = v.message;
    if (!has) return;

    const chosen = list.filter((f) => !v.skipped.has(f.path));
    const head = el("button", "gitp-files-head");
    head.type = "button";
    head.title = chosen.length ? "Lepas semua" : "Pilih semua";
    head.append(check(chosen.length > 0, chosen.length > 0 && chosen.length < list.length), el("b", "", chosen.length === list.length ? `${list.length} file` : `${chosen.length} dari ${list.length} file`), el("span", "fill"));
    head.append(el("span", "add no-i18n", `+${chosen.reduce((n, f) => n + f.add, 0)}`), el("span", "del no-i18n", `−${chosen.reduce((n, f) => n + f.del, 0)}`));
    head.addEventListener("click", () => hook.toggleAll());
    const rows = el("div", "gitp-file-list");
    for (const f of list) {
      const row = el("div", `gitp-file${f.path === v.file ? " on" : ""}${v.skipped.has(f.path) ? " off" : ""}`);
      row.title = f.path;
      const box = el("button", "gitp-tick");
      box.type = "button";
      box.title = v.skipped.has(f.path) ? "Ikutkan di commit" : "Jangan ikutkan";
      box.append(check(!v.skipped.has(f.path)));
      box.addEventListener("click", (e) => {
        e.stopPropagation();
        hook.toggleFile(f.path);
      });
      row.append(box, el("span", `fs ${f.status}`, f.status), el("span", "fp no-i18n", f.path), el("span", "add no-i18n", `+${f.add}`), el("span", "del no-i18n", `−${f.del}`));
      row.addEventListener("click", () => hook.pickFile(f.path));
      rows.append(row);
    }
    files.replaceChildren(head, rows);

    const dh = el("div", "gitp-diff-head");
    const picked = list.find((f) => f.path === v.file);
    dh.append(el("b", "no-i18n", v.file), el("span", "fill"));
    if (picked) dh.append(el("span", "add no-i18n", `+${picked.add}`), el("span", "del no-i18n", `−${picked.del}`));
    diff.replaceChildren(dh, v.diff ? diffBlock(v.diff) : el("div", "gitp-loading", "Memuat diff…"));

    const busy = !!v.busy;
    const ready = !busy && chosen.length > 0 && !!v.message.trim();
    const why = !chosen.length ? "Pilih file dulu" : !v.message.trim() ? "Tulis pesan commit dulu" : "";
    const onNew = onBase && !!v.newBranch.trim();
    const main = btn(onNew ? ICONS.branch : COMMIT, onNew ? "Buat branch & commit" : `Commit ${chosen.length} file`, () => void hook.commit(""), "btn pri gitp-main");
    main.append(el("kbd", "", "Ctrl ↵"));
    const push = btn(UP, "Commit & push", () => void hook.commit("push"));
    const pr = btn(PR, onNew ? "Branch, commit, lalu PR" : "Commit lalu PR", () => void hook.commit("pr"));
    for (const b of [main, push, pr]) {
      b.disabled = !ready;
      b.title = why;
    }
    acts.replaceChildren(main, push, pr);
  }

  return { root, update };
}
