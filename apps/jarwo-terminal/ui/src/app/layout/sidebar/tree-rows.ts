// The sidebar tree's rows: a workspace (a parent folder of repos, or one
// project), a repo or a branch under it, and a session (state dot, agent,
// title, PR mark, age; dragged onto the panes it splits there).
import type { Store } from "@app/state/store";
import { prOf, type TreeChild } from "@domains/workspace";
import { stateText } from "@domains/session";
import type { Session, Workspace } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { ago } from "@shared/helpers/time";
import { t } from "@shared/i18n/index";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";

const CARET = "M9 6l6 6-6 6";
const STACK = "M12 3l9 5-9 5-9-5z|M3 13l9 5 9-5";
const REPO = "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z|M5 17a3 3 0 0 1 3-3h11";

function caret(open: boolean): SVGSVGElement {
  return icon(CARET, `icon car${open ? " open" : ""}`);
}

/** A workspace: a parent folder ("3 repo") or one project (its branch). */
export function workspaceRow(ws: Workspace | null, open: boolean, toggle: () => void, remove: (() => void) | null): HTMLElement {
  const row = el("div", "tn d0");
  row.tabIndex = 0;
  row.setAttribute("role", "treeitem");
  row.setAttribute("aria-expanded", String(open));
  const parent = !!ws?.repos?.length;
  row.title = ws ? (parent ? `${ws.name} · ${t("folder induk")}\n${ws.path}` : ws.branch ? `${ws.name} · ${ws.branch}\n${ws.path}` : ws.path) : "Sesi di luar workspace";
  row.append(caret(open), icon(ws ? (parent ? STACK : ICONS.folder) : ICONS.search, "icon ico"), el("b", ws ? "no-i18n" : "", ws?.name ?? "Lainnya"));
  if (parent) row.append(el("span", "ch multi", `${ws!.repos!.length} repo`));
  else if (ws?.branch) row.append(el("span", "ch no-i18n", ws.branch));
  if (remove) {
    const x = el("button", "rm", "✕");
    x.type = "button";
    x.title = "Lepas dari daftar (folder tidak dihapus)";
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      remove();
    });
    row.append(x);
  }
  row.addEventListener("click", toggle);
  row.addEventListener("keydown", (e) => e.key === "Enter" && toggle());
  return row;
}

/** A repo of a parent folder (its branch), or a branch with sessions (a worktree's: its changes). */
export function childRow(c: TreeChild, open: boolean, toggle: () => void, review: () => void): HTMLElement {
  const row = el("div", `tn d1 ${c.kind}`);
  row.tabIndex = 0;
  row.setAttribute("role", "treeitem");
  row.setAttribute("aria-expanded", String(open));
  // Nothing to fold (a repo with no session yet): a gap where the caret would be.
  row.append(c.sessions.length ? caret(open) : el("span", "car-gap"), icon(c.kind === "repo" ? REPO : ICONS.branch, "icon ico"), el("b", "no-i18n", c.name.replace(/^jarwo\//, "")));
  if (c.kind === "repo") {
    row.title = `${c.name} · ${c.branch}\n${c.path}`;
    if (c.branch) row.append(el("span", "ch no-i18n", c.branch));
  } else if (c.worktree) {
    const wt = c.worktree;
    row.title = `${wt.path}\n${t("Klik untuk meninjau dan menggabung")}`;
    row.append(el("span", "ch wt", "worktree"));
    const stat = wt.setup === "running" ? el("span", "tn-st busy", "menyiapkan…") : wt.setup ? el("span", "tn-st err", "setup gagal") : wt.files ? el("span", "tn-st add no-i18n", `+${wt.add} −${wt.del}`) : null;
    if (stat) row.append(stat);
  }
  // A worktree's row opens its review; the caret folds it.
  row.addEventListener("click", (e) => (c.worktree && !(e.target as Element).closest(".car") ? review() : toggle()));
  row.addEventListener("keydown", (e) => e.key === "Enter" && toggle());
  return row;
}

export function sessionRow(store: Store, s: Session, depth: number, focused: boolean, focus: () => void): HTMLElement {
  const row = el("div", `tn sess d${depth}${focused ? " on" : ""}${s.alive ? "" : " ended"}`);
  row.tabIndex = 0;
  row.setAttribute("role", "treeitem");
  // Dragged onto the panes it opens there, split as dropped (app/layout/panes/parts/drag.ts).
  row.dataset.sessionDrag = s.id;
  row.title = `${s.title}\n${t(stateText(s.state, s.detail))}${s.branch ? ` · ${s.branch}` : ""}`;
  row.append(el("span", `st ${s.alive ? s.state : "ended"}`), badge(store.agent(s.agent), true), el("span", "nm no-i18n", s.title));
  const pr = s.branch ? prOf(s.workspace, s.branch) : undefined;
  if (pr) {
    const mark = el("button", "pr-mark no-i18n", `#${pr.number}`);
    mark.type = "button";
    mark.title = `Pull request ${pr.url}`;
    mark.addEventListener("click", (e) => {
      e.stopPropagation();
      store.openGit(s.cwd);
    });
    row.append(mark);
  }
  row.append(el("small", `ago ${s.alive ? s.state : ""}`, ago(s.last_ms)));
  const act = el("button", "act", s.alive ? "■" : "✕");
  act.type = "button";
  act.title = s.alive ? "Hentikan sesi" : "Hapus dari daftar";
  act.addEventListener("click", (e) => {
    e.stopPropagation();
    if (s.alive) {
      if (window.confirm(t(`Hentikan "${s.title}"? Prosesnya diakhiri; bisa dilanjutkan lagi nanti.`))) void store.backend.stop(s.id);
    } else {
      void store.backend.forget(s.id).then(() => store.removed(s.id));
    }
  });
  row.append(act);
  row.addEventListener("click", focus);
  row.addEventListener("keydown", (e) => e.key === "Enter" && focus());
  return row;
}
