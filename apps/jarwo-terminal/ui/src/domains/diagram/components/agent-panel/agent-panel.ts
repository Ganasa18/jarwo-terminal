// The Agen tab beside a diagram: the session the request goes to, the talk
// so far (what the owner asked, what the agent changed and what it guessed,
// each change with Batalkan), quick asks, and the box to type in. The
// request goes into the session's CLI; the agent answers through
// diagram_baca / diagram_tulis, so a change arrives here and on the canvas.
import type { Store } from "@app/state/store";
import { sessionField, sessionPicker } from "@domains/session/components/session-picker";
import { el } from "@shared/helpers/dom";
import type { DiagramChat } from "../../hooks/use-diagram-chat";
import type { AgentChange } from "../../model/agent-change";
import { QUICK } from "../../model/ask";

export interface AgentPanelActions {
  /** Types the request into `session`; `toSequence` asks for a new sequence from this flow. */
  send(session: string, request: string, toSequence: boolean): Promise<void>;
  undo(change: AgentChange): void;
  open(name: string): void;
}

export interface PanelView {
  root: string;
  name: string;
  sequence: boolean;
  /** The flow this diagram was made from. */
  from?: string;
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** A name or the agent's own words: shown as written, never translated. */
function raw(tag: keyof HTMLElementTagNameMap, cls: string, text: string): HTMLElement {
  const e = el(tag, cls, text);
  e.dataset.noI18n = "";
  return e;
}

/** "+2 bentuk · garis 5 → 7", each part on its own so each is translated. */
export function changeLine(line: string, cls: string): HTMLElement {
  const box = el("span", cls);
  line.split(" · ").forEach((part, i) => {
    if (i) box.append(" · ");
    box.append(el("span", "", part));
  });
  return box;
}

export class DiagramAgentPanel {
  readonly root = el("div", "gagent");
  private readonly head = el("div", "ga-head");
  private readonly thread = el("div", "ga-thread");
  private readonly quick = el("div", "ga-quick");
  private readonly input = el("textarea", "vin ga-in");
  private readonly send = el("button", "btn pri ga-send", "Kirim");
  private select: HTMLSelectElement | null = null;
  private view: PanelView | null = null;
  private sending = false;

