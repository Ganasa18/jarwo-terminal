// One layer saved as a picture (PNG, JPG, WebP or SVG) beside the design's
// exports; a slice saves the area of its screen it covers.
import { toast } from "@shared/ui/organisms/toast/toast";
import type { DrawNode } from "../../../model/document";
import type { ExportFile } from "../../../export/export";
import { imageOf, sliceView, svgOf } from "../../../render/picture";
import type { PageCtx } from "../context";

export function exportLayer(ctx: PageCtx, layer: DrawNode, format: "png" | "jpg" | "webp" | "svg", scale: number): void {
  const { s, canvas } = ctx;
  if (!s.name) return;
  const n = layer.slice ? sliceView(canvas.doc, layer) : layer;
  if (!n) return toast("A slice exports only on a screen");
  const base = n.name.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "layer";
  const mime = format === "jpg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
  const file: Promise<ExportFile> = format === "svg"
    ? Promise.resolve({ path: `${base}.svg`, content: svgOf(canvas.doc, n) })
    : imageOf(canvas.doc, n, scale, mime).then((url) => ({ path: `${base}@${scale}x.${format}`, content: url.slice(url.indexOf(",") + 1), base64: true }));
  void file
    .then((f) => ctx.store.backend.designWriteExport(s.workspace, "", `${s.name}-layers`, [f]).then((done) => toast(`Saved ${f.path} in ${done.dir}`)))
    .catch((e) => toast(`Export failed: ${e instanceof Error ? e.message : e}`));
}
