import type * as Monaco from "monaco-editor";

/** The smallest contiguous replacement between two disk snapshots. */
export function changedSpan(before: string, after: string) {
  let start = 0;
  let endBefore = before.length;
  let endAfter = after.length;
  while (start < endBefore && start < endAfter && before[start] === after[start]) start++;
  if (start === endBefore && start === endAfter) return null;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  if (/[\uDC00-\uDFFF]/.test(before.charAt(start) + after.charAt(start))) start--;
  if (/[\uDC00-\uDFFF]/.test(before.charAt(endBefore) + after.charAt(endAfter))) {
    endBefore++;
    endAfter++;
  }
  return { start, endBefore, endAfter };
}

export type ChangedSpan = NonNullable<ReturnType<typeof changedSpan>>;

/** Reveal the text that is already in the model, without modifying the draft again. */
export function liveDecorations(model: Monaco.editor.ITextModel, span: ChangedSpan): Monaco.editor.IModelDeltaDecoration[] {
  const from = model.getPositionAt(span.start);
  const to = model.getPositionAt(span.endAfter);
  const out: Monaco.editor.IModelDeltaDecoration[] = [{
    range: { startLineNumber: from.lineNumber, endLineNumber: to.lineNumber, startColumn: 1, endColumn: 1 },
    options: { isWholeLine: true, className: "ide-live-lines" },
  }];
  // Large edits still highlight the changed block, but only a short portion types in.
  const count = span.endAfter - span.start;
  const limit = Math.min(count, 180);
  const size = Math.ceil(limit / 8);
  for (let offset = 0, phase = 0; offset < limit; offset += size, phase++) {
    const start = model.getPositionAt(span.start + offset);
    const end = model.getPositionAt(span.start + Math.min(offset + size, limit));
    out.push({
      range: { startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column },
      options: { inlineClassName: `ide-live-reveal ide-live-phase-${phase}` },
    });
  }
  return out;
}
