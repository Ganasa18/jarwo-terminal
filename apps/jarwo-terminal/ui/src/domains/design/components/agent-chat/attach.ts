// "Send to agent" with pictures: a screenshot or design the owner wants it to
// look like. Pasted (Ctrl+V) or dropped onto the note, or
// picked as files; shown as thumbnails that can be taken out. On sending
// they are written to .jarwo/attachments/ in the workspace (Buddy checks
// they are images) and the message names them — the agents open a picture
// from its path. Thumbnails are data: URLs: the window's CSP allows images
// from 'self' and data: only, so blob: ones would not show.
import { el } from "@shared/helpers/dom";
import type { Store } from "@app/state/store";

const MAX = 6;
const MAX_BYTES = 10 * 1024 * 1024;

export class Attachments {
  /** The thumbnails, and the hidden button that opens the file picker. */
  readonly root = el("div", "dat");
  readonly button = el("button", "dc-chip");
  /** The count changed: the card enables Kirim. */
  changed = () => {};
  private files: { url: string }[] = [];
  private readonly pick = el("input");

  constructor(private readonly toast: (text: string) => void) {
    this.pick.type = "file";
    this.pick.accept = "image/png,image/jpeg,image/webp,image/gif";
    this.pick.multiple = true;
    this.pick.hidden = true;
    this.pick.addEventListener("change", () => {
      for (const f of this.pick.files ?? []) this.add(f);
      this.pick.value = "";
    });
    this.button.type = "button";
    this.button.title = "Attach a reference image — or paste (Ctrl+V) / drop on the note";
    this.button.addEventListener("click", () => this.pick.click());
    this.paint();
  }

  get size(): number {
    return this.files.length;
  }

  /** Paste and drop onto `field` (the note) add pictures. */
  bind(field: HTMLElement): void {
    field.addEventListener("paste", (e) => {
      const images = [...(e.clipboardData?.items ?? [])].filter((i) => i.type.startsWith("image/")).map((i) => i.getAsFile()).filter((f): f is File => !!f);
      if (!images.length) return;
      e.preventDefault();
      images.forEach((f) => this.add(f));
    });
    field.addEventListener("dragover", (e) => {
      if ([...(e.dataTransfer?.items ?? [])].some((i) => i.type.startsWith("image/"))) e.preventDefault();
    });
    field.addEventListener("drop", (e) => {
      const images = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (!images.length) return;
      e.preventDefault();
      images.forEach((f) => this.add(f));
    });
  }

  add(blob: Blob): void {
    if (!blob.type.startsWith("image/")) return this.toast("Attachments must be images.");
    if (blob.size > MAX_BYTES) return this.toast("The image is over 10 MB.");
    if (this.files.length >= MAX) return this.toast(`At most ${MAX} images per message.`);
    void dataUrl(blob).then(
      (url) => {
        if (this.files.length >= MAX) return;
        this.files.push({ url });
        this.paint();
      },
      () => this.toast("Cannot read the image."),
    );
  }

  clear(): void {
    this.files = [];
    this.paint();
  }

  /** Written into the workspace; their paths for the message. */
  async save(store: Store, workspace: string): Promise<string[]> {
    const out: string[] = [];
    for (const f of this.files) out.push(await store.backend.designAttach(workspace, f.url.split(",")[1] ?? ""));
    return out;
  }

  private paint(): void {
    this.root.replaceChildren();
    for (const f of this.files) {
      const item = el("div", "dat-item");
      const img = el("img");
      img.src = f.url;
      img.alt = "Reference image";
      const x = el("button", "dat-x", "×");
      x.type = "button";
      x.title = "Remove image";
      x.addEventListener("click", () => {
        this.files = this.files.filter((g) => g !== f);
        this.paint();
      });
      item.append(img, x);
      this.root.append(item);
    }
    this.root.append(this.pick);
    this.root.hidden = !this.files.length;
    this.button.textContent = this.files.length ? `Image · ${this.files.length}` : "Image";
    this.changed();
  }
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
}

/** The sentence added to the message for the agent. */
export function attachedText(paths: string[]): string {
  if (!paths.length) return "";
  return ` Reference images (open the files and match their look): ${paths.join(", ")}.`;
}
