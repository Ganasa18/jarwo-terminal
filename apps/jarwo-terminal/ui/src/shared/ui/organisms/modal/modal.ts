// One dialog at a time over the window: a scrim, Esc or a click outside
// closes it, and focus goes back to the terminal.
import { el } from "../../../helpers/dom";

export class Modal {
  private scrim = el("div", "scrim");
  private box: HTMLElement | null = null;

  constructor(private root: HTMLElement, private onClosed: () => void) {
    this.scrim.addEventListener("mousedown", () => this.close());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.box) {
        e.preventDefault();
        this.close();
      }
    }, true);
  }

  open(box: HTMLElement): void {
    this.close(false);
    this.box = box;
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    this.root.append(this.scrim, box);
  }

  isOpen(): boolean {
    return this.box !== null;
  }

  close(refocus = true): void {
    if (!this.box) return;
    this.box.remove();
    this.scrim.remove();
    this.box = null;
    if (refocus) this.onClosed();
  }
}
