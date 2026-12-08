// The QA page's left column: the QA sessions (the playground's tries and
// explorations, the Pipeline's testers that hold a VM) and the chosen one's
// chat, to watch an agent drive the VM and stop it for a test of its own
// (Interupsi: Esc to the agent, then the message). "+" opens a new try: one
// thing an agent is told to try on the playground. Rows are agent logo +
// workspace + branch (sessionLabel), never a session title.
import type { Store } from "@app/state/store";
import type { Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { icon } from "@shared/ui/atoms/icon/icon";
import { ChatView } from "@domains/session/components/chat";
import type { Requests } from "@domains/session";
import { sessionLabel } from "@domains/session/components/session-picker/session-picker";
import type { QaHook, QaState } from "../../../hooks/use-qa";
import { vmLabel } from "./runs";

export interface QaSessionRow {
  id: string;
  /** "Playground · …", "Jelajah · dari 2 contoh", "Pipeline · ISS-003" */
  mode: string;
  at: number;
}

/** The QA sessions, newest first: the playground's log and the testers now. */
export function qaSessions(s: QaState): QaSessionRow[] {
  const status = s.status;
  if (!status) return [];
  const rows = new Map<string, QaSessionRow>();
  for (const t of status.testers) rows.set(t.session, { id: t.session, mode: `Pipeline · ${vmLabel({ name: t.vm }, status)}`, at: Number.MAX_SAFE_INTEGER });
  for (const q of status.log.sessions) {
    if (rows.has(q.session)) continue;
    const mode = q.kind === "jelajah" ? `Jelajah · dari ${q.examples.length} contoh` : `Playground · ${q.label}`;
    rows.set(q.session, { id: q.session, mode, at: q.at });
  }
  return [...rows.values()].sort((a, b) => b.at - a.at).slice(0, 20);
}

function state(sess: Session | undefined): [string, string] {
  if (!sess || !sess.alive) return ["selesai", "off"];
  if (sess.state === "busy") return ["jalan", "busy"];
  if (sess.state === "ask") return ["menunggu", "ask"];
  return ["siap", "ok"];
}

const PLUS = "M12 5v14|M5 12h14";
const STOP = "M6 6h12v12H6z";

export class QaSessions {
  readonly root = el("div", "qchat");
  private top = el("div", "qc-top");
  private list = el("div", "qc-list");
  private head = el("div", "qc-h");
  private body = el("div", "qc-body");
  private chat: ChatView | null = null;
  private draft = el("textarea", "qc-draft");
  private newTry: HTMLElement;

  constructor(private readonly store: Store, private readonly requests: Requests, private readonly hook: QaHook) {
    this.root.append(this.top, this.list, this.head, this.body);
    this.newTry = this.tryBox();
  }

  paint(): void {
    const s = this.hook.state.value;
    const rows = qaSessions(s);
    this.drawTop(s);
    this.drawList(s, rows);
    const shown = s.session && rows.some((r) => r.id === s.session) ? s.session : "";
    this.drawHead(s, shown, rows.find((r) => r.id === shown));
    this.drawBody(shown);
  }

  /** Sessions changed (state, alive): rows and chat follow, the thread untouched. */
  refresh(): void {
    this.paint();
    this.chat?.refresh();
  }

  dispose(): void {
    this.chat?.destroy();
    this.chat = null;
  }

  private drawTop(s: QaState): void {
    const plus = el("button", "qc-new");
    plus.type = "button";
    plus.title = "Coba baru: suruh agen coba satu hal di playground";
    plus.setAttribute("aria-label", "Coba baru");
    plus.append(icon(PLUS));
    plus.classList.toggle("on", !s.session);
    plus.addEventListener("click", () => this.hook.selectSession(""));
    const ws = s.workspace.split(/[\\/]/).filter(Boolean).pop() ?? "";
    const where = el("small", "", ws);
    where.dataset.noI18n = "";
    this.top.replaceChildren(el("b", "", "Sesi QA"), where, el("span", "fill"), plus);
  }

  private drawList(s: QaState, rows: QaSessionRow[]): void {
    if (!rows.length) {
      this.list.replaceChildren(el("p", "qc-none", "Belum ada sesi QA. Suruh agen coba satu hal, atau jelajah dari contohmu."));
      return;
    }
    this.list.replaceChildren(...rows.map((r) => {
      const sess = this.store.session(r.id);
      const row = el("button", `qs${r.id === s.session ? " on" : ""}`);
      row.type = "button";
      const [text, tone] = state(sess);
      const mid = el("span", "qs-mid");
      const mode = el("small", "", r.mode);
      mid.append(sessionLabel(this.store, sess, "Sesi ditutup"), mode);
      row.append(mid, el("span", `qs-st ${tone}`, text));
      row.title = r.mode;
      row.addEventListener("click", () => this.hook.selectSession(r.id));
      return row;
    }));
  }

  private drawHead(s: QaState, id: string, row: QaSessionRow | undefined): void {
    if (!id) {
      const text = el("div", "qc-h-text");
      text.append(el("b", "", "Coba baru"), el("small", "", s.status?.playground.running ? "Agen memakai VM playground yang jalan" : "Nyalakan VM playground dulu"));
      this.head.replaceChildren(text);
      return;
    }
    const sess = this.store.session(id);
    const text = el("div", "qc-h-text");
    const mode = el("small", "", row?.mode ?? "");
    text.append(sessionLabel(this.store, sess, "Sesi ditutup"), mode);
    const stop = button("Interupsi", () => void this.hook.interrupt(id));
    stop.classList.add("qc-int");
    stop.prepend(icon(STOP));
    stop.title = "Hentikan langkah agen sekarang (Esc), lalu tulis tes yang kamu mau di bawah";
    stop.disabled = !sess?.alive || (sess.state !== "busy" && sess.state !== "ask");
    this.head.replaceChildren(text, stop);
  }

  private drawBody(id: string): void {
    if (!id) {
      this.chat?.destroy();
      this.chat = null;
      if (this.body.firstElementChild !== this.newTry) this.body.replaceChildren(this.newTry);
      this.syncTry();
      return;
    }
    if (!this.store.session(id)) {
      this.chat?.destroy();
      this.chat = null;
      this.body.replaceChildren(el("p", "qc-none", "Sesi ini sudah ditutup. Laporannya tetap ada di kartu Temuan."));
      return;
    }
    if (!this.chat || this.chat.host.dataset.id !== id) {
      this.chat?.destroy();
      this.chat = new ChatView(id, this.store, this.requests, () => undefined);
      this.chat.host.dataset.id = id;
    }
    if (this.body.firstElementChild !== this.chat.host) this.body.replaceChildren(this.chat.host);
    this.chat.start();
  }

  private tryBox(): HTMLElement {
    const box = el("form", "qc-try");
    const empty = el("div", "qc-empty");
    empty.append(el("b", "", "Suruh agen coba satu hal"), el("span", "", "Agen melihat layar VM dan mengendalikannya sendiri; kamu menontonnya di sini dan bisa menyela kapan saja."));
    this.draft.rows = 3;
    this.draft.placeholder = "mis. \"ajukan cuti sakit tanpa lampiran\"";
    this.draft.setAttribute("aria-label", "Yang dicoba agen");
    const send = button("Coba", () => undefined, { primary: true });
    send.type = "submit";
    send.classList.add("qc-send");
    const bar = el("div", "qc-in");
    bar.append(this.draft, send);
    box.append(empty, bar);
    const submit = () => {
      const text = this.draft.value.trim();
      if (text) void this.hook.ask(text).then((ok) => { if (ok) this.draft.value = ""; });
    };
    box.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });
    this.draft.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        submit();
      }
    });
    return box;
  }

  private syncTry(): void {
    const s = this.hook.state.value;
    const off = !s.status?.playground.running || s.busy === "ask";
    this.draft.disabled = off;
    const send = this.newTry.querySelector<HTMLButtonElement>(".qc-send");
    if (send) {
      send.disabled = off;
      send.textContent = s.busy === "ask" ? "Mengirim…" : "Coba";
    }
  }
}
