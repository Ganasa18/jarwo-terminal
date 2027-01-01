// Pipeline: review gates, issues, the Kanban and its orchestrator
// (backend: routes/ipc/domains/pipeline).
import { on, type ApiClient } from "@shared/api";
import type { GroupAction, StuckLog } from "@shared/api/package-types";
import type { CardStatus, FlowOpened, FlowSettings, NewFlowCard, ReviewStage, ReviewVerdict } from "@shared/api/types";

export interface PipelineApi {
  flowOpen(root: string, name: string): Promise<FlowOpened>;
  flowReviewStart(root: string, name: string, stage: ReviewStage, agents: string[]): Promise<FlowOpened>;
  flowReviewDecide(root: string, name: string, stage: ReviewStage, verdict: ReviewVerdict, notes: string): Promise<FlowOpened>;
  flowReviewSkip(root: string, name: string): Promise<FlowOpened>;
  flowLinkDesign(root: string, name: string, target: string): Promise<FlowOpened>;
  flowDesignUi(root: string, name: string, session: string, target: string, platform?: string): Promise<FlowOpened>;
  flowRevise(root: string, name: string, stage: ReviewStage, session: string, notes: string): Promise<FlowOpened>;
  flowIssuesStart(root: string, name: string, agent: string): Promise<FlowOpened>;
  /** A bug or a feature in plain words: the agent adds issues for it. */
  flowIssuesRequest(root: string, name: string, agent: string, text: string): Promise<FlowOpened>;
  /** A project that already exists: which stages run before the issues. */
  flowStagesSet(root: string, name: string, flows: boolean, design: boolean, agent: string): Promise<FlowOpened>;
  flowCardAdd(root: string, name: string, issue: NewFlowCard): Promise<FlowOpened>;
  /** `agent`: the one the owner picked when none is set. */
  flowCardMove(root: string, name: string, id: string, status: CardStatus, agent?: string): Promise<FlowOpened>;
  /** A card in Review (or blocked) back to its agent with what to change. */
  flowCardRevise(root: string, name: string, id: string, notes: string, from?: number | null): Promise<FlowOpened>;
  /** The owner uses this version of a card's result: it is merged and the card is done. */
  flowCardUse(root: string, name: string, id: string, version: number): Promise<FlowOpened>;
  flowVersionDiff(root: string, name: string, id: string, version: number): Promise<{ text: string; cut: boolean }>;
  /** What stayed open on done cards: made into tasks, or accepted. No id: all of it. */
  flowLeft(root: string, name: string, action: "task" | "accept", id?: string, at?: number): Promise<FlowOpened>;
  flowOrchestrate(root: string, name: string, run: boolean, agent: string, parallel: number): Promise<FlowOpened>;
  /** Pause, and end every agent on a card too; their work stays in its folder. */
  flowStopAll(root: string, name: string): Promise<FlowOpened>;
  /** What one card holds: an issue out of it, its issues apart, two cards as one, or back as before. */
  flowCardGroup(root: string, name: string, action: GroupAction, id: string, other?: string): Promise<FlowOpened>;
  /** The owner has seen how the new issues are merged. */
  flowPlanAccept(root: string, name: string): Promise<FlowOpened>;
  /** The generator divides the new issues again. */
  flowPlanAgain(root: string, name: string): Promise<FlowOpened>;
  /** What held cards up in the last 24 hours. */
  flowStuck(root: string, name: string): Promise<StuckLog>;
  flowSettingsSave(root: string, name: string, settings: FlowSettings): Promise<FlowOpened>;
  onFlow(changed: (e: { root: string; name: string }) => void): void;
}

export function createPipelineApi(client: ApiClient): PipelineApi {
  const call = client.call;
  return {
    flowOpen: (root, name) => call("flow_open", { root, name }),
    flowReviewStart: (root, name, stage, agents) => call("flow_review_start", { root, name, stage, mode: "ai", agents }),
    flowReviewDecide: (root, name, stage, verdict, notes) => call("flow_review_decide", { root, name, stage, verdict, notes }),
    flowReviewSkip: (root, name) => call("flow_review_skip", { root, name, stage: "ui" }),
    flowLinkDesign: (root, name, target) => call("flow_ui_link", { root, name, target }),
    flowDesignUi: (root, name, session, target, platform = "") => call("flow_design_ui", { root, name, session, target, platform }),
    flowRevise: (root, name, stage, session, notes) => call("flow_revise", { root, name, stage, session, notes }),
    flowIssuesStart: (root, name, agent) => call("flow_issues_start", { root, name, agent }),
    flowIssuesRequest: (root, name, agent, text) => call("flow_issues_request", { root, name, agent, text }),
    flowStagesSet: (root, name, flows, design, agent) => call("flow_stages_set", { root, name, flows, design, agent }),
    flowCardAdd: (root, name, issue) => call("flow_card_add", { root, name, issue }),
    flowCardMove: (root, name, id, status, agent = "") => call("flow_card_move", { root, name, id, status, agent }),
    flowCardRevise: (root, name, id, notes, from = null) => call("flow_card_revise", { root, name, id, notes, ...(from == null ? {} : { from }) }),
    flowCardUse: (root, name, id, version) => call("flow_card_use", { root, name, id, version }),
    flowVersionDiff: (root, name, id, version) => call("flow_version_diff", { root, name, id, version }),
    flowLeft: (root, name, action, id = "", at = 0) => call("flow_left", { root, name, action, id, at }),
    flowOrchestrate: (root, name, run, agent, parallel) => call("flow_orchestrate", { root, name, run, agent, parallel }),
    flowStopAll: (root, name) => call("flow_stop_all", { root, name }),
    flowCardGroup: (root, name, action, id, other = "") => call("flow_card_group", { root, name, action, id, with: other }),
    flowPlanAccept: (root, name) => call("flow_plan_accept", { root, name }),
    flowPlanAgain: (root, name) => call("flow_plan_again", { root, name }),
    flowStuck: (root, name) => call("flow_stuck", { root, name }),
    flowSettingsSave: (root, name, settings) => call("flow_settings_save", { root, name, settings }),
    onFlow: (changed) => on<{ root: string; name: string }>("flow-changed", changed),
  };
}
