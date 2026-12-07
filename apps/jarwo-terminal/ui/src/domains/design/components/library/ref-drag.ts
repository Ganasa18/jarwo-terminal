// What a library tile carries when dragged onto the canvas, and its picture.
import type { Backend } from "@app/backend";

export const REF_DRAG = "application/x-jarwo-reference";
export interface RefDrag {
  name: string;
  note?: string;
  /** A picture in the owner's library … */
  id?: string;
  /** … or a file shipped with Buddy. */
  file?: string;
}

/** The dragged picture as a data: URL. */
export async function refPicture(backend: Backend, d: RefDrag): Promise<string> {
  if (d.id) return backend.designRefImage(d.id);
  const blob = await (await fetch(`/${d.file}`)).blob();
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
}
