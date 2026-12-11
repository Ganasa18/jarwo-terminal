// The strip over a panel that says what went wrong in it.
import { BRIDGE, textOf, type Bridge } from "../bridge";

let strip: HTMLElement | null = null;

export const Banner = {
  show(e: unknown): void {
    const message = textOf(e);
    (window as unknown as Record<symbol, Bridge>)[BRIDGE]?.fail(message);
    strip?.remove();
    strip = document.createElement("div");
    strip.className = "o-banner";
    strip.setAttribute("role", "alert");
    const text = document.createElement("span");
    text.textContent = message;
    const close = document.createElement("button");
    close.textContent = "×";
    close.onclick = () => strip?.remove();
    strip.append(text, close);
    document.body.prepend(strip);
  },
};
