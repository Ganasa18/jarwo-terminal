// "Tinjau" a worktree: what it changed since its base (files, the diff of
// the one picked, the agent's last words), then merge it into its base,
// push it as a pull request, or throw it away.
import type { Store } from "@app/state/store";
import type { WorktreeChanges } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon } from "@shared/ui/atoms/icon/icon";
import type { Modal } from "@shared/ui/organisms/modal/modal";
import { worktreesChanged } from "../../hooks/use-worktrees";
import { sessionIn } from "../../model/worktree";
import { ICON_BRANCH } from "./place-picker";

const ICON_MERGE = "M6 3v18|M6 9a9 9 0 0 0 9 9h3|M18 15l3 3-3 3";
const ICON_PR = "M6 3v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 15V8a3 3 0 0 0-3-3h-4";
const ICON_TRASH = "M4 7h16|M9 7V4h6v3|M6 7l1 13h10l1-13";

/** One line of a unified diff, coloured by what it is. */
function diffLines(text: string): HTMLElement {
  const pre = el("pre", "wt-diff-body no-i18n");
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git") || line.startsWith("index ") || line.startsWith("---") || line.startsWith("+++")) continue;
    const cls = line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "";
    pre.append(el("span", cls, `${line}\n`));
  }
  if (!pre.childElementCount) pre.append(el("span", "", "Tidak ada perbedaan teks."));
  return pre;
}

/** Which worktree: its folder and branch (the base comes with its changes). */
export interface WorktreeRef {
  path: string;
  branch: string;
  base?: string;
}

export function openWorktreeReview(modal: Modal, store: Store, wt: WorktreeRef, toast: (text: string) => void): void {
  const box = el("div", "dlg wt-review");
  const session = sessionIn(store.state.sessions, wt.path);
  const agent = session ? store.agent(session.agent) : undefined;
  const head = el("div", "wt-head");
  const title = el("div", "wt-title");
  const where = el("small", "no-i18n");
  where.append(icon(ICON_BRANCH), el("span", "", `${wt.branch} → ${wt.base ?? "…"}`));
  title.append(el("b", "no-i18n", session?.title ?? wt.branch), where);
  head.append(badge(agent, true), title);
  const files = el("div", "wt-files");
  const diff = el("div", "wt-diff");
  const summary = el("p", "wt-sum no-i18n");
  const body = el("div", "wt-body");
  const side = el("div", "wt-side");
  side.append(el("div", "wt-label", "File berubah"), files, el("div", "wt-label", "Ringkasan agen"), summary);
  body.append(side, diff);

  const status = el("span", "wt-status");
  const acts = el("div", "wt-acts");
  const button = (cls: string, path: string, label: string) => {
    const b = el("button", `btn ${cls}`);
    b.type = "button";
    b.append(icon(path), el("span", "", label));
    return b;
  };
  const merge = button("pri", ICON_MERGE, wt.base ? `Gabung ke ${wt.base}` : "Gabung");
  const pr = button("", ICON_PR, "Buat pull request");
  const drop = button("ghost danger", ICON_TRASH, "Buang worktree");
  const close = el("button", "btn ghost", "Tutup");
  close.type = "button";
  close.addEventListener("click", () => modal.close());
  acts.append(merge, pr, el("span", "fill"), drop, close);
  const busy = (on: boolean) => [merge, pr, drop].forEach((b) => (b.disabled = on));
  const fail = (e: unknown) => {
    busy(false);
    status.className = "wt-status err";
    status.textContent = String(e).replace(/^Error: /, "");
  };
  const message = session?.title ?? wt.branch;
  merge.addEventListener("click", () => {
    busy(true);
    status.className = "wt-status";
    status.textContent = "Menggabung…";
    void store.backend.worktreeMerge(wt.path, message).then((done) => {
      worktreesChanged();
      modal.close();
      toast(done);
    }, fail);
  });
  pr.addEventListener("click", () => {
    busy(true);
    status.className = "wt-status";
    status.textContent = "Push lalu membuat pull request…";
    void store.backend.worktreePr(wt.path, message).then((url) => {
      busy(false);
      status.className = "wt-status ok";
      status.textContent = `Pull request dibuat: ${url}`;
      void navigator.clipboard?.writeText(url).catch(() => undefined);
      toast(`Pull request dibuat · link disalin: ${url}`);
    }, fail);
  });
  let sure = false;
  drop.addEventListener("click", () => {
    if (!sure) {
      sure = true;
      drop.querySelector("span")!.textContent = "Yakin buang? Klik lagi";
      return;
    }
    busy(true);
    void store.backend.worktreeRemove(wt.path).then(() => {
      worktreesChanged();
      modal.close();
      toast(`Worktree ${wt.branch} dibuang`);
    }, fail);
  });

  box.append(head, body, acts, status, el("p", "wt-note", `Setelah digabung, worktree dan branch-nya dihapus. Perubahan yang belum di-commit ikut di-commit dulu dengan judul sesi.`));
  modal.open(box);

  const show = (changes: WorktreeChanges, path: string) => {
    files.querySelectorAll(".on").forEach((n) => n.classList.remove("on"));
    files.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)?.classList.add("on");
    diff.replaceChildren(el("div", "wt-diff-h no-i18n", path), el("p", "wt-loading", "Memuat diff…"));
    void store.backend.worktreeDiff(wt.path, path).then(
      (text) => diff.replaceChildren(el("div", "wt-diff-h no-i18n", path), diffLines(text)),
      (e) => diff.replaceChildren(el("p", "wt-loading", String(e))),
    );
    void changes;
  };
  void store.backend.worktreeChanges(wt.path).then((changes) => {
    where.querySelector("span")!.textContent = `${changes.branch} → ${changes.base} · ${changes.commits} commit`;
    merge.querySelector("span")!.textContent = `Gabung ke ${changes.base}`;
    if (!changes.files.length) {
      files.append(el("p", "none", "Belum ada perubahan."));
      merge.disabled = pr.disabled = true;
      diff.replaceChildren(el("p", "wt-loading", "Agen belum mengubah apa pun di worktree ini."));
      return;
    }
    for (const f of changes.files) {
      const row = el("button", "wt-file");
      row.type = "button";
      row.dataset.path = f.path;
      row.title = f.path;
      row.append(el("span", `fs ${f.status}`, f.status), el("span", "fp no-i18n", f.path), el("span", "add no-i18n", `+${f.add}`), el("span", "del no-i18n", `−${f.del}`));
      row.addEventListener("click", () => show(changes, f.path));
      files.append(row);
    }
    show(changes, changes.files[0].path);
  }, (e) => fail(e));
  if (session) {
    void store.backend.transcript(session.id, "").then((t) => {
      const last = [...(t.items ?? [])].reverse().find((i) => i.k === "agent");
      summary.textContent = last ? last.text.slice(0, 420) : "Belum ada jawaban dari agen.";
    }, () => (summary.textContent = "Percakapan tidak bisa dibaca."));
  } else {
    summary.textContent = "Tidak ada sesi yang terbuka di worktree ini.";
  }
}
