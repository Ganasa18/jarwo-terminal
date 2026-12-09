// The Diagram page's files: the workspace's diagrams, the open one (shapes
// on a canvas or an Urutan written as text), naming a new one, saving as it
// changes, removing. No DOM: the container reads and fills the canvas or the
// text through `editor`.
import type { Store } from "@app/state/store";
import type { Diagram } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState } from "@shared/state";
import { empty, normalize } from "../model/diagram";
import { STARTER } from "../model/sequence";

const SAVE_AFTER = 700;

/** Asked for by another view (Spec): opened the next time Diagram is shown. */
let wanted = "";
export function openDiagramNext(name: string): void {
  wanted = name;
}

/** What the hook needs from the page's editors. */
export interface DiagramEditor {
  /** The open diagram as it is now (canvas or text). */
  current(sequence: boolean): Diagram;
  /** Shows a diagram: a canvas document, or Urutan text; `fit` zooms to it (an opened one, not a new one). */
  show(sequence: boolean, doc: Diagram, fit: boolean): void;
}

export interface DiagramFilesState {
  workspace: string;
  names: string[];
  /** The open diagram ("" for none). */
  name: string;
  /** The name box for a new diagram is open. */
  naming: boolean;
  /** The open diagram is an Urutan (text), not shapes. */
  sequence: boolean;
  /** What + makes: an Urutan or shapes. */
  makeSequence: boolean;
  /** "menyimpan…", "tersimpan", "gagal: …". */
  status: string;
  /** The flow the open diagram was made from by an agent ("" for none). */
  from: string;
}

/** The same folder, however the backend and the picker spell it. */
export function sameRoot(a: string, b: string): boolean {
  const n = (p: string) => p.replace(/^\\\\\?\\/, "").replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
  return n(a) === n(b);
}

export function useDiagramFiles(store: Store, editor: DiagramEditor, options: { notify(text: string): void; workspace(): string }) {
  const backend = store.backend;
  const state = createState<DiagramFilesState>({ workspace: options.workspace(), names: [], name: "", naming: false, sequence: false, makeSequence: false, status: "", from: "" });
  /** Only the save status changed (the toolbar shows it). */
  const status = createState({});
  /** Only the side column changed (the name box opened or closed). */
  const side = createState({});
  const s = state.value;
  let saveTimer = 0;

  /** Saved a moment after the last change. */
  function save(): void {
    window.clearTimeout(saveTimer);
    s.status = "menyimpan…";
    saveTimer = window.setTimeout(() => {
      void backend.diagramSave(s.workspace, s.name, editor.current(s.sequence)).then(
        () => (s.status = "tersimpan"),
        (e) => (s.status = `gagal: ${errorMessage(e)}`),
      ).finally(() => status.notify());
    }, SAVE_AFTER);
  }

  async function open(name: string): Promise<void> {
    try {
      const doc = normalize(await backend.diagramLoad(s.workspace, name));
      s.name = name;
      s.status = "";
      s.sequence = typeof doc.sequence === "string";
      s.from = doc.from ?? "";
      editor.show(s.sequence, doc, true);
    } catch (e) {
      options.notify(errorMessage(e));
    }
    state.notify();
  }

  async function loadList(): Promise<void> {
    s.names = s.workspace ? (await backend.diagrams(s.workspace).catch(() => [])).map((d) => d.name) : [];
    const want = wanted;
    wanted = "";
    if (want && s.names.includes(want)) await open(want);
    else if (!s.name && s.names.length) await open(s.names[0]);
    else state.notify();
  }

  return {
    state,
    status,
    side,
    save,
    open,
    loadList,
    create(value: string) {
      const typed = value.trim();
      if (!typed) return;
      if (!/^[\p{L}\p{N} _-]{1,80}$/u.test(typed)) return options.notify("Nama hanya huruf, angka, spasi, - dan _.");
      s.naming = false;
      if (s.names.includes(typed)) return void open(typed);
      s.name = typed;
      s.names = [typed, ...s.names];
      s.sequence = s.makeSequence;
      s.from = "";
      editor.show(s.sequence, s.sequence ? { nodes: [], edges: [], sequence: STARTER } : empty(), false);
      save();
      state.notify();
    },
    async remove() {
      try {
        await backend.diagramRemove(s.workspace, s.name);
        s.name = "";
        await loadList();
      } catch (e) {
        options.notify(errorMessage(e));
      }
    },
    /** Written by an agent: the list again, and the diagram shown when it is open or `show`. */
    async written(name: string, show: boolean) {
      // The agent read the canvas as it was, edits not yet saved included.
      if (s.name === name) window.clearTimeout(saveTimer);
      s.names = (await backend.diagrams(s.workspace).catch(() => [])).map((d) => d.name);
      if (show || s.name === name) await open(name);
      else state.notify();
    },
    /** An agent's change taken back: the diagram as it was, or gone when the agent made it. */
    async restore(name: string, before: Diagram | null, origin?: string) {
      try {
        if (s.name === name) window.clearTimeout(saveTimer);
        if (before) await backend.diagramSave(s.workspace, name, before);
        else await backend.diagramRemove(s.workspace, name);
        s.names = (await backend.diagrams(s.workspace).catch(() => [])).map((d) => d.name);
        if (before && s.name === name) await open(name);
        else if (!before && s.name === name) {
          s.name = "";
          if (origin && s.names.includes(origin)) await open(origin);
          else await loadList();
        } else state.notify();
      } catch (e) {
        options.notify(errorMessage(e));
      }
    },
    workspaceChanged(path: string) {
      Object.assign(s, { workspace: path, name: "" });
      void loadList();
    },
    setNaming(naming: boolean) {
      s.naming = naming;
      side.notify();
    },
    /** Picked in the name box; no redraw (the box keeps its focus). */
    setMakeSequence(on: boolean) {
      s.makeSequence = on;
    },
    enter() {
      s.workspace = options.workspace();
      void loadList();
    },
  };
}

export type DiagramFiles = ReturnType<typeof useDiagramFiles>;
