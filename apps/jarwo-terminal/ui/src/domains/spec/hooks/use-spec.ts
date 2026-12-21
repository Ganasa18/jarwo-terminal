// The Spec page's state and what can be done to it: the workspace's
// blueprints, the open one, the writer agent's pending question, and every
// call to the backend. No DOM: components/spec-page draws what this holds.
import type { Store } from "@app/state/store";
import { sendToSession } from "@domains/session/components/session-picker";
import { samePath } from "@domains/workspace";
import type { SpecOpened, SpecQuestion } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState } from "@shared/state";
import { prepareFlowDiagrams } from "../model/flow";
import { blueprintKey, blueprintProblem, isUserFlow, nameProblem } from "../model/steps";

export type SpecMode = "new" | "progress" | "docs";

export interface SpecState {
  workspace: string;
  list: { name: string; stage: string; docs: number }[];
  /** The open blueprint. */
  name: string;
  spec: SpecOpened | null;
  mode: SpecMode;
  /** The document being read, its text, and whether it shows as Markdown source. */
  doc: string;
  docText: string;
  raw: boolean;
  active: boolean;
  starting: boolean;
  removing: boolean;
  /** The option picked for the pending question (-1: the suggested one). */
  choice: number;
  /** The owner's own answer ("Lainnya…"). */
  other: string;
  /** The new blueprint form, kept across redraws. */
  /** existing: a project that already exists; flows, design: its stages before the issues. */
  draft: { title: string; description: string; platform: string; existing: boolean; flows: boolean; design: boolean };
}

/** Asked for by another view (a Chat card): the blueprint, and a document to read, opened the next time Spec is shown. */
let wanted: { name: string; doc: string } | null = null;
export function openSpecNext(name: string, doc = ""): void {
  wanted = { name, doc };
}

