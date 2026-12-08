// File view: the file as it is now, the changed lines marked in the gutter
// (green added, blue changed). With Blame, who last changed each run of
// lines and when sits on the left; lines not committed yet are marked.
import type { Store } from "@app/state/store";
import type { GitBlame } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n/index";
import { timeAgo } from "@shared/helpers/time";
import { icon } from "@shared/ui/atoms/icon/icon";
import { authorMark } from "../../../helpers/author-mark";
import { agentOf } from "../../../model/git-graph";
import { lineBlame, type LineBlame } from "../../../model/blame";
import type { Drawn } from "../context";
import { code, num, row } from "./line";

const MAX_LINES = 4000;
const PENCIL = "M4 20h4L19 9l-4-4L4 16z|M13 7l4 4";

function blameCell(store: Store, b: LineBlame | null, first: boolean): HTMLElement {
  const c = el("span", `dv-bl${first ? " first" : ""}${b?.uncommitted ? " now" : ""}`);
  if (!b || !first) return c;
  if (b.uncommitted) {
    const mark = el("span", "dv-now-mark");
    mark.append(icon(PENCIL));
    c.append(mark, el("b", "", "Belum di-commit"));
    return c;
  }
  const agent = store.agent(agentOf({ author: b.author, email: b.email, coauthors: "" }));
  c.title = `${b.summary} · ${b.hash.slice(0, 7)}`;
  c.append(authorMark(store, { author: b.author, email: b.email, coauthors: "" }), el("b", "no-i18n", agent?.name ?? b.author), el("small", "", t(timeAgo(b.time * 1000))));
  return c;
}

export function fileView(store: Store, d: Drawn, blame: GitBlame | null): HTMLElement {
  const root = el("div", `dv-fileview${blame ? " blame" : ""}`);
  const shown = d.lines.filter((l) => l.kind !== "del");
  let last = "";
  for (const l of shown.slice(0, MAX_LINES)) {
    const r = row("dv-f", l, d);
    r.classList.remove("add");
    if (blame) {
      const b = lineBlame(blame, l.new);
      const key = b?.hash ?? "";
      r.append(blameCell(store, b, key !== last));
      last = key;
    }
    r.append(num(l.new), el("span", `dv-gm${l.kind === "add" ? (l.paired ? " mod" : " add") : ""}`), code({ ...l, words: undefined }));
    root.append(r);
  }
  if (shown.length > MAX_LINES) root.append(el("div", "dv-more", `… ${shown.length - MAX_LINES} baris lagi`));
  return root;
}
