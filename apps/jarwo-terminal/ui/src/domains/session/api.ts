// The sessions' calls (backend: routes/ipc/domains/session/sessions.rs, domains/session/handoff.rs, agent_hooks.rs)
// and the events the backend sends about them.
import { on, type ApiClient } from "@shared/api";
import type { ChatCard, HandoffChoice, HandoffPreview, HookRequest, OutputHandle, OutputPage, OutputSelection, Session, Transcript, Workspace } from "@shared/api/types";
import type { EditAct, EditDiff, EditList } from "./model/edits";
import { InputQueue } from "./model/input-queue";

export interface Output { id: string; seq: number; data: string }
/** `cols` and `rows`: the terminal's size (absent when it is not running). */
export interface Snapshot { seq: number; data: string; cols?: number; rows?: number }

export interface HandoffStart {
  id: string;
  target: string;
  markdown: string;
  choice: HandoffChoice;
  base: string;
  source_action: "keep" | "pause" | "close";
  cols: number;
  rows: number;
}

/** Files handed to an agent: the paths it may read, and names left out as secrets. */
export interface Picked {
  paths: string[];
  refused: string[];
}

export interface SessionApi {
  state(): Promise<{ sessions: Session[]; workspaces: Workspace[]; conpty?: boolean }>;
  spawn(agent: string, cwd: string, cols: number, rows: number): Promise<Session>;
  resume(id: string, cols: number, rows: number): Promise<Session>;
  write(id: string, data: string): Promise<void>;
  submit(id: string, text: string): Promise<void>;
  resize(id: string, cols: number, rows: number): Promise<void>;
  snapshot(id: string): Promise<Snapshot>;
  stop(id: string): Promise<void>;
  forget(id: string): Promise<boolean>;
  rename(id: string, title: string): Promise<void>;
  handoffPreview(id: string, choice: HandoffChoice): Promise<HandoffPreview>;
  handoffStart(h: HandoffStart): Promise<Session>;
  /** The conversation for the Chat view; `after` = the version already shown. */
  transcript(id: string, after: string): Promise<Transcript>;
  toolOutput(id: string, artifact: OutputHandle, selection: OutputSelection): Promise<OutputPage>;
  /** What the agent changed and the owner has not decided on (backend: routes/ws/review/edits.rs). `others`: also count what Git sees besides. */
  agentEdits(id: string, others?: boolean): Promise<EditList>;
  agentEditDiff(id: string, path: string, running: boolean): Promise<EditDiff>;
  /** Accept, put back or undo; without a path: everything still open. The reply is the new list. */
  agentEditDecide(id: string, action: EditAct, on?: { path?: string; part?: number; stamp?: string; force?: boolean }): Promise<EditList>;
  chatImage(id: string, path: string): Promise<string>;
  /** A file outside the workspace that this session's agent wrote. */
  sessionFile(id: string, path: string): Promise<{ text: string }>;
  /** A Chat card's PNG copied to Downloads as `<name>.png` (shown in Explorer): where it went. */
  chatImageSave(id: string, path: string, name: string): Promise<string>;
  /** A phone's "Buka di PC" on a picture card (routes/ws/cards.rs open_card). */
  onOpenCard(f: (card: Pick<ChatCard, "kind" | "name" | "root" | "docs">) => void): void;
  /** Local files for an agent, from the file dialog (starting in `dir`): their paths; secrets left out. */
  pickFiles(dir: string): Promise<Picked>;
  /** A file dropped from Explorer (no path in the window): kept in the temp folder, its path back. */
  attachKeep(name: string, data: string): Promise<Picked>;
  /** Izinkan / Tolak on a request a CLI in one of our sessions is waiting on. */
  hookAnswer(requestId: string, decision: "allow" | "deny"): Promise<boolean>;
  onHook(f: (r: HookRequest) => void, settled: (requestId: string) => void): void;
  onOutput(f: (o: Output) => void): void;
  onSession(f: (s: Session) => void): void;
  onForgot(f: (id: string) => void): void;
}

export function createSessionApi(client: ApiClient): SessionApi {
  const call = client.call;
  // Typing and pasting go through one ordered queue per session (model/domains/session/model/input-queue.ts).
  const input = new InputQueue((id, data) => call<void>("write", { id, data }), (id, text) => call<void>("submit", { id, text }));
  return {
    state: () => call("state"),
    spawn: (agent, cwd, cols, rows) => call("spawn", { agent, cwd, cols, rows }),
    resume: (id, cols, rows) => call("resume", { id, cols, rows }),
    write: (id, data) => input.write(id, data),
    submit: (id, text) => input.submit(id, text),
    resize: (id, cols, rows) => call("resize", { id, cols, rows }),
    snapshot: (id) => call("snapshot", { id }),
    stop: (id) => {
      input.cancel(id);
      return call("stop", { id });
    },
    forget: (id) => call("forget", { id }),
    rename: (id, title) => call("rename", { id, title }),
    handoffPreview: (id, choice) => call("handoff_preview", { id, choice }),
    handoffStart: (h) => call("handoff_start", { ...h }),
    // Polled while the Chat view is open: identical polls share one reply.
    transcript: (id, after) => call("transcript", { id, after }, { dedupe: true }),
    toolOutput: (id, artifact, selection) => call("tool_output", { id, artifact, ...selection }),
    agentEdits: (id, others = false) => call("edits", { id, others }),
    agentEditDiff: (id, path, running) => call("edit_diff", { id, path, running }),
    agentEditDecide: (id, action, on = {}) => call("edit_decide", { id, action, ...on }),
    pickFiles: (dir) => call("pick_files", { dir }),
    attachKeep: (name, data) => call("attach_keep", { name, data }),
    chatImage: (id, path) => call<{ mime: string; data: string }>("chat_image", { id, path }).then((r) => `data:${r.mime};base64,${r.data}`),
    sessionFile: (id, path) => call("session_file", { id, path }),
    chatImageSave: (id, path, name) => call("chat_image_save", { id, path, name }),
    onOpenCard: (f) => on<Pick<ChatCard, "kind" | "name" | "root" | "docs">>("open-card", f),
    hookAnswer: (requestId, decision) => client.command("agent_hook_answer", { requestId, decision }),
    onHook(f, settled) {
      // The window holding the request is what starts the long wait (backend: routes/hook/permissions.rs).
      on<HookRequest>("agent-hook", (request) => {
        if (!request.request_id) return;
        void client.command<boolean>("agent_hook_ack", { requestId: request.request_id });
        f(request);
      });
      on<{ request_id: string }>("agent-hook-settled", (e) => settled(e.request_id));
    },
    onOutput: (f) => on<Output>("terminal-output", f),
    onSession(f) {
      on<Session>("terminal-session", (session) => {
        if (!session.alive) input.cancel(session.id);
        f(session);
      });
    },
    onForgot: (f) => on<{ id: string }>("terminal-forgot", (e) => f(e.id)),
  };
}
