// The QA page's state and what can be done there: Docker's state, the VMs
// that run (the Pipeline's tests and the playground), the recordings; the
// playground started, stopped, resized, given one thing to try; the owner's
// steps recorded with marks (what should and should not happen) and saved as
// examples an agent explores from. The QA sessions on the left: which one's
// chat is open. Asked again every few seconds while the page is open (the
// steps every 1.5 s while recording). No DOM: components/qa-view draws it.
import type { Store } from "@app/state/store";
import type { QaElement, QaKind, QaMark, QaStatus, QaStep } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState, latest } from "@shared/state";
import type { QaSize } from "../api";

export type QaSection = "uji" | "playground" | "vm" | "rekaman";
/** Who drives the playground: an agent told what to try, or the owner in the live view. */
export type QaDriver = "agen" | "aku";

/** What the owner is recording: the steps the browser reported, the marks put on them. */
export interface QaRecordingNow {
  steps: QaStep[];
  marks: QaMark[];
  name: string;
}

/** An element picked on the live view, and where its popover sits (fractions of the screen). */
export interface QaPicked {
  el: QaElement;
  /** The element's box as fractions of the VM's screen: x, y, w, h. */
  box: [number, number, number, number] | null;
}

export interface QaState {
  workspace: string;
  status: QaStatus | null;
  section: QaSection;
  /** The VM shown in the VM section. */
  vm: string;
  driver: QaDriver;
  /** start · stop · ask · size · save · explore, while it runs. */
  busy: "" | "start" | "stop" | "ask" | "size" | "save" | "explore" | "pick";
  error: string;
  /** The QA session whose chat is open ("" : a new try). */
  session: string;
  /** The VM's size being changed while it runs. */
  sizeOpen: boolean;
  recording: QaRecordingNow | null;
  /** Clicks on the live view pick an element instead of going to the VM. */
  picking: boolean;
  picked: QaPicked | null;
  /** The examples ticked for the next exploration. */
  chosen: string[];
  tries: number;
}

const POLL = 4000;
const STEPS = 1500;

