// The Riwayat tab, like GitLens's commit graph: every branch's commits with
// their lanes, the branch and tag marks, who wrote each (an agent's badge when
// an agent did), and the picked commit beside: its message, files and diffs,
// and what can be done from it (parts/commit-detail.ts).
import type { GitView } from "../../../hooks/use-git";
import { graph, refOf } from "../../../model/git-graph";
import type { GitCommit } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { ago } from "@shared/helpers/time";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { GitCtx } from "../context";
import { authorMark } from "../../../helpers/author-mark";
import { commitDetail } from "./commit-detail";
import { graphCell } from "./graph";

/** Lanes drawn at most; more are cut at the edge. */
const MAX_LANES = 8;
const TAG = "M4 4h8l8 8-8 8-8-8z|M8 8h.01";

function refChip(ref: string): HTMLElement | null {
  const r = refOf(ref);
  if (!r) return null;
  const chip = el("span", `gitp-ref ${r.kind} no-i18n`);
  chip.title = r.kind === "head" ? `${r.name} · branch yang sedang dipakai` : r.name;
  chip.append(icon(r.kind === "tag" ? TAG : ICONS.branch), el("span", "", r.name));
  return chip;
}

export function historyPart(ctx: GitCtx) {
  const { hook } = ctx;
  const root = el("div", "gitp-hist");
  const main = el("div", "gitp-hist-main");
  const bar = el("div", "gitp-hist-bar");
  const search = el("input", "gitp-input");
  search.type = "search";
  search.placeholder = "Cari pesan, penulis, branch, atau hash";
  search.addEventListener("input", () => hook.setQuery(search.value));
  const scope = el("button", "btn gitp-scope");
  scope.type = "button";
  scope.addEventListener("click", () => hook.setAllBranches(!hook.state.value.allBranches));
  bar.append(search, scope);
  const cols = el("div", "gitp-hist-cols");
  cols.append(el("span", "", "Grafik"), el("span", "", "Pesan"), el("span", "", "Penulis"), el("span", "", "Kapan"), el("span", "", "Hash"));
  const rows = el("div", "gitp-hist-rows");
  main.append(bar, cols, rows);
  const side = el("div", "gitp-hist-side");
  root.append(main, side);
  const detail = commitDetail(ctx);
  side.append(detail.root);
  let drawn = "";

  function update(v: GitView): void {
    scope.replaceChildren(icon(ICONS.branch), el("span", "", v.allBranches ? "Semua branch" : "Branch ini"));
    scope.title = v.allBranches ? "Tampilkan hanya branch ini" : "Tampilkan semua branch";
    if (document.activeElement !== search && search.value !== v.query) search.value = v.query;
    const key = JSON.stringify([v.commits.length, v.commits[0]?.hash, v.commits[0]?.refs, v.allBranches, v.hash, v.query, v.status?.files.length, v.more]);
    if (key !== drawn) {
      drawn = key;
      drawRows(v);
    }
    detail.update(v);
  }

  function drawRows(v: GitView): void {
    const q = v.query.trim().toLowerCase();
    const head = v.commits.find((c) => c.refs.some((r) => r === "HEAD" || r.startsWith("HEAD -> "))) ?? v.commits[0];
    const wip = !q && !!v.status?.files.length && !!head;
    const list: (GitCommit & { wip?: boolean })[] = wip ? [{ hash: "", parents: [head.hash], author: "", email: "", time: 0, subject: "", refs: [], coauthors: "", wip: true }, ...v.commits] : v.commits;
    const shown = q ? list.filter((c) => `${c.subject} ${c.author} ${c.hash} ${c.refs.join(" ")}`.toLowerCase().includes(q)) : list;
    const lanes = q ? [] : graph(list);
    const width = Math.min(MAX_LANES, Math.max(1, ...lanes.map((r) => r.width)));
    rows.classList.toggle("flat", !!q);
    rows.replaceChildren();
    shown.forEach((c, i) => {
      const row = el("button", `gitp-hrow${c.wip ? " wip" : ""}${c.hash && c.hash === v.hash ? " on" : ""}`);
      row.type = "button";
      const g = el("span", "g");
      if (!q) g.append(graphCell(lanes[i], width, !!c.wip));
      const m = el("span", "m");
      for (const ref of c.refs) {
        const chip = refChip(ref);
        if (chip) m.append(chip);
      }
      m.append(el("span", `t${c.wip ? "" : " no-i18n"}`, c.wip ? `Belum di-commit · ${v.status!.files.length} file` : c.subject));
      const who = el("span", "who");
      if (!c.wip) who.append(authorMark(ctx.store, c), el("span", "no-i18n", c.author));
      row.append(g, m, who, el("span", "ago", c.wip ? "sekarang" : ago(c.time * 1000)), el("span", "h no-i18n", c.hash.slice(0, 7)));
      row.title = c.wip ? "Buka tab Perubahan" : `${c.subject}\n${c.author} · ${new Date(c.time * 1000).toLocaleString()}`;
      row.addEventListener("click", () => (c.wip ? hook.setTab("changes") : void hook.pick(c.hash)));
      rows.append(row);
    });
    if (!shown.length) rows.append(el("div", "gitp-loading", q ? "Tidak ada commit yang cocok." : v.status ? "Belum ada commit." : "Memuat…"));
    if (v.more && !q) {
      const more = el("button", "btn ghost gitp-more");
      more.type = "button";
      more.textContent = "Muat commit lebih lama";
      more.addEventListener("click", () => void hook.loadMore());
      rows.append(more);
    }
  }

  return { root, update };
}
