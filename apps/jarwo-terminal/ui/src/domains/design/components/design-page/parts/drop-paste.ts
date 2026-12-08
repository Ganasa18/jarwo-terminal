// What comes onto the canvas from elsewhere: a component dragged from the side
// panel, a library picture (marked as a reference), a picture file dropped,
// or a picture pasted where the pointer last was.
import { toast } from "@shared/ui/organisms/toast/toast";
import { cancelLayerPaste } from "../../canvas/interaction/keys";
import { refPicture, REF_DRAG, type RefDrag } from "../../library/library";
import { pictureFromFile, pictureFromUrl, pictureIn, placePicture } from "../../references/picture-drop";
import { DRAG_TYPE } from "../../side-panel/side-panel";
import { addInstance } from "../actions";
import type { PageCtx } from "../context";

/** A library picture onto the canvas, marked as a reference with its note. */
export function useReference(ctx: PageCtx, d: RefDrag, x?: number, y?: number): void {
  void refPicture(ctx.store.backend, d)
    .then((url) => pictureFromUrl(url, d.name))
    .then((p) => placePicture(ctx.canvas, p, x, y, { ref: true, ...(d.note ? { refNote: d.note } : {}), ...(d.id ? { lib: d.id } : {}) }), (err: Error) => toast(err.message));
}

export function acceptDrops(ctx: PageCtx): void {
  const { canvas } = ctx;
  canvas.root.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types.includes(DRAG_TYPE) || e.dataTransfer?.types.includes(REF_DRAG) || e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
  canvas.root.addEventListener("drop", (e) => {
    const ref = e.dataTransfer?.getData(REF_DRAG);
    if (ref) {
      e.preventDefault();
      ctx.design.querySelector(".dl-dim")?.dispatchEvent(new Event("jarwo-reference-dropped"));
      return useReference(ctx, JSON.parse(ref) as RefDrag, e.clientX, e.clientY);
    }
    const id = e.dataTransfer?.getData(DRAG_TYPE);
    const file = id ? null : pictureIn(e.dataTransfer);
    if (!id && !file) return;
    e.preventDefault();
    if (id) return addInstance(canvas, id, e.clientX, e.clientY);
    const at = { x: e.clientX, y: e.clientY };
    void pictureFromFile(file!).then((p) => placePicture(canvas, p, at.x, at.y), (err: Error) => toast(err.message));
  });
  // A picture pasted from outside (a screenshot, a copied image): where the pointer last was.
  let pointer: { x: number; y: number } | null = null;
  canvas.root.addEventListener("pointermove", (e) => (pointer = { x: e.clientX, y: e.clientY }));
  document.addEventListener("paste", (e) => {
    if (!canvas.active || canvas.editing || (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
    const file = pictureIn(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    cancelLayerPaste();
    const at = pointer;
    void pictureFromFile(file).then((p) => placePicture(canvas, p, at?.x, at?.y), (err: Error) => toast(err.message));
  });
  // No paste event came (WebView2 with nothing editable focused): read the clipboard itself.
  canvas.pastePicture = async () => {
    const file = await clipboardPicture();
    if (!file) return false;
    const at = pointer;
    await pictureFromFile(file).then((p) => placePicture(canvas, p, at?.x, at?.y), (err: Error) => toast(err.message));
    return true;
  };
}

/** The first picture on the system clipboard, or null (none, or reading it is not allowed). */
async function clipboardPicture(): Promise<File | null> {
  if (!navigator.clipboard?.read) return null;
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((t) => /^image\/(png|jpe?g|webp|gif)$/.test(t));
    if (type) return new File([await item.getType(type)], "Pasted image", { type });
  }
  return null;
}

/** A picture from the PC, as a data: URL (the window's CSP allows no other), not too big. */
export function pickImage(done: (url: string, w: number, h: number) => void): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/png,image/jpeg,image/webp,image/gif";
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (file) void pictureFromFile(file).then((p) => done(p.url, p.w, p.h), (e: Error) => toast(e.message));
  });
  input.click();
}
