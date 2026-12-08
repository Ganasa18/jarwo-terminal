// The Perubahan tab: the changed files (each can be left out) and the commit
// on the left, the picked file in the diff viewer on the right (stacked when
// the pane is narrow). History of the file takes the left column's place.
// On the default branch a new branch is offered, for a pull request later.
// The text boxes are made once and kept: redraws never steal the caret.
import type { GitView } from "../../../hooks/use-git";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import { badge } from "@shared/ui/atoms/badge/badge";
import { samePath } from "../../../model/worktree";
import type { GitCtx } from "../context";
import { diffViewer, fileLog } from "../../diff-viewer";

const CHECK = "M5 12l5 5 9-10";
const COMMIT = "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M2 12h6|M16 12h6";
const SPARK = "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z";
const UP = "M12 19V5|M6 11l6-6 6 6";
const PR = "M6 3v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 15V8a3 3 0 0 0-3-3h-4|M13 2l-2 3 2 3";
const WARN = "M12 3l10 18H2z|M12 10v5|M12 18h.01";
/** New, deleted or untracked: git has no blame or history of it yet. */
const NO_HISTORY = new Set(["A", "D", "?"]);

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
  const { hook, view } = ctx;
  const root = el("div", "gitp-body gitp-changes");
  const left = el("div", "gitp-left");
  const banner = el("div", "gitp-onbase");
  const branchField = el("label", "gitp-field");
  const branchInput = el("input", "gitp-input mono no-i18n");
  branchInput.spellcheck = false;
  branchInput.placeholder = "feat/nama-branch";
  branchInput.addEventListener("input", () => hook.setNewBranch(branchInput.value));
  branchField.append(el("span", "gitp-label", "Branch baru"), branchInput, el("small", "gitp-hint", "Ditebak dari pesan commit · kosongkan untuk commit langsung ke branch ini"));
  const files = el("div", "gitp-files");
  const msgHead = el("div", "gitp-row gitp-msg-head");
  // Short: it sits beside the label in a 300 px column.
  const fromAgent = btn(SPARK, "Dari ringkasan agen", () => void hook.writeFromAgent(), "gitp-link");
  fromAgent.title = "Tulis pesan commit dari ringkasan agen";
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
  const viewer = diffViewer({ store: ctx.store, view });
  const logHost = el("div", "gitp-log-host");
  left.append(banner, branchField, files, el("span", "gitp-push"), msgHead, message, acts);
  root.append(left, logHost, viewer.root, empty);
  let lastDiff = "";
  /** What the History list was drawn from: redrawn only when that changes (its scroll stays). */
  let logKey = "";

  /** Who made the change: the agent of the newest session working here. */
  function maker(rootDir: string): HTMLElement | null {
    const session = [...ctx.store.state.sessions].filter((s) => samePath(s.cwd, ctx.folder) || samePath(s.cwd, rootDir)).sort((a, b) => b.last_ms - a.last_ms)[0];
    if (!session) return null;
    const mark = badge(ctx.store.agent(session.agent), true);
    mark.title = ctx.store.agent(session.agent)?.name ?? session.agent;
    return mark;
  }

  function fileList(v: GitView): void {
    const list = v.status?.files ?? [];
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
  }

  function actions(v: GitView, chosen: number, onNew: boolean): void {
    const ready = !v.busy && chosen > 0 && !!v.message.trim();
    const why = !chosen ? "Pilih file dulu" : !v.message.trim() ? "Tulis pesan commit dulu" : "";
    const main = btn(onNew ? ICONS.branch : COMMIT, onNew ? "Buat branch & commit" : `Commit ${chosen} file`, () => void hook.commit(""), "btn pri gitp-main");
    main.append(el("kbd", "", "Ctrl ↵"));
    const push = btn(UP, "Commit & push", () => void hook.commit("push"));
    const pr = btn(PR, onNew ? "Branch, commit, lalu PR" : "Commit lalu PR", () => void hook.commit("pr"));
    for (const b of [main, push, pr]) {
      b.disabled = !ready;
      b.title = why;
    }
    acts.replaceChildren(main, push, pr);
  }

  function update(v: GitView): void {
    const s = v.status;
    const list = s?.files ?? [];
    const onBase = !!s?.branch && s.branch === s.base;
    const has = list.length > 0;
    for (const n of [left, logHost, viewer.root]) n.hidden = !has;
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
    if (!has || !s) return;

    fileList(v);
    const picked = list.find((f) => f.path === v.file);
    const tools = !!picked && !NO_HISTORY.has(picked.status);
    view.show(s.root, v.file, v.diff !== lastDiff);
    lastDiff = v.diff;
    const dv = view.state.value;
    root.classList.toggle("hist", tools && dv.history);
    const key = tools && dv.history ? JSON.stringify([dv.file, dv.past, dv.log?.map((c) => c.hash)]) : "";
    if (key !== logKey) logHost.replaceChildren(...(key ? [fileLog(ctx.store, view)] : []));
    logKey = key;
    viewer.update({
      root: s.root, path: v.file, diff: v.diff, loading: !v.diff, badge: "Belum di-commit", commit: false, who: maker(s.root), tools,
      include: { on: !v.skipped.has(v.file), toggle: () => hook.toggleFile(v.file) },
    });
    actions(v, list.filter((f) => !v.skipped.has(f.path)).length, onBase && !!v.newBranch.trim());
  }

  return { root, update };
}
