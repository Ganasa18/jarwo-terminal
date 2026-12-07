// The Design page's files: the workspace's designs, the open one, saving as
// it changes, and the designs an agent starts. No DOM: the container reads
// and fills the canvas through `editor`.
import type { Store } from "@app/state/store";
import { errorMessage } from "@shared/helpers/error";
import { createState } from "@shared/state";
import type { DrawDoc } from "../model/document";

const SAVE_AFTER = 700;

/** Asked for by another view (Pipeline): opened the next time Design is shown. */
let nextDesign = "";
export function openDesignNext(name: string): void {
  nextDesign = name;
}

/** What the hook needs from the canvas. */
export interface DesignEditor {
  doc(): DrawDoc;
  /** A design opened: shown, then fitted. */
  show(doc: DrawDoc): void;
  /** A design an agent saved: shown as it is. */
  load(doc: DrawDoc): void;
  /** A new design: empty, with one screen. */
  fresh(): void;
  /** Nothing open. */
  clear(): void;
}

export interface DesignFilesState {
  workspace: string;
  names: string[];
  /** The open design ("" for none). */
  name: string;
  /** "saving…", "saved", "failed: …". */
  status: string;
}

export function useDesignFiles(store: Store, editor: DesignEditor, options: { notify(text: string): void; workspace(): string }) {
  const backend = store.backend;
  const state = createState<DesignFilesState>({ workspace: options.workspace(), names: [], name: "", status: "" });
  /** Only the save status changed (the top bar shows it). */
  const status = createState({});
  const s = state.value;
  let saveTimer = 0;

  function save(): void {
    window.clearTimeout(saveTimer);
    s.status = "saving…";
    saveTimer = window.setTimeout(() => {
      void backend.designDocSave(s.workspace, s.name, editor.doc()).then(
        () => (s.status = "saved"),
        (e) => (s.status = `failed: ${errorMessage(e)}`),
      ).finally(() => status.notify());
    }, SAVE_AFTER);
  }

  async function open(name: string): Promise<void> {
    try {
      const doc = await backend.designDocLoad(s.workspace, name);
      s.name = name;
      s.status = "";
      editor.show(doc);
    } catch (e) {
      options.notify(String(e));
    }
    state.notify();
  }

  async function loadList(): Promise<void> {
    s.names = s.workspace ? (await backend.designs(s.workspace).catch(() => [])).map((d) => d.name) : [];
    if (!s.name && s.names.length) await open(s.names[0]);
    else state.notify();
  }

  return {
    state,
    status,
    save,
    open,
    loadList,
    create(value: string) {
      const typed = value.trim();
      if (!typed) return;
      if (!/^[\p{L}\p{N} _-]{1,80}$/u.test(typed)) return options.notify("Names may use letters, numbers, spaces, - and _.");
      if (s.names.includes(typed)) return void open(typed);
      s.name = typed;
      s.names = [typed, ...s.names];
      editor.fresh();
      state.notify();
    },
    workspaceChanged(path: string) {
      Object.assign(s, { workspace: path, name: "" });
      void loadList();
    },
    /** The design list changed on disk: forget, rename or add a name. */
    listChanged({ removed, renamed, added }: { removed?: string; renamed?: [string, string]; added?: string }) {
      if (removed) {
        s.names = s.names.filter((x) => x !== removed);
        if (s.name === removed) {
          s.name = "";
          editor.clear();
        }
      }
      if (renamed) {
        s.names = s.names.map((x) => (x === renamed[0] ? renamed[1] : x));
        if (s.name === renamed[0]) s.name = renamed[1];
      }
      if (added && !s.names.includes(added)) s.names = [added, ...s.names];
      state.notify();
    },
    /** An agent saved a design: listed, and (when given) shown here at once. */
    agentSaved(name: string) {
      if (!s.names.includes(name)) s.names = [name, ...s.names];
    },
    followAgent(name: string, doc: DrawDoc | null) {
      if (!doc) return void open(name);
      s.name = name;
      s.status = "";
      editor.load(doc);
      state.notify();
    },
    /** The page came on screen: the design another view asked for, or the list. */
    enter() {
      s.workspace = options.workspace();
      const requested = nextDesign;
      nextDesign = "";
      if (!requested) return void loadList();
      void backend.designs(s.workspace).then((docs) => {
        s.names = docs.map((doc) => doc.name);
        return open(requested);
      }).catch((e) => options.notify(String(e)));
    },
  };
}

export type DesignFiles = ReturnType<typeof useDesignFiles>;
