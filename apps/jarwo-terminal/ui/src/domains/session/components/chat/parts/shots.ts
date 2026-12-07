// Pictures in the chat (captures the agent looked at, files it sent):
// fetched only while on screen, released when scrolled away.
import { CaptureCache } from "@shared/helpers/capture-cache";
import { el } from "@shared/helpers/dom";
import type { Store } from "@app/state/store";

/** A picture and its caption; a click makes it big. */
export function shotView(path: string, caption: string, shared = false): HTMLElement {
  const box = el("div", "shotv");
  const img = el("img");
  img.dataset.shot = path;
  if (shared) img.dataset.shared = "true";
  img.style.aspectRatio = "150 / 96";
  img.onload = () => { if (img.naturalWidth && img.naturalHeight) img.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`; };
  img.alt = caption;
  img.title = "Perbesar gambar";
  img.tabIndex = 0;
  const text = el("small", "", caption);
  box.append(img, text);
  img.addEventListener("click", () => box.classList.toggle("big"));
  img.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      box.classList.toggle("big");
    }
  });
  return box;
}

export class ShotLoader {
  /** Captures already fetched, by path (base64 PNG as a data URL). */
  private shots: CaptureCache;
  private shared: CaptureCache;
  private observer: IntersectionObserver | null = null;
  private visible = new Set<HTMLImageElement>();

  constructor(
    private readonly host: HTMLElement,
    store: Store,
    id: string,
    /** Whether the view still runs, and which run it is. */
    private readonly run: () => { running: boolean; generation: number },
  ) {
    this.shots = new CaptureCache((path) => store.backend.shot(path).then((b64) => `data:image/png;base64,${b64}`));
    this.shared = new CaptureCache((path) => store.backend.chatImage(id, path));
  }

  /** Watches every picture now in the host. */
  watch(): void {
    this.observer?.disconnect();
    this.visible.clear();
    if (!this.run().running) return;
    this.observer ??= new IntersectionObserver((entries) => {
      if (!this.run().running) return;
      for (const entry of entries) {
        const img = entry.target as HTMLImageElement;
        if (!img.isConnected) continue;
        if (!entry.isIntersecting) {
          this.visible.delete(img);
          img.removeAttribute("src");
          continue;
        }
        this.visible.add(img);
        const generation = this.run().generation;
        const cache = img.dataset.shared === "true" ? this.shared : this.shots;
        const still = () => this.run().running && generation === this.run().generation && img.isConnected;
        void cache.get(img.dataset.shot!).then((src) => {
          if (still() && this.visible.has(img)) img.src = src;
        }, () => { if (still()) img.alt = "This capture was deleted"; });
      }
    }, { root: this.host, rootMargin: "150px" });
    for (const img of this.host.querySelectorAll<HTMLImageElement>("img[data-shot]")) this.observer.observe(img);
  }

  /** Stops watching and lets go of every fetched picture. */
  release(): void {
    this.observer?.disconnect();
    this.visible.clear();
    this.shots.clear();
    this.shared.clear();
    for (const img of this.host.querySelectorAll("img[data-shot]")) img.removeAttribute("src");
  }

  /** The renderer is thrown away. */
  drop(): void {
    this.observer = null;
  }
}
