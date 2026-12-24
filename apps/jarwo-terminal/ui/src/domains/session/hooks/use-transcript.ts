// A session's conversation, kept current while its Chat view is on screen:
// polled faster while the agent works, slower when it waits. No DOM.
import type { Store } from "@app/state/store";
import type { ChatItem } from "@shared/api/types";

const POLL_BUSY = 1500;
const POLL_IDLE = 5000;
/** A sent message the CLI never writes down (a "/" command) goes this long after the agent rests. */
const UNSEEN_MS = 10_000;

/** `queued`: sent while the agent worked; its CLI has not taken it yet. */
interface Sent { item: ChatItem & { k: "user" }; at: number; queued?: boolean }

const flat = (text: string) => text.replace(/\s+/g, "");

/** The sent messages the conversation does not hold yet. One line in it accounts for one message. */
export function unseen(sent: Sent[], items: ChatItem[]): Sent[] {
  const taken = new Set<ChatItem>();
  return sent.filter((own) => {
    const text = flat(own.item.text);
    const seen = items.find((item) => item.k === "user" && !taken.has(item) && (!item.at || item.at >= own.at - 5000) && (text ? flat(item.text).includes(text) : !!item.pics?.length));
    if (seen) taken.add(seen);
    return !seen;
  });
}

export interface TranscriptEvents {
  /** Whether the view is still in the document (else polling stops). */
  isConnected(): boolean;
  /** New items arrived. */
  changed(): void;
  /** The view left the document or the session is gone. */
  gone(): void;
}

export function useTranscript(store: Store, id: string, events: TranscriptEvents) {
  /** What the CLI has written down, and after it what the owner sent since. */
  let read: ChatItem[] = [];
  let sent: Sent[] = [];
  let items: ChatItem[] = [];
  /** The conversation says a turn is open: steadier than the terminal's output, which pauses. */
  let open = false;
  let stalled = false;
  const working = () => !!session()?.alive && (session()?.state === "busy" || (session()?.state !== "ask" && open && !stalled));
  const compose = () => { items = [...read, ...sent.filter((own) => !own.queued).map((own) => own.item)]; };
  let version = "";
  /** Where the conversation is read from ("screen": nothing readable). */
  let source = "";
  let running = false;
  /** Bumped on every stop: replies to an older run are dropped. */
  let generation = 0;
  let timer = 0;
  const session = () => store.session?.(id);

  function poll(run: number): void {
    if (!running || run !== generation) return;
    timer = 0;
    if (!events.isConnected() || !session()) return events.gone();
    void store.backend.transcript(id, version).then(
      (t) => {
        if (!running || run !== generation) return;
        source = t.source;
        const was = working();
        stalled = !!t.stalled;
        if (!t.unchanged) {
          version = t.version;
          open = !!t.working;
          // The phone's card of a turn; here the changed files are listed under the answer.
          read = (t.items ?? []).filter((item) => item.k !== "tool" || item.name !== "jarwo_turn_review");
        }
        const resting = !working();
        const waiting = unseen(sent, read).filter((own) => !resting || Date.now() - own.at < UNSEEN_MS);
        const settled = waiting.length !== sent.length;
        sent = waiting;
        if (!t.unchanged || settled || was !== working()) {
          compose();
          events.changed();
        }
      },
      () => undefined,
    ).finally(() => {
      if (!running || run !== generation) return;
      if (!events.isConnected()) return events.gone();
      const s = session();
      timer = window.setTimeout(() => poll(run), s?.alive && (s.state !== "idle" || working()) ? POLL_BUSY : POLL_IDLE);
    });
  }

  return {
    get items() { return items; },
    /** Messages waiting for the agent, shown over the box and not in the conversation. */
    get queued() { return sent.filter((own) => own.queued).map((own) => own.item); },
    get version() { return version; },
    get source() { return source; },
    /** The agent is on a turn. */
    get working() { return working(); },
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
    /** The owner's message shows at once, before the CLI has written it down. A CLI's own command never waits. */
    addOwn(text: string, pics: string[] = [], command = false) {
      const entry: Sent["item"] = { k: "user", text, ...(pics.length ? { pics } : {}) };
      sent = [...sent, { item: entry, at: Date.now(), queued: !command && working() }];
      compose();
      return () => {
        sent = sent.filter((own) => own.item !== entry);
        compose();
      };
    },
    forget() {
      read = [];
      sent = [];
      items = [];
      version = "";
      source = "";
      open = false;
    },
  };
}

export type Transcript = ReturnType<typeof useTranscript>;
