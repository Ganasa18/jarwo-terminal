// The Pipeline page's state and what can be done to it: which workspace and
// blueprint are open, the review being looked at, and every call to the
// backend. No DOM: components/pipeline-page draws what this holds.
import type { Backend } from "@app/backend";
import type { Store } from "@app/state/store";
import type { DesignInfo, DrawDoc } from "@domains/design";
import { prepareFlowDiagrams } from "@domains/spec";
import type { FlowOpened, McpStatus, Orchestration, ReviewStage, ReviewVerdict } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState, latest } from "@shared/state";
import type { GalleryFilter } from "../components/review/review-ui";
import { isStage, nextAfterApproval, samePath, stages, type Page } from "../model/stages";

export interface PipelineState {
  workspace: string;
  /** The open blueprint. */
  name: string;
  /** The review gate being looked at (the last one when on a work page). */
  stage: ReviewStage;
  page: Page;
  blueprints: Awaited<ReturnType<Backend["specList"]>>;
  flow: FlowOpened | null;
  mcp: McpStatus | null;
  /** Whether the page is on screen. */
  active: boolean;
  /** A change is being sent: every control waits. */
  busy: boolean;
  loading: boolean;
  error: string;
  info: string;
  /** The owner's review notes, kept across redraws. */
  notes: string;
  revisionSession: string;
  showAi: boolean;
  /** The reviewer agents picked for AI voting. */
  agents: string[];
  /** The document being read, or null. */
  preview: string | null;
  designs: DesignInfo[];
  designDoc: { name: string; doc: DrawDoc } | null;
  galleryFilter: GalleryFilter;
  brief: { blueprint: string; design: string; platform: string; session: string };
  /** The workspace's Orkestrasi agen settings, which the pipeline follows. */
  orchestration: Orchestration | null;
}

