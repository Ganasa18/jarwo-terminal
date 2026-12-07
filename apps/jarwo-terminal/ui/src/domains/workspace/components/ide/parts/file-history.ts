// "Riwayat file" beside the editor: the commits that changed the open file,
// newest first, renames followed; each opens what it changed in this file.
// Opened from the bar over the editor; it follows the file on screen.
import type { GitCommit } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { el } from "@shared/helpers/dom";
import { ago } from "@shared/helpers/time";
import { icon } from "@shared/ui/atoms/icon/icon";
import { authorMark } from "../../../helpers/author-mark";
import { diffBlock } from "../../../helpers/diff-block";
import type { IdeCtx } from "../context";

const CLOCK = "M3 12a9 9 0 1 0 3-6.7|M3 4v4h4|M12 7v5l3 2";

export interface FileHistory {
  readonly root: HTMLElement;
  readonly open: boolean;
  toggle(): void;
  /** The file on screen changed: the list follows it (when open). */
  follow(path: string): void;
}

export function fileHistory(ctx: IdeCtx): FileHistory {
  const root = el("aside", "ide-history");
  root.hidden = true;
  let path = "";
  let shown = "";
  let picked = "";
  let commits: GitCommit[] = [];
  let note = "";

  function draw(): void {
    const head = el("div", "ide-history-h");
    const close = el("button", "x", "✕");
    close.type = "button";
    close.title = "Tutup";
    close.addEventListener("click", () => api.toggle());
    head.append(icon(CLOCK), el("b", "", "Riwayat file"), el("small", "no-i18n", path.split("/").pop() ?? ""), el("span", "fill"), close);
    const list = el("div", "ide-history-list");
    if (note) list.append(el("div", "gitp-loading", note));
    for (const c of commits) {
      const row = el("button", `ide-hist-row${c.hash === picked ? " on" : ""}`);
      row.type = "button";
      const meta = el("small", "");
      meta.append(authorMark(ctx.store, c), el("span", "no-i18n", `${c.author} · ${ago(c.time * 1000)} · ${c.hash.slice(0, 7)}`));
      row.append(el("span", "dot"), el("b", "no-i18n", c.subject), meta);
      row.addEventListener("click", () => void pick(c.hash));
      list.append(row);
      if (c.hash === picked) list.append(diffHost);
    }
    root.replaceChildren(head, list);
  }

  const diffHost = el("div", "ide-hist-diff");

  async function pick(hash: string): Promise<void> {
    picked = picked === hash ? "" : hash;
    diffHost.replaceChildren(el("div", "gitp-loading", "Memuat diff…"));
    draw();
    if (!picked) return;
    const text = await ctx.store.backend.gitCommitDiff(ctx.workspace(), hash, path).catch((e) => `! ${errorMessage(e)}`);
    if (picked === hash) diffHost.replaceChildren(diffBlock(text));
  }

  async function load(): Promise<void> {
    if (!path || shown === path) return;
    shown = path;
    picked = "";
    commits = [];
    note = "Memuat…";
    draw();
    const at = path;
    try {
      const list = await ctx.store.backend.gitFileLog(ctx.workspace(), at);
      if (at !== path) return;
      commits = list;
      note = list.length ? "" : "File ini belum pernah di-commit.";
    } catch (e) {
      note = errorMessage(e);
    }
    draw();
  }

  const api: FileHistory = {
    root,
    get open() {
      return !root.hidden;
    },
    toggle() {
      root.hidden = !root.hidden;
      // Opened again: read again (commits may have been made since).
      shown = "";
      if (!root.hidden) void load();
      ctx.paintChrome();
    },
    follow(next) {
      path = next;
      if (!root.hidden) void load();
    },
  };
  return api;
}
