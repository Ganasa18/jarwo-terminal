// A session's conversation, kept current while its Chat view is on screen:
// polled faster while the agent works, slower when it waits. No DOM.
import type { Store } from "@app/state/store";
import type { ChatItem } from "@shared/api/types";

const POLL_BUSY = 1500;
const POLL_IDLE = 5000;

export interface TranscriptEvents {
  /** Whether the view is still in the document (else polling stops). */
  isConnected(): boolean;
  /** New items arrived. */
  changed(): void;
  /** The view left the document or the session is gone. */
  gone(): void;
}

export function useTranscript(store: Store, id: string, events: TranscriptEvents) {
  let items: ChatItem[] = [];
  let version = "";
  /** Where the conversation is read from ("screen": nothing readable). */
  let source = "";
  let running = false;
  /** Bumped on every stop: replies to an older run are dropped. */
  let generation = 0;
  let timer = 0;
  const session = () => store.session(id);

  function poll(run: number): void {
    if (!running || run !== generation) return;
    timer = 0;
    if (!events.isConnected() || !session()) return events.gone();
    void store.backend.transcript(id, version).then(
      (t) => {
        if (!running || run !== generation) return;
        source = t.source;
        if (!t.unchanged) {
          version = t.version;
          items = t.items ?? [];
          events.changed();
        }
      },
      () => undefined,
    ).finally(() => {
      if (!running || run !== generation) return;
      if (!events.isConnected()) return events.gone();
      const s = session();
      timer = window.setTimeout(() => poll(run), s?.alive && s.state !== "idle" ? POLL_BUSY : POLL_IDLE);
    });
  }

  return {
    get items() { return items; },
    get version() { return version; },
    get source() { return source; },
    get running() { return running; },
    get generation() { return generation; },
    /** Whether a poll is still scheduled. */
    get scheduled() { return timer !== 0; },
    start() {
      running = true;
      poll(++generation);
    },
    stop() {
      running = false;
      generation++;
      window.clearTimeout(timer);
      timer = 0;
    },
    refresh() {
      if (!timer) return;
      window.clearTimeout(timer);
      poll(generation);
    },
    /** The owner's message shows at once, before the CLI has written it down. */
    addOwn(text: string, pics: string[] = []) {
      const entry: ChatItem = { k: "user", text, ...(pics.length ? { pics } : {}) };
      items = [...items, entry];
      return () => { items = items.filter((item) => item !== entry); };
    },
    forget() {
      items = [];
      version = "";
      source = "";
    },
  };
}

export type Transcript = ReturnType<typeof useTranscript>;
