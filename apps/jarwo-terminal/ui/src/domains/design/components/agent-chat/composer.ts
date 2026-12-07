// "Send to agent" on the Kanvas (mockup kanvas-rapi.png): one small icon on the
// canvas with the active agent's badge; a click opens the note, its pictures and
// one tidy row: session on the left, image and send on the right. It closes on a
// click outside or once sent; an unsent note stays, and the icon shows a dot.
import { Attachments, attachedText } from "./attach";
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import { ICONS, icon, iconButton, sessionChip } from "../menus/menus";
import type { Store } from "@app/state/store";
import { sendToSession } from "@domains/session/components/session-picker";

interface ComposerHooks {
  /** The session picker (shared with the chat). */
  picker(): HTMLSelectElement;
  workspace(): string;
  /** What the message is about, and how far the agent should look. */
  context(): { where: string; scope: string };
  /** A note went to the agent. */
  sent?(): void;
  toast(text: string): void;
}

export class DrawComposer {
  readonly root = el("div", "dw-send");
  private readonly attach: Attachments;
  private readonly input = el("textarea", "dw-send-note");
  private readonly pop = el("div", "dw-send-pop");
  private readonly fab = el("div", "dw-send-fab");
  private readonly chip = el("div", "dw-send-chip");
  private readonly sendButton = el("button", "dw-send-go");
  private open = false;

  constructor(private readonly store: Store, private readonly hooks: ComposerHooks) {
    this.attach = new Attachments(hooks.toast);
    this.attach.changed = () => this.paintFab();
    this.input.rows = 3;
    this.input.placeholder = "What should change? Paste or drop a reference image.";
    this.input.addEventListener("input", () => this.paintFab());
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void this.send();
      } else if (e.key === "Escape") this.toggle(false);
      e.stopPropagation();
    });
    this.attach.bind(this.input);
    this.attach.button.hidden = true;
    this.pop.hidden = true;
    this.pop.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.root.addEventListener("pointerdown", (e) => e.stopPropagation());
    document.addEventListener("pointerdown", (e) => {
      if (this.open && !this.root.contains(e.target as Node)) this.toggle(false);
    });
    this.sendButton.type = "button";
    this.sendButton.title = "Send (Ctrl+Enter)";
    this.sendButton.setAttribute("aria-label", "Send");
    this.sendButton.append(icon(ICONS.send));
    this.sendButton.addEventListener("click", () => void this.send());
    const bar = el("div", "dw-send-bar");
    bar.append(this.chip, el("span", "dw-gap"), iconButton(ICONS.image, "Attach an image", () => this.attach.button.click()), this.sendButton, this.attach.button);
    this.pop.append(this.input, this.attach.root, bar);
    this.root.append(this.pop, this.fab);
    this.paintFab();
  }

  /** Sessions changed, or the workspace: only what shows them, never the note being typed. */
  refresh(): void {
    this.paintFab();
    if (this.open) this.paintChip();
  }

  /** From Ctrl+K. */
  openNow(): void {
    this.toggle(true);
  }

  private toggle(on: boolean): void {
    this.open = on;
    this.pop.hidden = !on;
    this.paintFab();
    if (!on) return;
    this.paintChip();
    this.input.focus();
  }

  private paintFab(): void {
    const s = this.store.session(this.hooks.picker().value);
    const b = iconButton(ICONS.agent, "Send to agent", () => this.toggle(!this.open), this.open);
    if (this.input.value.trim() || this.attach.size) b.append(el("i", "dw-dot"));
    this.fab.replaceChildren(b);
    if (s) this.fab.append(badge(this.store.agent(s.agent), true));
  }

  /** The session chip; left alone while its list is open. */
  private paintChip(): void {
    if (this.chip.querySelector(".dw-pop")) return;
    const select = this.hooks.picker();
    this.pickerNow = select;
    this.sendButton.disabled = select.disabled;
    this.chip.replaceChildren(sessionChip(this.store, select));
  }

  private pickerNow: HTMLSelectElement | null = null;

  private async send(): Promise<void> {
    const text = this.input.value.trim();
    if (!text && !this.attach.size) return this.input.focus();
    const to = (this.pickerNow ?? this.hooks.picker()).value;
    if (!to) return this.hooks.toast("Start an agent session first (Ctrl+T).");
    try {
      const paths = await this.attach.save(this.store, this.hooks.workspace());
      const { where, scope } = this.hooks.context();
      await sendToSession(this.store, to, `${where}: ${text || "match the reference image."}${attachedText(paths)}\n\n${scope}`);
      this.input.value = "";
      this.attach.clear();
      this.toggle(false);
      this.hooks.sent?.();
      this.hooks.toast("Sent to the agent.");
    } catch (e) {
      this.hooks.toast(String(e));
    }
  }
}
