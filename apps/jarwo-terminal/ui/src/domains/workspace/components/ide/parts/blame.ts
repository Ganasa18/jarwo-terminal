// Blame in the editor, like GitLens: at the end of the line the cursor is on,
// who last changed it and when (an agent by its name); resting on that text
// shows the commit. Read when a file opens and after it is saved; hidden while
// the file has unsaved edits (the lines no longer match git's).
import { getLang, t } from "@shared/i18n/index";
import { timeAgo } from "@shared/helpers/time";
import type { GitBlame } from "@shared/api/types";
import type * as Monaco from "monaco-editor";
import { agentOf } from "../../../model/git-graph";
import { fileSummary, lineBlame, type LineBlame } from "../../../model/blame";
import type { IdeCtx } from "../context";

export interface BlameLayer {
  /** The file on screen: its blame is read (again). */
  load(path: string): void;
  /** The cursor moved or the file changed: the end-of-line note follows. */
  paint(): void;
  /** For the bar over the editor: "3 penulis · terakhir: …" ("" when unknown). */
  summary(): string;
}

export function blameLayer(ctx: IdeCtx): BlameLayer {
  let data: { path: string; blame: GitBlame } | null = null;
  let deco: Monaco.editor.IEditorDecorationsCollection | null = null;
  let hover = false;

  const who = (b: LineBlame) => {
    const agent = ctx.store.agent(agentOf({ author: b.author, email: b.email, coauthors: "" }));
    return agent?.name ?? b.author;
  };
  const when = (b: LineBlame) => t(timeAgo(b.time * 1000));

  function current(): GitBlame | null {
    const ed = ctx.ed();
    const tab = ctx.tabs.active;
    if (!ed || !data || !tab || tab.kind !== "file" || tab.path !== data.path) return null;
    const doc = ed.docs.open.get(tab.path);
    return doc && !ed.docs.dirty(doc) ? data.blame : null;
  }

  function hoverOnce(): void {
    const ed = ctx.ed();
    if (!ed || hover) return;
    hover = true;
    ed.monaco.languages.registerHoverProvider("*", {
      provideHover(model, pos) {
        const blame = current();
        if (!blame || model !== ed.editor.getModel() || pos.lineNumber !== ed.editor.getPosition()?.lineNumber) return null;
        // Only over the note, past the end of the line.
        if (pos.column < model.getLineMaxColumn(pos.lineNumber)) return null;
        const b = lineBlame(blame, pos.lineNumber);
        if (!b) return null;
        const range = new ed.monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column);
        if (b.uncommitted) return { range, contents: [{ value: t("Belum di-commit — ada di tab Perubahan pane Git.") }] };
        const date = new Date(b.time * 1000).toLocaleString(getLang() === "en" ? "en-GB" : "id-ID", { dateStyle: "medium", timeStyle: "short" });
        return { range, contents: [{ value: `**${who(b)}** · ${date} (${when(b)})` }, { value: b.summary }, { value: `\`${b.hash.slice(0, 7)}\` · ${t("riwayat lengkapnya di pane Git (Ctrl Shift G)")}` }] };
      },
    });
  }

  function paint(): void {
    const ed = ctx.ed();
    if (!ed) return;
    deco ??= ed.editor.createDecorationsCollection();
    const blame = current();
    const line = ed.editor.getPosition()?.lineNumber ?? 0;
    const b = blame && line ? lineBlame(blame, line) : null;
    const model = ed.editor.getModel();
    if (!b || !model) return void deco.clear();
    const text = b.uncommitted ? t("Belum di-commit") : `${who(b)}, ${when(b)} · ${b.summary}`;
    const end = model.getLineMaxColumn(line);
    deco.set([{ range: new ed.monaco.Range(line, end, line, end), options: { showIfCollapsed: true, after: { content: `      ${text}`, inlineClassName: "ide-blame", cursorStops: ed.monaco.editor.InjectedTextCursorStops.None } } }]);
  }

  return {
    paint,
    load(path) {
      data = null;
      paint();
      const root = ctx.workspace();
      void ctx.store.backend.gitBlame(root, path).then((blame) => {
        if (ctx.workspace() !== root || ctx.tabs.active?.path !== path) return;
        data = { path, blame };
        paint();
        ctx.paintChrome();
        hoverOnce();
      }).catch((e: unknown) => {
        console.warn("blame", e);
      });
    },
    summary() {
      const blame = current();
      if (!blame) return "";
      const s = fileSummary(blame);
      if (!s.latest) return "";
      return `${s.authors} ${t("penulis")} · ${t("terakhir")}: ${who(s.latest)}, ${when(s.latest)}`;
    },
  };
}