export function useQa(store: Store) {
  const backend = store.backend;
  const state = createState<QaState>({
    workspace: "", status: null, section: "uji", vm: "", driver: "agen", busy: "", error: "",
    session: "", sizeOpen: false, recording: null, picking: false, picked: null, chosen: [], tries: 5,
  });
  const s = state.value;
  const requests = latest();
  let timer = 0;
  let stepTimer = 0;

  async function load(): Promise<void> {
    const path = s.workspace;
    if (!path) return;
    const ticket = requests.next();
    try {
      const status = await backend.qaStatus(path);
      if (!requests.is(ticket) || path !== s.workspace) return;
      // Examples deleted elsewhere leave the choice.
      const ids = new Set(status.examples.map((e) => e.id));
      const chosen = s.chosen.filter((id) => ids.has(id));
      // The VM went away under a recording: what was recorded stays to be saved.
      const picking = s.picking && status.playground.running;
      state.set({ status, chosen, picking, ...(picking ? {} : { picked: null }) });
      if (!status.playground.running) stopSteps();
    } catch (e) {
      if (requests.is(ticket)) state.set({ error: errorMessage(e) });
    }
  }

  async function act(busy: QaState["busy"], run: () => Promise<unknown>): Promise<boolean> {
    state.set({ busy, error: "" });
    try {
      await run();
      return true;
    } catch (e) {
      state.set({ error: errorMessage(e) });
      return false;
    } finally {
      state.set({ busy: "" });
      void load();
    }
  }

  function stopSteps(): void {
    window.clearInterval(stepTimer);
    stepTimer = 0;
  }

  async function readSteps(): Promise<void> {
    if (!s.recording) return stopSteps();
    try {
      const { steps } = await backend.qaRecordSteps(s.workspace);
      if (s.recording) state.set({ recording: { ...s.recording, steps } });
    } catch {
      // The next read tries again; the VM may be restarting.
    }
  }

  function watchSteps(): void {
    stopSteps();
    stepTimer = window.setInterval(() => void readSteps(), STEPS);
  }

  return {
    state,
    enter(path: string) {
      if (path !== s.workspace) state.set({ workspace: path, status: null, error: "", recording: null, picked: null, picking: false, chosen: [] });
      void load();
      window.clearInterval(timer);
      timer = window.setInterval(() => void load(), POLL);
      if (s.recording) watchSteps();
    },
    leave() {
      window.clearInterval(timer);
      stopSteps();
    },
    setSection: (section: QaSection, vm = "") => state.set({ section, vm }),
    setDriver: (driver: QaDriver) => state.set({ driver, ...(driver === "agen" ? { picking: false, picked: null } : {}) }),
    selectSession: (session: string) => state.set({ session, section: "playground" }),
    /** A Pipeline card's test: its VM live and its tester's chat. */
    showRun: (session: string, vm: string) => state.set({ session, section: "vm", vm }),
    start: () => act("start", () => backend.qaPlaygroundStart(s.workspace)),
    stop: () => act("stop", async () => {
      if (s.recording) await backend.qaRecordStop(s.workspace).catch(() => undefined);
      await backend.qaPlaygroundStop(s.workspace);
    }),
    /** The playground restarted clean (its recording kept). */
    reset: () => act("start", async () => {
      await backend.qaPlaygroundStop(s.workspace);
      await backend.qaPlaygroundStart(s.workspace);
    }),
    setSizeOpen: (sizeOpen: boolean) => state.set({ sizeOpen }),
    saveSize: (size: QaSize) => act("size", async () => {
      await backend.qaSizeSave(s.workspace, size);
      state.set({ sizeOpen: false });
    }),
    /** An agent tries one thing; its chat opens. */
    async ask(text: string): Promise<boolean> {
      let id = "";
      const ok = await act("ask", async () => { id = (await backend.qaPlaygroundAsk(s.workspace, text)).session; });
      if (ok && id) state.set({ session: id });
      return ok;
    },
    /** The agent stops what it is doing (Esc), then is told what to do instead. */
    async interrupt(session: string, text = ""): Promise<void> {
      try {
        await backend.write(session, "\x1b");
        if (text.trim()) {
          await new Promise((r) => window.setTimeout(r, 400));
          await backend.submit(session, text.trim());
        }
      } catch (e) {
        state.set({ error: errorMessage(e) });
      }
    },
    // Recording
    async recordStart(): Promise<void> {
      const ok = await act("start", async () => {
        const { steps } = await backend.qaRecordStart(s.workspace);
        state.set({ recording: { steps, marks: [], name: "" }, driver: "aku" });
      });
      if (ok) watchSteps();
    },
    setRecordName: (name: string) => { if (s.recording) state.set({ recording: { ...s.recording, name } }); },
    async recordDiscard(): Promise<void> {
      stopSteps();
      state.set({ recording: null, picking: false, picked: null });
      await backend.qaRecordStop(s.workspace).catch(() => undefined);
    },
    async recordSave(): Promise<boolean> {
      const rec = s.recording;
      if (!rec) return false;
      return act("save", async () => {
        const { steps } = await backend.qaRecordStop(s.workspace).catch(() => ({ steps: rec.steps }));
        stopSteps();
        await backend.qaExampleSave(s.workspace, rec.name.trim(), steps.length ? steps : rec.steps, rec.marks);
        state.set({ recording: null, picking: false, picked: null });
      });
    },
    setPicking: (picking: boolean) => state.set({ picking, picked: null }),
    /** A click on the live view at x, y of the VM's screen (pixels). */
    async pick(x: number, y: number, width: number, height: number): Promise<void> {
      await act("pick", async () => {
        const el = await backend.qaPlaygroundPick(s.workspace, x, y);
        if (!el) return;
        const b = el.box;
        const box: QaPicked["box"] = b ? [b[0] / width, b[1] / height, b[2] / width, b[3] / height] : null;
        state.set({ picked: { el, box } });
      });
    },
    cancelPick: () => state.set({ picked: null }),
    addMark(note: string, kind: QaKind): void {
      const rec = s.recording;
      const picked = s.picked;
      if (!rec || !picked || !note.trim()) return;
      const { box: _box, url: _url, ...el } = picked.el;
      const mark: QaMark = { el, note: note.trim(), kind, step: rec.steps.length };
      state.set({ recording: { ...rec, marks: [...rec.marks, mark] }, picked: null });
    },
    removeMark(i: number): void {
      const rec = s.recording;
      if (rec) state.set({ recording: { ...rec, marks: rec.marks.filter((_, n) => n !== i) } });
    },
    // Examples
    toggleExample(id: string): void {
      state.set({ chosen: s.chosen.includes(id) ? s.chosen.filter((c) => c !== id) : [...s.chosen, id] });
    },
    setTries: (tries: number) => state.set({ tries }),
    deleteExample: (id: string) => act("save", () => backend.qaExampleDelete(s.workspace, id)),
    async explore(): Promise<void> {
      let id = "";
      const ok = await act("explore", async () => { id = (await backend.qaPlaygroundExplore(s.workspace, s.chosen, s.tries)).session; });
      if (ok && id) state.set({ session: id, driver: "agen" });
    },
    stopVm: (name: string) => act("stop", () => backend.qaVmStop(name)),
    /** One recording, or all of them with "". */
    deleteRecording: (file: string) => act("save", () => backend.qaRecordingDelete(s.workspace, file)),
    openRecording: (file: string) => void backend.qaRecordingOpen(s.workspace, file).catch((e) => state.set({ error: errorMessage(e) })),
  };
}

export type QaHook = ReturnType<typeof useQa>;
