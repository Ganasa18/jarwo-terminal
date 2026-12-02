// Pictures onto the Kanvas from outside (mockup kanvas-referensi.png, A): a
// file chosen, an image pasted with Ctrl+V, or a file dropped from Explorer.
// Each becomes an ordinary image layer where the pointer is; large pictures are
// scaled down so the design stays light. A data: URL, since the window's CSP
// allows no blob: images.
import type { DrawCanvas } from "./draw-canvas";
import { newId, type DrawNode } from "./draw-model";

/** Longest side of a picture kept in a design. */
export const IMAGE_MAX = 1440;
const KEEP_AS_IS = 1_500_000;
/** Between a picture put beside the screens and the last of them. */
const GAP = 80;
const IMAGE_TYPES = /^image\/(png|jpe?g|webp|gif)$/;

export interface Picture {
  url: string;
  w: number;
  h: number;
  name: string;
}

export const isPicture = (f: File) => IMAGE_TYPES.test(f.type);

export function pictureFromFile(file: File): Promise<Picture> {
  return new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onerror = () => fail(new Error("Cannot read the image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => fail(new Error("Cannot read the image."));
      img.onload = () => {
        const name = file.name.replace(/\.[^.]+$/, "").trim() || "Pasted image";
        const k = Math.min(1, IMAGE_MAX / Math.max(img.width, img.height));
        if (k === 1 && file.size < KEEP_AS_IS) return ok({ url: String(reader.result), w: img.width, h: img.height, name });
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
        ok({ url: c.toDataURL("image/webp", 0.85), w: c.width, h: c.height, name });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** Over a screen: a layer in it at the pointer. Elsewhere: a frame of its own on the canvas. */
/** `extra`: set on the new layer (a reference from the library: ref, refNote, lib). */
export function placePicture(c: DrawCanvas, p: Picture, cx?: number, cy?: number, extra: Partial<DrawNode> = {}): void {
  const at = cx !== undefined && cy !== undefined ? c.toWorld(cx, cy) : null;
  const host = cx !== undefined && cy !== undefined ? c.under(cx, cy).frame : null;
  c.remember();
  if (host) {
    const box = c.box(host.id);
    const k = Math.min(1, (host.w * 0.8) / p.w, (host.h * 0.8) / p.h);
    const n: DrawNode = { id: newId(), type: "rect", name: p.name, x: Math.round(at && box ? at.x - box.x : 16), y: Math.round(at && box ? at.y - box.y : 16), w: Math.round(p.w * k), h: Math.round(p.h * k), image: p.url, imageFit: "cover", ...extra };
    c.insert(n, host);
  } else {
    // Shown at a size that reads on the canvas; the picture keeps its pixels. Its corner at the pointer,
    // and never over a screen: then beside the screens of this page.
    const k = Math.min(1, 600 / p.w);
    const w = Math.round(p.w * k);
    const h = Math.round(p.h * k);
    const spot = at ?? c.toWorld(window.innerWidth / 2, window.innerHeight / 2);
    let x = Math.round(spot.x);
    let y = Math.round(spot.y);
    const roots = c.roots();
    const hits = (bx: number, by: number) => roots.some((s) => bx < s.x + s.w && bx + w > s.x && by < s.y + s.h && by + h > s.y);
    if (hits(x, y) && roots.length) {
      x = Math.max(...roots.map((s) => s.x + s.w)) + GAP;
      y = Math.min(...roots.map((s) => s.y));
    }
    const n: DrawNode = { id: newId(), type: "frame", name: p.name, x, y, w, h, image: p.url, imageFit: "cover", clip: true, children: [], page: c.page, ...extra };
    c.insert(n, null);
  }
  c.setTool("select");
  c.commit();
}

/** The first picture in a paste or a drop, if there is one. */
export function pictureIn(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const f of data.files) if (isPicture(f)) return f;
  for (const item of data.items) {
    if (item.kind !== "file") continue;
    const f = item.getAsFile();
    if (f && isPicture(f)) return f;
  }
  return null;
}

/** A data: URL as a picture with its size. */
export function pictureFromUrl(url: string, name: string): Promise<Picture> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok({ url, w: img.width, h: img.height, name });
    img.onerror = () => fail(new Error("Cannot read the image."));
    img.src = url;
  });
}
