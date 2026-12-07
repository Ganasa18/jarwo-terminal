// Under the canvas: what the diagram holds, and "Tambahkan ke chat" — the
// diagram as Markdown and a picture beside it, the agent told where.
import { sendToSession, sessionField, sessionPicker } from "@domains/session/components/session-picker";
import { el } from "@shared/helpers/dom";
import { toast } from "@shared/ui/organisms/toast/toast";
import { toMarkdown } from "../../../model/diagram";
import { toMarkdown as sequenceMarkdown } from "../../../model/sequence";
import type { PageCtx } from "../context";

/** The diagram as the agent reads it, and its picture (base64 PNG). */
export async function exported(ctx: PageCtx): Promise<{ markdown: string; png: string }> {
  const { s, canvas, seq } = ctx;
  return s.sequence ? { markdown: sequenceMarkdown(seq.text, s.name), png: await seq.png() } : { markdown: toMarkdown(canvas.doc, s.name), png: await canvas.png() };
}

export function drawFoot(ctx: PageCtx, foot: HTMLElement): void {
  const { store, s, canvas, seq } = ctx;
  foot.replaceChildren();
  if (!s.name) return;
  const target = sessionPicker(store, s.workspace);
  const send = el("button", "btn pri", "Tambahkan ke chat");
  send.type = "button";
  send.disabled = target.disabled || (s.sequence ? !seq.text.trim() : !canvas.doc.nodes.length);
  send.title = s.sequence ? "Teks + gambar disimpan di samping diagram; agen diberi tahu tempatnya" : "Mermaid + gambar disimpan di samping diagram; agen diberi tahu tempatnya";
  send.addEventListener("click", async () => {
    send.disabled = true;
    try {
      const { markdown, png } = await exported(ctx);
      const paths = await store.backend.diagramExport(s.workspace, s.name, markdown, png);
      await sendToSession(store, target.value, `Lihat diagram "${s.name}": ${paths.mermaid} (${s.sequence ? "teks urutan, sintaks websequencediagrams" : "Mermaid + catatan"})${paths.png ? ` dan ${paths.png} (gambar)` : ""}.`);
      toast("Diagram dikirim ke agen.");
    } catch (e) {
      toast(String(e));
    } finally {
      send.disabled = false;
    }
  });
  foot.append(el("span", "gcount", s.sequence ? seq.counts() : `${canvas.doc.nodes.length} bentuk · ${canvas.doc.edges.length} garis`), sessionField(store, target), send);
}
