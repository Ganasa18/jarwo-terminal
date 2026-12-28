// The list of an agent's edits the owner has not decided on, kept current
// while a session's Chat is on screen, and the decisions on them. No DOM.
import type { Store } from "@app/state/store";
import { errorMessage } from "@shared/helpers/error";
import { editKey, waiting, type AgentEdit, type EditAct, type EditDiff, type EditList } from "../model/edits";

const POLL = 5000;

const PROBLEMS: Record<string, string> = {
  busy: "Agen masih bekerja. Kembalikan setelah selesai.",
  changed: "File ini berubah lagi. Periksa dulu editannya.",
  expired: "Perubahan ini sudah diperbarui. Periksa lagi.",
  locked: "Perubahan ini diputuskan di papan Kanban.",
  write: "File tidak bisa ditulis. Mungkin sedang dibuka program lain.",
};
const problem = (e: unknown): string => PROBLEMS[errorMessage(e)] ?? errorMessage(e);

export interface AgentEditsEvents {
  isConnected(): boolean;
  /** The review is open: keep reading also when nothing waits. */
  reading(): boolean;
  changed(): void;
  say(text: string): void;
}

export function useAgentEdits(store: Store, id: string, events: AgentEditsEvents) {
  let list: EditList = { files: [], locked: false };
  let raw = "";
  let others = 0;
  let timer = 0;
  let running = false;
  /** Bumped by every newer question or decision: an older reply is dropped. */
  let run = 0;
  let deciding = false;
  const diffs = new Map<string, { mark: string; diff: EditDiff | null; error: string }>();
  const mark = (e: AgentEdit) => [e.stamp, e.add, e.del, e.changed, e.did].join(":");

  function take(next: EditList): void {
    others = next.others ?? others;
    const text = JSON.stringify([next.files, next.locked, others]);
    if (text === raw) return;
    raw = text;
    list = next;
    const keys = new Set(next.files.map(editKey));
    for (const key of diffs.keys()) if (!keys.has(key)) diffs.delete(key);
    events.changed();
  }

  async function read(withOthers: boolean): Promise<void> {
    window.clearTimeout(timer);
    const own = ++run;
    const next = await store.backend.agentEdits(id, withOthers).catch(() => null);
    if (!running || own !== run) return;
    if (next) take(next);
    if (!events.isConnected()) return;
    if (events.reading() || waiting(list).length || list.files.some((f) => f.running)) timer = window.setTimeout(() => void read(false), POLL);
  }
  const refresh = () => { if (running && !deciding) void read(events.reading()); };

  return {
    get list() { return list; },
    get others() { return others; },
    get deciding() { return deciding; },
    refresh,
    start() {
      if (running) return refresh();
      running = true;
      window.addEventListener("focus", refresh);
      refresh();
    },
    stop() {
      running = false;
      run++;
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    },
    /** The file's patch when it is here already; else it is fetched and `changed` says when. */
    diff(edit: AgentEdit): { diff: EditDiff | null; error: string } {
      const key = editKey(edit), wanted = mark(edit);
      const old = diffs.get(key);
      if (old?.mark === wanted) return old;
      const entry = { mark: wanted, diff: old?.diff ?? null, error: "" };
      diffs.set(key, entry);
      store.backend.agentEditDiff(id, edit.path, !!edit.running)
        .then((diff) => { entry.diff = diff; }, (e) => { entry.diff = null; entry.error = problem(e); })
        .then(() => { if (diffs.get(key) === entry) events.changed(); });
      return entry;
    },
    async decide(action: EditAct, on: { path?: string; part?: number; stamp?: string; force?: boolean } = {}): Promise<void> {
      if (deciding) return;
      deciding = true;
      run++;
      events.changed();
      let next: EditList | null = null;
      try {
        next = await store.backend.agentEditDecide(id, action, on);
      } catch (e) {
        events.say(problem(e));
      }
      deciding = false;
      raw = "";
      if (next) take(next);
      else events.changed();
      if (next?.left) events.say(next.left === 1 ? "1 file tidak dikembalikan karena berubah lagi. Periksa satu per satu." : `${next.left} file tidak dikembalikan karena berubah lagi. Periksa satu per satu.`);
      refresh();
    },
  };
}

export type AgentEdits = ReturnType<typeof useAgentEdits>;
