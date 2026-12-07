import { el } from "@shared/helpers/dom";

export interface TabItem {
  key: string;
  revision?: string;
  create(): HTMLElement;
}

interface MountedTab {
  node: HTMLElement;
  revision?: string;
}

const EASE = "cubic-bezier(.22, 1, .36, 1)";

/** Keep live tabs in place across status updates. The active shape moves independently of their labels. */
export class PaneTabStrip {
  readonly root = el("div", "tabs pane-tabs");
  private readonly list = el("div", "pane-tab-list");
  private readonly shape = el("span", "pane-tab-shape");
  private readonly reduced = matchMedia("(prefers-reduced-motion: reduce)");
  private readonly observer = new ResizeObserver(() => {
    this.needsReveal = true;
    this.layout();
  });
  private mounted = new Map<string, MountedTab>();
  private active = "";
  private needsReveal = false;

  constructor(...actions: HTMLElement[]) {
    this.root.dataset.drag = "";
    this.shape.setAttribute("aria-hidden", "true");
    this.root.append(this.list, ...actions);
    this.observer.observe(this.list);
  }

  update(items: TabItem[], active: string): void {
    if (active === this.active && items.length === this.mounted.size && [...this.mounted].every(([key, tab], i) => (
      key === items[i].key && tab.revision === items[i].revision
    ))) return;
    const motion = this.canAnimate();
    const previous = motion && active !== this.active && this.shape.isConnected
      ? this.shape.getBoundingClientRect() : null;
    const next = new Map<string, MountedTab>();
    const entered: HTMLElement[] = [];
    for (const { key, revision, create } of items) {
      const old = this.mounted.get(key);
      const tab = old && old.revision === revision ? old : { node: this.wrap(create()), revision };
      if (!old && motion) entered.push(tab.node);
      tab.node.classList.toggle("on", key === active);
      next.set(key, tab);
    }
    for (const [key, tab] of this.mounted) {
      if (next.get(key) === tab) continue;
      if (motion && !next.has(key)) this.exit(tab.node);
      tab.node.remove();
    }
    let sibling = this.list.firstElementChild;
    for (const { node } of next.values()) {
      if (node === sibling) sibling = sibling.nextElementSibling;
      else this.list.insertBefore(node, sibling);
    }

    const target = next.get(active)?.node;
    if (!target) this.shape.remove();
    else if (this.shape.parentElement !== target) {
      this.shape.getAnimations().forEach((animation) => animation.cancel());
      target.prepend(this.shape);
      this.needsReveal = true;
      if (previous?.width) {
        this.layout();
        const end = this.shape.getBoundingClientRect();
        if (end.width) {
          const delta = previous.left - end.left;
          const scale = previous.width / end.width;
          this.shape.animate([
            { transform: `translateX(${delta}px) scaleX(${scale})` },
            { transform: "none" },
          ], { duration: 200, easing: EASE });
        }
      }
    }
    for (const tab of entered) {
      tab.querySelector(".pane-tab-content")?.animate([
        { opacity: 0, transform: "scale(.85)" },
        { opacity: 1, transform: "none" },
      ], { duration: 160, easing: EASE });
    }
    this.active = active;
    this.mounted = next;
  }

  fade(pane: HTMLElement): void {
    if (!this.canAnimate()) return;
    pane.animate([{ opacity: .65 }, { opacity: 1 }], { duration: 140, easing: EASE });
  }

  /** Brings the active tab into sight again (a row taken off the page and put back loses its scroll). */
  reveal(): void {
    this.needsReveal = true;
    this.layout();
  }

  layout(): void {
    const tab = this.shape.parentElement;
    if (!this.needsReveal || !tab || !this.list.clientWidth) return;
    const viewport = this.list.getBoundingClientRect();
    const rect = tab.getBoundingClientRect();
    const join = parseFloat(getComputedStyle(this.list).paddingLeft);
    if (rect.right + join > viewport.right) this.list.scrollLeft += rect.right + join - viewport.right;
    else if (rect.left - join < viewport.left) this.list.scrollLeft += rect.left - join - viewport.left;
    this.needsReveal = false;
  }

  dispose(): void {
    this.observer.disconnect();
  }

  private canAnimate(): boolean {
    return !this.reduced.matches && !document.body.classList.contains("session-dragging") && this.root.offsetWidth > 0;
  }

  private wrap(tab: HTMLElement): HTMLElement {
    const content = el("span", "pane-tab-content");
    content.append(...tab.childNodes);
    tab.append(content);
    return tab;
  }

  /** The exiting copy has no actions, drag handle, or place in the tab order. */
  private exit(tab: HTMLElement): void {
    const rect = tab.getBoundingClientRect();
    const viewport = this.list.getBoundingClientRect();
    const clipLeft = Math.max(0, viewport.left - rect.left);
    const clipRight = Math.max(0, rect.right - viewport.right);
    if (!rect.width || clipLeft + clipRight >= rect.width) return;
    const root = this.root.getBoundingClientRect();
    const copy = el("div", "tab pane-tab-exit");
    copy.inert = true;
    copy.setAttribute("aria-hidden", "true");
    copy.classList.toggle("git", tab.classList.contains("git"));
    copy.append(tab.querySelector(".pane-tab-content")!.cloneNode(true));
    Object.assign(copy.style, {
      left: `${rect.left - root.left}px`,
      top: `${rect.top - root.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      clipPath: `inset(0 ${clipRight}px 0 ${clipLeft}px)`,
    });
    this.root.prepend(copy);
    const animation = copy.animate([
      { opacity: 1, transform: "none" },
      { opacity: 0, transform: "scale(.82)" },
    ], { duration: 120, easing: EASE });
    animation.onfinish = animation.oncancel = () => copy.remove();
  }
}
