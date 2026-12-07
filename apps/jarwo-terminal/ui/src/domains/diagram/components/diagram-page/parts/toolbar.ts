// The bar over the canvas: tools, undo, line routes, snap and zoom — or, for
// an Urutan, copying its text and saving its picture.
import { el } from "@shared/helpers/dom";
import { toast } from "@shared/ui/organisms/toast/toast";
import type { Route } from "../../../model/diagram";
import type { PageCtx } from "../context";

export function drawTools(ctx: PageCtx, tools: HTMLElement, exportPicture: () => Promise<string>): void {
  const { s, canvas, seq } = ctx;
  const btn = (label: string, title: string, on: boolean, run: () => void) => {
    const b = el("button", `ti${on ? " on" : ""}`, label);
    b.type = "button";
    b.title = title;
    b.addEventListener("click", run);
    return b;
  };
  if (s.sequence) {
    tools.replaceChildren(
      btn("Salin teks", "Tempel di websequencediagrams.com atau sequencediagram.org", false, () => {
        void navigator.clipboard.writeText(seq.text).then(() => toast("Teks diagram disalin."), (e) => toast(String(e)));
      }),
      btn("Simpan PNG", "Gambar diagram ke .jarwo/diagrams", false, () => void exportPicture().then((p) => p && toast(`PNG disimpan: ${p}`))),
      el("span", "dscale-n", `${s.name}.diag · urutan${s.status ? ` · ${s.status}` : ""}`),
    );
    return;
  }
  const set = (change: () => void) => () => {
    change();
    ctx.drawTools();
  };
  const route = (r: Route, label: string) => btn(label, `Garis baru: ${label}`, canvas.route === r, set(() => (canvas.route = r)));
  tools.replaceChildren(
    btn("↖", "Pilih (V)", canvas.tool === "select", set(() => (canvas.tool = "select"))),
    btn("✋", "Geser kanvas (spasi + seret)", canvas.tool === "hand", set(() => (canvas.tool = "hand"))),
    el("span", "gsep"),
    btn("↶", "Urungkan (Ctrl+Z)", false, () => canvas.undo()),
    btn("↷", "Ulangi (Ctrl+Y)", false, () => canvas.redo()),
    el("span", "gsep"),
    route("straight", "─"), route("orthogonal", "┐"), route("curved", "⌒"),
    el("span", "gsep"),
    btn("⊞", canvas.snapOn ? "Snap ke grid: nyala" : "Snap ke grid: mati", canvas.snapOn, set(() => (canvas.snapOn = !canvas.snapOn))),
    btn("−", "Perkecil (Ctrl −)", false, () => canvas.zoomBy(1 / 1.2)),
    btn(`${Math.round(canvas.view.s * 100)}%`, "Pas semua (Ctrl 0)", false, () => canvas.fit()),
    btn("+", "Perbesar (Ctrl +)", false, () => canvas.zoomBy(1.2)),
    el("span", "dscale-n", s.name ? `${s.name}.diag${s.status ? ` · ${s.status}` : ""}` : "Pilih atau buat diagram"),
  );
}
