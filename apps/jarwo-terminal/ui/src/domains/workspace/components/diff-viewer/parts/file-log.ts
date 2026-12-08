// History beside the viewer: the change not committed yet, then the commits
// that changed this file (renames followed). Picking one shows its diff.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n/index";
import { timeAgo } from "@shared/helpers/time";
import { icon } from "@shared/ui/atoms/icon/icon";
import type { DiffViewHook } from "../../../hooks/use-diff-view";
import { authorMark } from "../../../helpers/author-mark";
import { agentOf } from "../../../model/git-graph";

const X = "M6 6l12 12|M18 6L6 18";
const PENCIL = "M4 20h4L19 9l-4-4L4 16z|M13 7l4 4";

function entry(on: boolean, mark: HTMLElement, title: string, meta: HTMLElement[], run: () => void): HTMLElement {
  const b = el("button", `dv-log-row${on ? " on" : ""}`);
  b.type = "button";
  const text = el("div", "");
  const small = el("small", "");
  small.append(...meta);
  text.append(el("b", "", title), small);
  b.append(mark, text);
  b.addEventListener("click", run);
  return b;
}

export function fileLog(store: Store, view: DiffViewHook): HTMLElement {
  const v = view.state.value;
  const root = el("aside", "dv-log");
  const head = el("div", "dv-log-head");
  const close = el("button", "dv-log-x");
  close.type = "button";
  close.title = "Tutup riwayat";
  close.append(icon(X));
  close.addEventListener("click", () => view.toggleHistory());
  const name = el("b", "");
  name.append(el("span", "", "Riwayat"), " ", el("span", "no-i18n", v.file.split("/").pop() ?? v.file));
  head.append(name, el("span", "fill"), close);
  const now = el("span", "dv-now-mark");
  now.append(icon(PENCIL));
  const rows = el("div", "dv-log-rows");
  rows.append(entry(!v.past, now, "Belum di-commit", [el("span", "", "perubahan sekarang")], () => void view.pick("")));
  if (!v.log) rows.append(el("div", "dv-log-wait", "Membaca riwayat…"));
  for (const c of v.log ?? []) {
    const agent = store.agent(agentOf(c));
    const title = el("span", "no-i18n", c.subject);
    const meta = [el("code", "no-i18n", c.hash.slice(0, 7)), el("span", "no-i18n", ` · ${agent?.name ?? c.author} · `), el("span", "", t(timeAgo(c.time * 1000)))];
    const row = entry(v.past === c.hash, authorMark(store, c), "", meta, () => void view.pick(c.hash));
    row.querySelector("b")!.replaceChildren(title);
    rows.append(row);
  }
  if (v.log && !v.log.length) rows.append(el("div", "dv-log-wait", "File ini belum pernah di-commit."));
  root.append(head, rows);
  return root;
}
