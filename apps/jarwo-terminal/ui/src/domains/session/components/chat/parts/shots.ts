// Pictures in the chat (captures the agent looked at, files it sent):
// fetched only while on screen, released when scrolled away.
import { CaptureCache } from "@shared/helpers/capture-cache";
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import { icon } from "@shared/ui/atoms/icon/icon";
import type { Store } from "@app/state/store";

/** A picture and its caption; a click opens it full screen. */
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
  // A click opens the viewer (ShotLoader, which has the pictures).
  img.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      img.click();
    }
  });
  return box;
}

export class ShotLoader {
  /** Captures already fetched, by path (base64 PNG as a data URL). */
  private shots: CaptureCache;
  private shared: CaptureCache;
  private observer: IntersectionObserver | null = null;
  private observed = new Set<HTMLImageElement>();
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
    host.addEventListener("click", (event) => {
      const img = (event.target as Element).closest<HTMLImageElement>("img[data-shot]");
      if (img) this.view(img);
    });
  }

  private picture(img: HTMLImageElement): Promise<string> {
    if (img.dataset.shot?.startsWith("data:image/")) return Promise.resolve(img.dataset.shot);
    return (img.dataset.shared === "true" ? this.shared : this.shots).get(img.dataset.shot!);
  }

  /** Full screen, with the conversation's other pictures a key away (← →). */
  private view(start: HTMLImageElement): void {
    // The thread's pictures, or the Activity side's: not the same capture twice.
    const scope = start.closest(".thread, .chat-aside") ?? this.host;
    const all = [...scope.querySelectorAll<HTMLImageElement>("img[data-shot]")];
    let at = Math.max(0, all.indexOf(start));
    const dialog = el("dialog", "shot-viewer");
    const pic = el("img");
    const caption = el("small", "no-i18n");
    // A picture card's buttons (Buka di …, Simpan PNG) over the picture; they press the card's own.
    const actions = el("div", "shot-actions");
    const go = (label: string, d: string, step: number) => {
      const b = el("button", "", "");
      b.type = "button";
      b.title = t(label);
      b.setAttribute("aria-label", b.title);
      b.append(icon(d));
      b.onclick = () => show(at + step);
      b.hidden = all.length < 2;
      return b;
    };
    const prev = go("Gambar sebelumnya", "M15 5l-7 7 7 7", -1);
    const next = go("Gambar berikutnya", "M9 5l7 7-7 7", 1);
    prev.className = "prev";
    next.className = "next";
    const close = el("button", "close", "");
    close.type = "button";
    close.title = t("Tutup");
    close.setAttribute("aria-label", close.title);
    close.append(icon("M6 6l12 12|M18 6L6 18"));
    close.onclick = () => dialog.close();
    const show = (n: number) => {
      at = (n + all.length) % all.length;
      const img = all[at];
      pic.alt = img.alt;
      pic.removeAttribute("src");
      caption.textContent = `${t(img.alt)}${all.length > 1 ? ` · ${at + 1} / ${all.length}` : ""}`;
      actions.replaceChildren(...[...img.closest(".chat-art")?.querySelectorAll<HTMLButtonElement>("button[data-card-act]") ?? []].map((own) => {
        const copy = own.cloneNode(true) as HTMLButtonElement;
        copy.onclick = () => {
          own.click();
          if (own.dataset.cardAct === "open") dialog.close();
        };
        return copy;
      }));
      void this.picture(img).then((src) => { if (all[at] === img) pic.src = src; }, () => { caption.textContent = t("Gambar ini sudah tidak ada"); });
    };
    dialog.append(pic, caption, prev, next, actions, close);
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        show(at + (event.key === "ArrowLeft" ? -1 : 1));
      }
    });
    // A click on the dark around the picture closes it.
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => { dialog.remove(); start.focus(); });
    document.body.append(dialog);
    dialog.showModal();
    show(at);
  }

  /** Watches every picture now in the host. */
  watch(): void {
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
        const still = () => this.run().running && generation === this.run().generation && img.isConnected;
        void this.picture(img).then((src) => {
          if (still() && this.visible.has(img)) img.src = src;
        }, () => { if (still()) img.alt = "This capture was deleted"; });
      }
    }, { root: this.host, rootMargin: "150px" });
    const current = new Set(this.host.querySelectorAll<HTMLImageElement>("img[data-shot]"));
    for (const img of this.observed) {
      if (current.has(img)) continue;
      this.observer.unobserve(img);
      this.visible.delete(img);
    }
    for (const img of current) {
      if (!this.observed.has(img)) this.observer.observe(img);
    }
    this.observed = current;
  }

  /** Stops watching and lets go of every fetched picture. */
  release(): void {
    this.observer?.disconnect();
    this.observed.clear();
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
