// A file beside another version of it (the last commit, or the disk), and
// putting one changed part back as the left side has it.
import { el } from "@shared/helpers/dom";
import { toast } from "@shared/ui/organisms/toast/toast";
import type * as Monaco from "monaco-editor";
import type { IdeCtx, IdeEditor } from "../context";
import type { Doc } from "../editor/open-files";
import { themeName } from "../editor/monaco";

export function showDiff(ctx: IdeCtx, doc: Doc, original = doc.head, title = "Perubahan sejak commit terakhir"): void {
  const ed = ctx.ed()!;
  const { editorHost, diffHost, diffBar } = ctx.els;
  editorHost.hidden = true;
  diffHost.hidden = false;
  diffBar.hidden = false;
  ed.diff ??= ed.monaco.editor.createDiffEditor(diffHost, { automaticLayout: true, theme: themeName(), renderSideBySide: true, originalEditable: false, fontSize: 13 });
  const diff = ed.diff;
  const uri = ed.monaco.Uri.parse(`jarwo-base:///${encodeURI(doc.path)}`);
  const base = ed.monaco.editor.getModel(uri) ?? ed.monaco.editor.createModel(original, doc.model.getLanguageId(), uri);
  base.setValue(original);
  diff.setModel({ original: base, modified: doc.model });
  const btn = (label: string, tip: string, run: () => void) => {
    const b = el("button", "btn", label);
    b.type = "button";
    b.title = tip;
    b.addEventListener("click", run);
    return b;
  };
  diffBar.replaceChildren(
    el("span", "", title),
    btn("↑", "Bagian sebelumnya", () => diff.goToDiff("previous")),
    btn("↓", "Bagian berikutnya", () => diff.goToDiff("next")),
    btn("Kembalikan bagian ini", "Bagian di kursor kembali seperti versi kiri", () => revertHere(ed, base, doc)),
    btn("Edit file", "Buka tab editor biasa", () => void ctx.open(doc.path)),
  );
}

/** The change under the cursor, put back as the left side has it. */
function revertHere(ed: IdeEditor, base: Monaco.editor.ITextModel, doc: Doc): void {
  const changes = ed.diff?.getLineChanges() ?? [];
  const line = ed.diff?.getModifiedEditor().getPosition()?.lineNumber ?? 0;
  const c = changes.find((x) => line >= x.modifiedStartLineNumber && line <= Math.max(x.modifiedStartLineNumber, x.modifiedEndLineNumber)) ?? changes[0];
  if (!c) return toast("Tidak ada perubahan.");
  const Range = ed.monaco.Range;
  const text = c.originalEndLineNumber >= c.originalStartLineNumber ? base.getValueInRange(new Range(c.originalStartLineNumber, 1, c.originalEndLineNumber + 1, 1)) : "";
  const range = c.modifiedEndLineNumber >= c.modifiedStartLineNumber
    ? new Range(c.modifiedStartLineNumber, 1, c.modifiedEndLineNumber + 1, 1)
    : new Range(c.modifiedStartLineNumber + 1, 1, c.modifiedStartLineNumber + 1, 1);
  doc.model.pushEditOperations([], [{ range, text }], () => null);
  toast("Bagian dikembalikan — simpan dengan Ctrl+S di tab editor.");
}

/** The agent's changed lines, marked in the gutter, overview ruler and minimap. */
const GUTTER = { added: ["ide-g-add", "#2f9e6e"], changed: ["ide-g-mod", "#d9a54a"], removed: ["ide-g-del", "#e08a8a"] } as const;

export function markChanges(ed: IdeEditor, doc: Doc): void {
  const hunks = ed.docs.hunks(doc) ?? [];
  ed.decorations.set(hunks.map((h) => {
    const [cls, colour] = GUTTER[h.kind];
    const end = h.kind === "removed" ? h.start : h.start + h.count - 1;
    return { range: new ed.monaco.Range(h.start, 1, end, 1), options: { isWholeLine: true, linesDecorationsClassName: cls, overviewRuler: { color: colour, position: ed.monaco.editor.OverviewRulerLane.Left }, minimap: { color: colour, position: ed.monaco.editor.MinimapPosition.Gutter } } };
  }));
}
