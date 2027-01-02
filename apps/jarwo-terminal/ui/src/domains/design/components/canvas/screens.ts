// Which screens of the Kanvas are built. Only those on screen and big enough
// become DOM, at most MAX_NEAR, and each is built again only when it changed;
// the others are a picture, drawn once from the document, one at a time.
import { el } from "@shared/helpers/dom";
import { fontsUsed, loadFonts } from "../../render/fonts";
import { PRESETS, screenOf, type DrawDoc, type DrawNode } from "../../model/document";
import { pictureOf } from "../../render/picture";

const MAX_NEAR = 24;
/** Smaller than this on screen: a picture does. */
const MIN_NEAR = 140;

interface Drawn {
  key: string;
  node: HTMLElement;
  label: HTMLElement;
}

interface ScreensHost {
  doc(): DrawDoc;
  active(): boolean;
  view(): { x: number; y: number; s: number };
  rect(): DOMRect;
  roots(): DrawNode[];
  /** Screens that stay built: what is selected. */
  keep(): string[];
  /** The screens agents are being shown building. */
  playing(): string[];
  waiting(id: string): boolean;
  build(n: DrawNode, parent: DrawNode | null): HTMLElement;
  /** The screen as the canvas shows it now: its boxes only, or whole (domains/design/render/box-view.ts). */
  seen(s: DrawNode): DrawNode;
  drawn(): void;
}

export class ScreenLayer {
  private readonly drawn = new Map<string, Drawn>();
  private readonly pictures = new Map<string, { key: string; url: string }>();
  private sharedText = "";
  private sharedVersion = 0;
  private picturing = false;
  /** Near set last built: nothing to do while it stays the same. */
  nearKey = "";

  constructor(private readonly world: HTMLElement, private readonly host: ScreensHost) {}

  reset(): void {
    this.drawn.clear();
    this.pictures.clear();
    this.world.replaceChildren();
  }

  private onScreen(n: DrawNode): boolean {
    const r = this.host.rect();
    const { x, y, s } = this.host.view();
    return x + n.x * s < r.width && x + (n.x + n.w) * s > 0 && y + n.y * s < r.height && y + (n.y + n.h) * s > 0;
  }

  /** Which screens are built now: nearest the middle; what is being worked on always. */
  near(roots: DrawNode[]): Set<string> {
    const doc = this.host.doc();
    const r = this.host.rect();
    const { x, y, s } = this.host.view();
    const always = new Set<string>();
    for (const id of this.host.keep()) {
      const held = screenOf(doc, id)?.id ?? id;
      if (roots.some((n) => n.id === held)) always.add(held);
    }
    for (const id of this.host.playing()) always.add(id);
    const fits = roots
      .filter((n) => !r.width || (this.onScreen(n) && Math.max(n.w, n.h) * s >= MIN_NEAR))
      .map((n) => ({ id: n.id, far: Math.hypot(x + (n.x + n.w / 2) * s - r.width / 2, y + (n.y + n.h / 2) * s - r.height / 2) }))
      .sort((a, b) => a.far - b.far);
    for (const f of fits) if (always.size < MAX_NEAR || always.has(f.id)) always.add(f.id);
    return always;
  }

  /** While moving: drawn again only when another screen comes near or goes far. */
  moved(): void {
    const near = [...this.near(this.host.roots())].sort().join("|");
    if (near !== this.nearKey) this.render();
  }

  render(): void {
    const doc = this.host.doc();
    loadFonts(fontsUsed(doc));
    const shared = JSON.stringify([doc.components, doc.tokens, doc.numbers, doc.styles, doc.preview]);
    if (shared !== this.sharedText) {
      this.sharedText = shared;
      this.sharedVersion++;
    }
    const roots = this.host.roots();
    const near = this.near(roots);
    this.nearKey = [...near].sort().join("|");
    const seen = new Set<string>();
    let moved = false;
    let last: Element | null = null;
    for (const s of roots) {
      seen.add(s.id);
      const key = near.has(s.id) ? `${this.sharedVersion}|${JSON.stringify(s)}` : `far|${s.x},${s.y},${s.w},${s.h},${s.fill},${this.pictures.get(s.id)?.url.length ?? 0}`;
      let d = this.drawn.get(s.id);
      if (d?.key !== key) {
        const node = near.has(s.id) ? this.host.build(this.host.seen(s), null) : this.farOf(s);
        const label = d?.label ?? el("div", "dw-label");
        label.dataset.screen = s.id;
        const device = PRESETS.find((p) => p.w === s.w);
        const dim = el("span", "", device ? `${device.name} ${s.w}` : `${s.w}`);
        label.replaceChildren(el("b", "", s.name), dim);
        label.style.left = `${s.x}px`;
        label.style.top = `${s.y}px`;
        if (d) d.node.replaceWith(node);
        d = { key, node, label };
        this.drawn.set(s.id, d);
      }
      d.node.classList.toggle("dw-wait", this.host.waiting(s.id));
      if (d.label.previousElementSibling !== last || d.label.parentElement !== this.world || d.node.previousElementSibling !== d.label) moved = true;
      last = d.node;
    }
    for (const [id, d] of this.drawn) {
      if (seen.has(id)) continue;
      d.node.remove();
      d.label.remove();
      this.drawn.delete(id);
    }
    if (moved) this.world.replaceChildren(...roots.flatMap((s) => [this.drawn.get(s.id)!.label, this.drawn.get(s.id)!.node]));
    this.host.drawn();
    this.nextPicture(near, roots);
  }

  /** A screen not built: its size, its colour, its picture if there is one yet. */
  private farOf(s: DrawNode): HTMLElement {
    const d = el("div", "dw-far");
    d.dataset.id = s.id;
    Object.assign(d.style, { left: `${s.x}px`, top: `${s.y}px`, width: `${s.w}px`, height: `${s.h}px` });
    const url = this.pictures.get(s.id)?.url;
    if (url) {
      const img = el("img");
      img.src = url;
      img.alt = "";
      img.draggable = false;
      d.append(img);
    }
    return d;
  }

  /** One picture at a time, of a screen in view; none while nothing needs it. */
  private nextPicture(near: Set<string>, roots: DrawNode[]): void {
    if (this.picturing || !this.host.active()) return;
    const key = (n: DrawNode) => `${this.sharedVersion}|${JSON.stringify(n)}`;
    const next = roots.find((n) => !near.has(n.id) && this.pictures.get(n.id)?.key !== key(n) && this.onScreen(n));
    if (!next) return;
    this.picturing = true;
    const wanted = key(next);
    void pictureOf(this.host.doc(), this.host.seen(next)).then(
      (url) => this.pictures.set(next.id, { key: wanted, url }),
      () => this.pictures.set(next.id, { key: wanted, url: this.pictures.get(next.id)?.url ?? "" }),
    ).finally(() => {
      this.picturing = false;
      window.setTimeout(() => this.render(), 16);
    });
  }
}