export function usePipeline(store: Store, options: { onReset(): void }) {
  const backend = store.backend;
  const state = createState<PipelineState>({
    workspace: "", name: "", stage: "prd", page: "spec", blueprints: [], flow: null, mcp: null, active: false, busy: false, loading: true,
    error: "", info: "", notes: "", revisionSession: "", showAi: false, agents: [], preview: null, designs: [], designDoc: null,
    galleryFilter: "all", brief: { blueprint: "", design: "", platform: "", session: "" }, orchestration: null,
  });
  const s = state.value;
  const requests = latest();
  const uiRequests = latest();
  const detailRequests = latest();
  let mcpChecked = false;

  /** Sends one change; the pipeline as the backend saved it comes back. */
  async function run(action: () => Promise<FlowOpened>): Promise<boolean> {
    if (s.busy) return false;
    state.set({ busy: true, error: "" });
    try {
      s.flow = await action();
      s.notes = "";
      s.revisionSession = "";
      return true;
    } catch (e) {
      s.error = errorMessage(e);
      return false;
    } finally {
      state.set({ busy: false });
      if (s.active && s.name) void select(s.name, false);
    }
  }

  async function select(next: string, reset: boolean): Promise<void> {
    const ticket = requests.next();
    s.name = next;
    if (reset) {
      detailRequests.next();
      options.onReset();
      state.set({ flow: null, stage: "prd", page: "spec", notes: "", revisionSession: "", preview: null, showAi: false, agents: [], error: "", info: "", loading: Boolean(next) });
    }
    try {
      const opened = next ? await backend.flowOpen(s.workspace, next) : null;
      if (requests.is(ticket)) s.flow = opened;
      if (requests.is(ticket) && opened && s.page === "ui") await loadUi(opened, ticket);
    } catch (e) {
      if (requests.is(ticket)) s.error = errorMessage(e);
    } finally {
      if (requests.is(ticket)) state.set({ loading: false });
    }
  }

  /** Review UI's extras: the saved designs, and the linked one's screens. */
  async function loadUi(opened: FlowOpened, ticket?: number): Promise<void> {
    const path = s.workspace;
    const uiTicket = uiRequests.next();
    const [list, doc] = await Promise.all([
      backend.designOverview(path).catch(() => s.designs),
      opened.design_ready ? backend.designDocLoad(path, opened.design).catch(() => null) : Promise.resolve(null),
    ]);
    if (!uiRequests.is(uiTicket) || (ticket !== undefined && !requests.is(ticket)) || path !== s.workspace || s.page !== "ui" || opened.pipeline.name !== s.name) return;
    s.designs = list;
    s.designDoc = doc ? { name: opened.design, doc } : null;
  }

  function loadMcp(): void {
    mcpChecked = true;
    void backend.mcpStatus().then(
      (status) => state.set({ mcp: status }),
      (e) => {
        mcpChecked = false;
        state.set({ error: errorMessage(e) });
      },
    );
  }

  function go(page: Page): void {
    detailRequests.next();
    state.set({ page, ...(isStage(page) ? { stage: page } : {}), notes: "", revisionSession: "", preview: null, agents: [], showAi: false, error: "", info: "" });
    if ((page === "issues" || page === "tasks") && !mcpChecked) loadMcp();
    if (page === "ui" && s.flow) void loadUi(s.flow).then(() => { if (s.active) state.notify(); });
  }

  function loadOrchestration(path: string): void {
    if (path) void backend.orchestrationOpen(path).then((o) => { if (path === s.workspace) state.set({ orchestration: o }); }, () => undefined);
  }

  async function list(path: string): Promise<void> {
    const ticket = requests.next();
    state.set({ workspace: path, loading: true, flow: null, error: "", blueprints: [], designs: [], designDoc: null, orchestration: null });
    loadOrchestration(path);
    try {
      const entries = path ? await backend.specList(path) : [];
      if (!requests.is(ticket)) return;
      s.blueprints = entries;
      await select(entries.find((entry) => entry.name === s.name)?.name ?? entries[0]?.name ?? "", true);
    } catch (e) {
      if (!requests.is(ticket)) return;
      state.set({ error: errorMessage(e), loading: false });
    }
  }

  /** The gate's document, or none when it is open already. */
  async function togglePreview(file: string): Promise<void> {
    const [name, path, stage] = [s.name, s.workspace, s.stage];
    const ticket = detailRequests.next();
    const still = () => detailRequests.is(ticket) && s.active && s.name === name && s.workspace === path && s.page === stage;
    try {
      const text = s.preview === null ? await backend.specDoc(path, name, file) : null;
      if (still()) state.set({ preview: text });
    } catch (e) {
      if (still()) state.set({ error: errorMessage(e) });
    }
  }

  /** USER_FLOW.md's flowcharts as diagrams; the first one opens. */
  async function prepareDiagrams(open: (diagram: string) => void): Promise<void> {
    const [name, path] = [s.name, s.workspace];
    const ticket = detailRequests.next();
    const still = () => detailRequests.is(ticket) && s.active && s.name === name && s.workspace === path && s.page === "alur";
    try {
      const diagrams = await prepareFlowDiagrams(backend, path, name, await backend.specDoc(path, name, stages.alur.document));
      if (!diagrams.length) throw new Error("USER_FLOW.md belum berisi blok Mermaid flowchart.");
      if (still()) open(diagrams[0]);
    } catch (e) {
      if (still()) state.set({ error: errorMessage(e) });
    }
  }

  /** The owner's verdict; a revision also goes to the chosen agent. */
  async function decide(verdict: ReviewVerdict, session = ""): Promise<boolean> {
    const reviewed = s.stage;
    const feedback = s.notes.trim();
    if (verdict === "revisi" && !feedback) {
      state.set({ error: "Tuliskan catatan perubahan yang diminta sebelum meminta revisi." });
      return false;
    }
    const ok = await run(async () => {
      const result = await backend.flowReviewDecide(s.workspace, s.name, reviewed, verdict, feedback);
      return verdict === "revisi" ? backend.flowRevise(s.workspace, s.name, reviewed, session, feedback) : result;
    });
    if (ok && verdict === "setuju") go(nextAfterApproval[reviewed]);
    return ok;
  }

  // Changes made elsewhere (an agent's vote, the phone) come back here.
  backend.onFlow((event) => {
    if (s.active && !s.busy && s.name === event.name && samePath(s.workspace, event.root)) void select(s.name, false);
  });
  // The issue generator's session ended: its issues are in.
  store.subscribe(() => {
    const generator = s.flow?.pipeline.issue_session;
    if (s.active && !s.busy && s.flow?.issue_running && generator && store.session(generator)?.alive === false) void select(s.name, false);
  });

  return {
    state,
    run,
    select,
    list,
    go,
    loadMcp,
    togglePreview,
    prepareDiagrams,
    decide,
    /** The page came on screen: reload what it shows. */
    /** `wanted`: a blueprint to open on its Kanban (from the Orkestrasi agen page). */
    enter(path: string, wanted = "") {
      s.active = true;
      if (s.page === "issues" || s.page === "tasks") loadMcp();
      loadOrchestration(path);
      if (wanted && path === s.workspace && s.blueprints.some((b) => b.name === wanted)) void select(wanted, true).then(() => go("tasks"));
      else if (wanted) {
        s.name = wanted;
        void list(path).then(() => { if (s.name === wanted) go("tasks"); });
      } else if (path === s.workspace && s.name && s.flow) void select(s.name, false);
      else void list(path);
    },
    leave() {
      s.active = false;
      detailRequests.next();
    },
  };
}

export type PipelineHook = ReturnType<typeof usePipeline>;