export function useSpec(store: Store, options: { notify(text: string): void; workspace(): string }) {
  const backend = store.backend;
  const state = createState<SpecState>({
    workspace: options.workspace(), list: [], name: "", spec: null, mode: "progress", doc: "", docText: "", raw: false,
    active: false, starting: false, removing: false, choice: -1, other: "", draft: { title: "", description: "", platform: "", existing: false, flows: false, design: false },
  });
  /** Only the side column changed (a blueprint is being removed). */
  const side = createState({});
  const s = state.value;
  /** Questions that came while their blueprint was not open, by blueprint. */
  const waiting = new Map<string, SpecQuestion>();

  async function load(): Promise<void> {
    const path = s.workspace;
    const entries = path ? await backend.specList(path).catch(() => []) : [];
    if (path !== s.workspace) return;
    s.list = entries;
    const want = wanted;
    wanted = null;
    if (want && s.list.some((entry) => entry.name === want.name)) Object.assign(s, { name: want.name, mode: "progress" });
    if (!s.list.some((entry) => entry.name === s.name)) s.name = s.list[0]?.name ?? "";
    if (!s.list.length) s.mode = "new";
    await open();
    if (want?.doc && s.name === want.name) await showDoc(want.doc);
  }

  async function open(): Promise<void> {
    const [selected, path] = [s.name, s.workspace];
    const opened = selected ? await backend.specOpen(path, selected).catch(() => null) : null;
    if (selected !== s.name || path !== s.workspace) return;
    s.spec = opened;
    if (opened?.question) waiting.set(opened.question.blueprint, opened.question);
    if (opened && s.mode !== "new" && s.mode !== "docs") s.mode = "progress";
    state.notify();
  }

  /** The open blueprint's pending question, if any. */
  const question = () => (s.spec ? waiting.get(s.spec.dir.split("/").pop() ?? "") ?? null : null);

  /** Starts a blueprint: the backend makes it, the chosen agent gets its task. */
  async function begin(title: string, description: string, session: string, platform: string): Promise<void> {
    if (s.starting) return;
    const problem = blueprintProblem(title, description, platform);
    if (problem) return options.notify(problem);
    const name = title.trim();
    s.starting = true;
    try {
      const opened = await backend.specCreate(s.workspace, name, description, session, platform);
      s.name = name;
      s.mode = "progress";
      await load();
      if (!opened.kickoff) throw new Error("Jarwo Terminal tidak memberi tugas untuk agen.");
      await sendToSession(store, session, opened.kickoff);
      s.draft = { title: "", description: "", platform: "", existing: false, flows: false, design: false };
      options.notify("Dikirim ke agen. Pertanyaannya muncul di sini.");
    } catch (e) {
      options.notify(errorMessage(e));
    } finally {
      state.set({ starting: false });
    }
  }

  /** A project that already exists: its agent reads the repo and writes PROJECT.md. */
  async function beginExisting(title: string, session: string, flows: boolean, design: boolean): Promise<void> {
    if (s.starting) return;
    const problem = nameProblem(title);
    if (problem) return options.notify(problem);
    const name = title.trim();
    s.starting = true;
    try {
      const opened = await backend.specCreateExisting(s.workspace, name, session, flows, design);
      s.name = name;
      s.mode = "progress";
      await load();
      if (!opened.kickoff) throw new Error("Jarwo Terminal tidak memberi tugas untuk agen.");
      await sendToSession(store, session, opened.kickoff);
      s.draft = { title: "", description: "", platform: "", existing: false, flows: false, design: false };
      options.notify("Dikirim ke agen. Ia membaca repo dan menulis PROJECT.md.");
    } catch (e) {
      options.notify(errorMessage(e));
    } finally {
      state.set({ starting: false });
    }
  }

  async function remove(target: string): Promise<void> {
    const path = s.workspace;
    s.removing = true;
    side.notify();
    try {
      const result = await backend.specDelete(path, target);
      if (path !== s.workspace) return;
      waiting.delete(blueprintKey(target));
      if (s.name === target) Object.assign(s, { name: "", doc: "", mode: "progress" });
      await load();
      options.notify(`Blueprint dihapus dari daftar. Arsip: ${result.archive}`);
    } catch (error) {
      options.notify(errorMessage(error));
    } finally {
      s.removing = false;
      side.notify();
    }
  }

  async function reply(q: SpecQuestion, text: string): Promise<void> {
    try {
      await backend.specAnswer(q.id, text);
      waiting.delete(q.blueprint);
      s.choice = -1;
      s.other = "";
      await open();
    } catch (e) {
      options.notify(errorMessage(e));
    }
  }

  async function showDoc(file: string): Promise<void> {
    try {
      s.docText = await backend.specDoc(s.workspace, s.name, file);
      state.set({ doc: file, mode: "docs" });
    } catch (e) {
      options.notify(errorMessage(e));
    }
  }

  /** USER_FLOW.md's flowcharts → diagrams in .jarwo/diagrams; the first one opens. */
  async function toDiagram(openDiagram: (name: string) => void): Promise<void> {
    try {
      const file = s.spec!.files.find((f) => isUserFlow(f.file))!.file;
      const names = await prepareFlowDiagrams(backend, s.workspace, s.name, await backend.specDoc(s.workspace, s.name, file));
      if (!names.length) return options.notify("USER_FLOW.md belum berisi blok mermaid flowchart.");
      openDiagram(names[0]);
    } catch (e) {
      options.notify(errorMessage(e));
    }
  }

  backend.onSpec(
    (e) => {
      // The backend names the folder as Windows resolves it (\\?\D:\…): compare as paths, not as text.
      if (!s.active || !samePath(e.root, s.workspace)) return;
      // The list too: a blueprint's stage shows there.
      void load().then(() => e.name === s.name && s.mode === "docs" && s.doc && void showDoc(s.doc));
    },
    (q) => {
      // Another workspace's blueprint may have the same name.
      if (!samePath(q.root, s.workspace)) return options.notify(`${q.name}: agen bertanya — buka Spec untuk menjawab.`);
      waiting.set(q.blueprint, q);
      if (s.active && q.name === s.name) state.set({ choice: -1, other: "" });
      else options.notify(`${q.name}: agen bertanya — buka Spec untuk menjawab.`);
    },
    (id) => {
      for (const [k, q] of waiting) if (q.id === id) waiting.delete(k);
      if (s.active) state.notify();
    },
  );

  return {
    state,
    side,
    question,
    load,
    begin,
    beginExisting,
    remove,
    reply,
    /** Asks a stalled writer to go on, in its own session. */
    async nudge(session: string, text: string): Promise<void> {
      try {
        await sendToSession(store, session, text);
        options.notify("Dikirim ke agen.");
      } catch (e) {
        options.notify(errorMessage(e));
      }
    },
    showDoc,
    toDiagram,
    select(name: string) {
      Object.assign(s, { name, mode: "progress" });
      void open();
    },
    workspaceChanged(path: string) {
      Object.assign(s, { workspace: path, name: "" });
      void load();
    },
    setMode: (mode: SpecMode) => state.set({ mode }),
    setRaw: (raw: boolean) => state.set({ raw }),
    choose: (choice: number) => state.set({ choice }),
    enter() {
      Object.assign(s, { active: true, workspace: options.workspace() });
      void load();
    },
    leave() {
      s.active = false;
    },
  };
}

export type SpecHook = ReturnType<typeof useSpec>;
