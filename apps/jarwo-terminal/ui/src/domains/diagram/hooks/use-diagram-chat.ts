// The Diagram page's talk with an agent: what the owner asked, what the
// agent wrote (its AgentChange, which can be taken back), and whether it is
// at work. In memory for this window; no DOM.
import { createState } from "@shared/state";
import type { DiagramRequest } from "../api";
import type { AgentChange } from "../model/agent-change";
import { sameRoot } from "./use-diagram-files";

/** Gone quiet this long after a request or a tool call: no longer "at work". */
const QUIET_MS = 120_000;

export type ChatEntry =
  | { kind: "ask"; id: string; root: string; name: string; text: string; at: number; toSequence?: boolean }
  | { kind: "change"; id: string; change: AgentChange };

export interface DiagramChatState {
  entries: ChatEntry[];
  /** The agent was asked or is calling a tool: on which diagram, doing what. */
  working: { root: string; name: string; doing: string; since: number } | null;
  /** Changed strips the owner closed. */
  dismissed: string[];
}

export function useDiagramChat() {
  const state = createState<DiagramChatState>({ entries: [], working: null, dismissed: [] });
  const s = state.value;
  let quiet = 0;

  function busy(root: string, name: string, doing: string): void {
    s.working = { root, name, doing, since: Date.now() };
    window.clearTimeout(quiet);
    quiet = window.setTimeout(() => state.set({ working: null }), QUIET_MS);
  }

  /** The entries about `name`: its own, the sequences made from it, and the flow it came from. */
  function about(root: string, name: string, origin?: string): ChatEntry[] {
    return s.entries.filter((e) => {
      // From the flow a sequence came from: only the asks that made it.
      if (e.kind === "ask") return sameRoot(e.root, root) && (e.name === name || (e.name === origin && !!e.toSequence));
      const c = e.change;
      return sameRoot(c.root, root) && (c.name === name || c.from === name);
    });
  }

  return {
    state,
    about,
    /** The last change on `name` the owner has not closed or undone. */
    latest(root: string, name: string): AgentChange | null {
      for (let i = s.entries.length - 1; i >= 0; i--) {
        const e = s.entries[i];
        if (e.kind !== "change" || !sameRoot(e.change.root, root) || e.change.name !== name) continue;
        return e.change.undone || s.dismissed.includes(e.change.id) ? null : e.change;
      }
      return null;
    },
    asked(root: string, name: string, text: string, toSequence = false) {
      s.entries.push({ kind: "ask", id: `a${Date.now().toString(36)}`, root, name, text, at: Date.now(), ...(toSequence ? { toSequence } : {}) });
      busy(root, name, "membaca permintaan…");
      state.notify();
    },
    activity(r: DiagramRequest) {
      const name = String(r.args.nama ?? "").trim();
      const doing = r.tool === "diagram_tulis" ? `menulis ${name}…` : name ? `membaca ${name}…` : "melihat daftar diagram…";
      const at = s.working ?? { root: r.root, name };
      busy(at.root, at.name, doing);
      state.notify();
    },
    written(change: AgentChange) {
      s.entries.push({ kind: "change", id: change.id, change });
      window.clearTimeout(quiet);
      s.working = null;
      state.notify();
    },
    undone(id: string) {
      for (const e of s.entries) if (e.kind === "change" && e.change.id === id) e.change.undone = true;
      state.notify();
    },
    dismiss(id: string) {
      s.dismissed.push(id);
      state.notify();
    },
    /** The send failed: not at work after all. */
    idle() {
      window.clearTimeout(quiet);
      state.set({ working: null });
    },
  };
}

export type DiagramChat = ReturnType<typeof useDiagramChat>;
