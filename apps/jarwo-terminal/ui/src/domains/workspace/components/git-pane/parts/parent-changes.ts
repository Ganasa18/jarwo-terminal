// "Semua" in a parent folder's Git pane: each repo with its changed files
// (each can be left out; a repo folds), one commit message, and a commit in
// every repo that has files chosen. The message box is made once and kept.
import type { ParentGitHook, ParentGitView } from "../../../hooks/use-parent-git";
import type { Repo } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";

const CHECK = "M5 12l5 5 9-10";
const CARET = "M9 6l6 6-6 6";
const REPO = "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z|M5 17a3 3 0 0 1 3-3h11";
const COMMIT = "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M2 12h6|M16 12h6";
const UP = "M12 19V5|M6 11l6-6 6 6";
const SPARK = "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z";

function check(on: boolean, partly = false): HTMLElement {
  const box = el("span", `gitp-check${on ? " on" : ""}`);
  if (on) box.append(icon(partly ? "M6 12h12" : CHECK));
  return box;
}

export function parentChanges(hook: ParentGitHook, repos: Repo[], openRepo: (repo: Repo) => void) {
  const root = el("div", "gitp-body gitp-parent");
  const list = el("div", "gitp-prepos");
  const head = el("div", "gitp-row");
  const fromAgent = el("button", "gitp-link");
  fromAgent.type = "button";
  fromAgent.append(icon(SPARK), el("span", "", "Tulis dari ringkasan agen"));
  fromAgent.addEventListener("click", () => void hook.writeFromAgent());
  head.append(el("span", "gitp-label", "Pesan commit"), el("span", "fill"), fromAgent);
  const message = el("textarea", "gitp-msg no-i18n");
  message.rows = 2;
  message.placeholder = "Satu pesan, satu commit di tiap repo yang berubah";
  message.spellcheck = false;
  message.addEventListener("input", () => hook.setMessage(message.value));
  const acts = el("div", "gitp-acts two");
  const note = el("div", "gitp-tip");
  note.append(icon("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M12 11v5|M12 8h.01"), el("span", "", "Klik nama repo untuk riwayat dan pull request-nya. Pull request dibuat per repo."));
  root.append(list, head, message, acts, note);

  function update(v: ParentGitView): void {
    const rows: HTMLElement[] = [];
    for (const r of repos) {
      const s = v.status[r.path];
      const files = s?.files ?? [];
      const inFiles = files.filter((f) => !hook.isSkipped(r.path, f.path));
      const open = !v.folded.has(r.path) && files.length > 0;
      const row = el("div", "gitp-prepo");
      const fold = el("button", "gitp-icon sm");
      fold.type = "button";
      fold.title = open ? "Lipat" : "Buka";
      fold.append(icon(CARET, `icon car${open ? " open" : ""}`));
      fold.addEventListener("click", () => hook.fold(r.path));
      const tick = el("button", "gitp-tick");
      tick.type = "button";
      tick.title = inFiles.length ? "Lepas semua file repo ini" : "Ikutkan semua file repo ini";
      tick.append(check(inFiles.length > 0, inFiles.length > 0 && inFiles.length < files.length));
      tick.disabled = !files.length;
      tick.addEventListener("click", () => hook.toggleRepo(r.path));
      const name = el("button", "gitp-prname no-i18n");
      name.type = "button";
      name.title = `Buka Git ${r.name}: riwayat, pull request`;
      name.append(icon(REPO), el("b", "", r.name));
      name.addEventListener("click", () => openRepo(r));
      row.append(fold, tick, name, el("span", "gitp-bchip no-i18n", s?.branch || r.branch || "—"), el("span", "fill"));
      if (v.error[r.path]) row.append(el("span", "gitp-perr", v.error[r.path]));
      else if (!s) row.append(el("span", "gitp-hint", "Memuat…"));
      else if (!files.length) row.append(el("span", "gitp-clean", "bersih"));
      else {
        row.append(el("span", "add no-i18n", `+${inFiles.reduce((n, f) => n + f.add, 0)}`), el("span", "del no-i18n", `−${inFiles.reduce((n, f) => n + f.del, 0)}`), el("b", "gitp-pcount no-i18n", String(files.length)));
      }
      rows.push(row);
      if (!open) continue;
      const box = el("div", "gitp-pfiles");
      for (const f of files) {
        const fr = el("div", `gitp-file${hook.isSkipped(r.path, f.path) ? " off" : ""}`);
        fr.title = f.path;
        const t = el("button", "gitp-tick");
        t.type = "button";
        t.append(check(!hook.isSkipped(r.path, f.path)));
        t.addEventListener("click", () => hook.toggleFile(r.path, f.path));
        fr.append(t, el("span", `fs ${f.status}`, f.status), el("span", "fp no-i18n", f.path), el("span", "add no-i18n", `+${f.add}`), el("span", "del no-i18n", `−${f.del}`));
        box.append(fr);
      }
      rows.push(box);
    }
    list.replaceChildren(...rows);
    if (document.activeElement !== message && message.value !== v.message) message.value = v.message;
    const work = hook.chosen();
    const ready = !v.busy && work.length > 0 && !!v.message.trim();
    const commit = el("button", "btn pri gitp-main");
    commit.type = "button";
    commit.append(icon(COMMIT), el("span", "", work.length ? `Commit di ${work.length} repo` : "Commit"));
    commit.addEventListener("click", () => void hook.commit(false));
    const push = el("button", "btn");
    push.type = "button";
    push.append(icon(UP), el("span", "", "Commit & push semua"));
    push.addEventListener("click", () => void hook.commit(true));
    for (const b of [commit, push]) {
      b.disabled = !ready;
      b.title = !work.length ? "Belum ada file yang dipilih" : !v.message.trim() ? "Tulis pesan commit dulu" : "";
    }
    acts.replaceChildren(commit, push);
    if (v.busy) acts.append(el("span", "gitp-busy", v.busy));
  }

  return { root, update };
}