  constructor(private readonly store: Store, private readonly chat: DiagramChat, private readonly actions: AgentPanelActions) {
    const compose = el("div", "ga-compose");
    this.input.rows = 3;
    this.input.placeholder = "Minta perubahan, mis. tambahkan verifikasi OTP setelah login";
    this.input.addEventListener("input", () => this.paintSend());
    this.input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      void this.submit(this.input.value.trim(), false);
    });
    this.send.type = "button";
    this.send.addEventListener("click", () => void this.submit(this.input.value.trim(), false));
    const row = el("div", "ga-compose-row");
    row.append(el("span", "ga-hint", "Enter kirim · Shift+Enter baris baru"), this.send);
    compose.append(this.input, row);
    this.root.append(this.head, this.thread, this.quick, compose);
    chat.state.subscribe(() => this.paintThread());
  }

  paint(view: PanelView | null): void {
    this.view = view;
    this.paintHead();
    this.paintThread();
    this.paintQuick();
    this.paintSend();
  }

  /** Sessions came or went: the picker again, keeping the choice. */
  paintHead(): void {
    const view = this.view;
    this.head.replaceChildren();
    if (!view) return;
    const was = this.select?.value;
    const select = sessionPicker(this.store, view.root);
    if (was && [...select.options].some((o) => o.value === was && !o.disabled)) select.value = was;
    select.addEventListener("change", () => this.paintSend());
    this.select = select;
    this.head.append(sessionField(this.store, select));
  }

  private get session(): string {
    return this.select && !this.select.disabled ? this.select.value : "";
  }

  private async submit(request: string, toSequence: boolean): Promise<void> {
    if (this.sending || !this.view || !this.session || (!request && !toSequence)) return;
    this.sending = true;
    this.paintSend();
    try {
      await this.actions.send(this.session, request, toSequence);
      if (!toSequence) this.input.value = "";
    } finally {
      this.sending = false;
      this.paintSend();
    }
  }

  private paintSend(): void {
    const off = this.sending || !this.session;
    this.send.disabled = off || !this.input.value.trim();
    this.input.disabled = !this.view;
    for (const b of this.quick.querySelectorAll("button")) b.disabled = off;
  }

  private paintQuick(): void {
    this.quick.replaceChildren();
    const view = this.view;
    if (!view) return;
    for (const q of view.sequence ? QUICK.sequence : QUICK.flow) {
      const b = el("button", "ga-chip", q.label);
      b.type = "button";
      const toSequence = q.id === "sequence";
      b.title = toSequence ? "Agen membuat diagram urutan baru dari alur ini; alur ini tidak diubah" : ("text" in q ? q.text : "");
      b.addEventListener("click", () => void this.submit("text" in q ? q.text : "", toSequence));
      this.quick.append(b);
    }
  }

  private paintThread(): void {
    const view = this.view;
    const out: HTMLElement[] = [];
    if (!view) {
      this.thread.replaceChildren(el("p", "ga-empty", "Pilih atau buat diagram"));
      return;
    }
    const entries = this.chat.about(view.root, view.name, view.from);
    if (!entries.length) {
      out.push(el("p", "ga-empty", "Minta agen mengubah diagram ini, atau jadikan alur ini sequence diagram. Perubahannya muncul di sini dan di kanvas, dan bisa dibatalkan."));
      if (!this.session) out.push(el("p", "ga-empty warn", "Buka sesi agen (Claude Code, Codex …) di workspace ini dulu."));
    }
    for (const e of entries) {
      if (e.kind === "ask") {
        const bubble = el("div", "ga-ask");
        if (e.name !== view.name) bubble.append(raw("small", "ga-on", e.name));
        // The owner's own words as typed; a quick ask's in the window's language.
        bubble.append(e.toSequence ? el("p", "", e.text) : raw("p", "", e.text), el("small", "ga-time", clock(e.at)));
        out.push(bubble);
      } else out.push(this.card(e.change, view));
    }
    const w = this.chat.state.value.working;
    if (w && w.root === view.root && (w.name === view.name || w.name === view.from)) {
      const row = el("div", "ga-working");
      row.append(el("i", "ga-dot"), el("span", "", "Agen bekerja"), raw("small", "", w.doing));
      out.push(row);
    }
    this.thread.replaceChildren(...out);
    this.thread.scrollTop = this.thread.scrollHeight;
  }

  private card(c: AgentChange, view: PanelView): HTMLElement {
    const card = el("div", `ga-change${c.undone ? " undone" : ""}`);
    const top = el("div", "ga-change-top");
    top.append(el("b", "", c.before ? "Agen mengubah" : "Agen membuat"), raw("span", "ga-name", c.name), el("small", "ga-time", clock(c.at)));
    card.append(top, changeLine(c.line, "ga-line"));
    if (c.note) card.append(raw("p", "ga-note", c.note));
    if (c.added.length) {
      const list = el("div", "ga-added");
      for (const t of c.added.slice(0, 5)) list.append(raw("span", "", `+ ${t}`));
      if (c.added.length > 5) list.append(el("span", "more", `+${c.added.length - 5} lagi`));
      card.append(list);
    }
    if (c.assumption) {
      const box = el("div", "ga-assume");
      box.append(el("b", "", "Asumsi — periksa"), raw("p", "", c.assumption));
      card.append(box);
    }
    const acts = el("div", "ga-acts");
    if (c.name !== view.name) {
      const open = el("button", "btn", "Buka");
      open.type = "button";
      open.addEventListener("click", () => this.actions.open(c.name));
      acts.append(open);
    }
    if (c.undone) acts.append(el("span", "ga-undone", "Dibatalkan"));
    else {
      const undo = el("button", "btn", "Batalkan");
      undo.type = "button";
      undo.title = c.before ? "Kembalikan diagram seperti sebelum diubah agen" : "Hapus diagram yang dibuat agen";
      undo.addEventListener("click", () => this.actions.undo(c));
      acts.append(undo);
    }
    card.append(acts);
    return card;
  }
}
