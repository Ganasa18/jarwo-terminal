// The QA page's state and what can be done there: Docker's state, the VMs
// that run (the Pipeline's tests and the playground), the recordings; the
// playground started, stopped and given one thing to try. Asked again every
// few seconds while the page is open. No DOM: components/qa-view draws it.
import type { Store } from "@app/state/store";
import type { QaStatus } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState, latest } from "@shared/state";

export type QaSection = "playground" | "vm" | "rekaman";
/** Who drives the playground: an agent told what to try, or the owner in the live view. */
export type QaDriver = "agen" | "aku";

export interface QaState {
  workspace: string;
  status: QaStatus | null;
  section: QaSection;
  /** The VM shown in the VM section. */
  vm: string;
  driver: QaDriver;
  /** start · stop · ask, while it runs. */
  busy: "" | "start" | "stop" | "ask";
  error: string;
  /** What the agent was last asked to try. */
  asked: string;
}

const POLL = 4000;

export function useQa(store: Store) {
  const backend = store.backend;
  const state = createState<QaState>({ workspace: "", status: null, section: "playground", vm: "", driver: "agen", busy: "", error: "", asked: "" });
  const s = state.value;
  const requests = latest();
  let timer = 0;

  async function load(): Promise<void> {
    const path = s.workspace;
    if (!path) return;
    const ticket = requests.next();
    try {
      const status = await backend.qaStatus(path);
      if (requests.is(ticket) && path === s.workspace) state.set({ status });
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

  return {
    state,
    enter(path: string) {
      if (path !== s.workspace) state.set({ workspace: path, status: null, error: "" });
      void load();
      window.clearInterval(timer);
      timer = window.setInterval(() => void load(), POLL);
    },
    leave() {
      window.clearInterval(timer);
    },
    setWorkspace(path: string) {
      state.set({ workspace: path, status: null, error: "", vm: "" });
      void load();
    },
    setSection: (section: QaSection, vm = "") => state.set({ section, vm }),
    setDriver: (driver: QaDriver) => state.set({ driver }),
    start: () => act("start", () => backend.qaPlaygroundStart(s.workspace)),
    stop: () => act("stop", () => backend.qaPlaygroundStop(s.workspace)),
    /** The playground restarted clean (its recording kept). */
    reset: () => act("start", async () => {
      await backend.qaPlaygroundStop(s.workspace);
      await backend.qaPlaygroundStart(s.workspace);
    }),
    async ask(text: string): Promise<boolean> {
      const ok = await act("ask", () => backend.qaPlaygroundAsk(s.workspace, text));
      if (ok) state.set({ asked: text.trim() });
      return ok;
    },
    stopVm: (name: string) => act("stop", () => backend.qaVmStop(name)),
    openRecording: (file: string) => void backend.qaRecordingOpen(s.workspace, file).catch((e) => state.set({ error: errorMessage(e) })),
  };
}

export type QaHook = ReturnType<typeof useQa>;
