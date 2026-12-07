// Pipeline: a blueprint's three review gates (PRD, flow, UI), then the issue
// generator and the Kanban (how agents run them: the Orkestrasi agen page,
// domains/orchestration). State and calls live in
// hooks/use-pipeline.ts; this container lays the page out from parts/.
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { markdown } from "@shared/ui/organisms/markdown/markdown";
import { currentWorkspace } from "@domains/workspace/components/workspace-picker";
import { pill } from "@shared/ui/atoms/pill/pill";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { field } from "@shared/ui/molecules/field/field";
import type { FlowOpened } from "@shared/api/types";
import { usePipeline } from "../../hooks/use-pipeline";
import { isStage, pageLabels, stages, statusText } from "../../model/stages";
import { pipelineWork } from "../kanban/kanban";
import { uiBanner, uiBrief, uiCoverage, uiGallery, uiNext, uiSaved } from "../review/review-ui";
import { pageCtx, type PageCtx, type PageLinks } from "./context";
import { aiReview } from "./parts/ai-review";
import { decisionTiles } from "./parts/decision";
import { drawSide } from "./parts/side-list";
import { stageTabs } from "./parts/stage-tabs";
import { uiContext } from "./parts/ui-review";
import { aiVotes, latestVotes, ownerDecision, reviewHistory } from "./parts/votes";

/** The blueprint to open on the next visit (from the Orkestrasi agen page), on its Kanban. */
let nextBlueprint = "";
export function openPipelineNext(name: string): void {
  nextBlueprint = name;
}

export function pipelineView(store: Store, openSpec: () => void, openMcp: () => void, openSession: (id: string) => void, openDiagram: (name: string) => void, openDesign: (name: string) => void, openOrchestration: () => void): View {
  const links: PageLinks = { spec: openSpec, mcp: openMcp, session: openSession, diagram: openDiagram, design: openDesign };
  const side = el("div");
  const { root, body } = viewMain("Pipeline");
  root.classList.add("pipeline-root");
  body.classList.add("flow-page");
  // The work pages keep their own UI state (filters, the card draft).
  let work: ReturnType<typeof pipelineWork>;
  const hook = usePipeline(store, { onReset: () => work.reset() });
  const ctx = pageCtx(store, hook, links);
  work = pipelineWork(store, ctx.btn, field, { openSession, openMcp, openPage: hook.go, openOrchestration });
  hook.state.subscribe(() => draw());

  function draw(): void {
    const { s } = ctx;
    root.dataset.page = s.page;
    body.dataset.page = s.page;
    drawSide(ctx, side);
    body.replaceChildren();
    if (s.error) {
      const notice = el("p", "flow-error", s.error);
      notice.setAttribute("role", "alert");
      body.append(notice);
    }
    if (s.loading) return void body.append(el("p", "sp-dim", "Memuat review…"));
    if (!s.flow) {
      if (!s.error) body.append(tile("Belum ada blueprint", [ctx.btn("Buka Spec", openSpec, true)]));
      return;
    }
    drawPage(s.flow);
  }

  function drawPage(flow: FlowOpened): void {
    const { s } = ctx;
    const pageHead = root.querySelector<HTMLElement>(".vmh")!;
    pageHead.replaceChildren(el("b", "no-i18n", flow.pipeline.name), el("small", "", s.page === "tasks" ? `${flow.pipeline.cards.length} issue · eksekusi berdasarkan dependensi` : `docs/spec/${flow.pipeline.name} · putaran ${flow.pipeline[s.stage].round || 1}`));
    pageHead.append(ctx.btn(s.page === "tasks" ? "Buka Spec" : "Buka blueprint", openSpec));
    body.append(stageTabs(ctx, flow));
    const heading = el("div", "flow-line flow-heading");
    const identity = el("div");
    identity.append(el("h2", "", pageLabels[s.page]), el("p", "sp-dim", ""));
    if (!isStage(s.page)) {
      heading.append(identity);
      body.append(heading, work.draw({ page: s.page, flow, mcp: s.mcp, root: s.workspace, orchestration: s.orchestration, setOrchestration: (o) => hook.state.set({ orchestration: o }), run: hook.run, redraw: draw }));
      return;
    }
    const review = flow.pipeline[s.stage];
    const noScreens = s.stage === "ui" && !flow.design_ready && !review.status;
    heading.append(identity, pill(noScreens ? "Belum ada layar" : statusText[review.status] ?? "Belum direview", review.status === "disetujui" ? "ok" : review.status ? "warn" : "off"));
    if (s.stage === "ui") {
      heading.classList.add("pu-heading");
      if (review.status !== "dilewati" && !flow.gates.ui) {
        const skip = ctx.btn("Lewati review UI", () => void hook.run(() => store.backend.flowReviewSkip(s.workspace, s.name)).then((ok) => { if (ok) hook.go("issues"); }));
        skip.classList.add("ghost");
        heading.append(skip);
      }
    }
    body.append(heading);
    if (s.info) body.append(el("p", "sp-dim pu-info", s.info));
    const gate = flow.gates[s.stage];
    if (gate) return void body.append(tile("Review belum bisa dimulai", [el("p", "sp-dim", gate), ctx.btn("Buka Spec", openSpec, true)]));
    body.append(reviewGrid(ctx, flow));
  }

  return {
    side,
    main: root,
    enter: () => {
      const wanted = nextBlueprint;
      nextBlueprint = "";
      hook.enter(currentWorkspace(store), wanted);
    },
    leave: () => hook.leave(),
  };
}

/** A gate's review: the votes and material on the left, the decision on the right. */
function reviewGrid(ctx: PageCtx, flow: FlowOpened): HTMLElement {
  const { s, store, hook } = ctx;
  const review = flow.pipeline[s.stage];
  const grid = el("div", "flow-columns");
  const main = el("div", "flow-stack");
  const controls = el("aside", "flow-stack");
  if (review.mode === "ai") main.append(...aiVotes(ctx, review));
  const owner = latestVotes(review).get("pemilik");
  if (owner) main.append(ownerDecision(store, owner));
  if (review.history.length) main.append(reviewHistory(store, review));
  const { decision, revision } = decisionTiles(ctx, flow);

  if (s.stage === "ui") {
    const ui = uiContext(ctx, flow);
    if (!flow.design_ready) {
      main.prepend(uiBrief(ui));
      controls.append(uiNext(ui), uiSaved(ui));
    } else {
      main.prepend(uiBanner(ui), uiGallery(ui));
      if (decision) controls.append(decision);
      if (revision) controls.append(revision);
      if (flow.flows?.length) controls.append(uiCoverage(ui));
      if (review.status !== "berjalan") controls.append(aiReview(ctx));
    }
    grid.classList.add("pu-columns");
    grid.append(main, controls);
    return grid;
  }

  const current = stages[s.stage];
  const material: HTMLElement[] = [ctx.btn(`${s.preview === null ? "Baca" : "Tutup"} ${current.document}`, () => void hook.togglePreview(current.document)), ...(s.preview === null ? [] : [markdown(s.preview)])];
  if (s.stage === "alur") {
    material.push(ctx.btn("Buka alur di Diagram", () => void hook.prepareDiagrams(ctx.open.diagram)));
    for (const diagram of flow.diagrams) material.push(ctx.btn(diagram, () => ctx.open.diagram(diagram)));
  }
  const materials = tile("Bahan review", material);
  materials.classList.add("flow-review-material");
  if (decision) controls.append(decision);
  if (!review.votes.length && review.mode !== "ai") {
    const empty = el("div", "flow-review-intro");
    empty.append(el("span", "flow-intro-number", String(Object.keys(stages).indexOf(s.stage) + 1)), el("h3", "", current.label), el("p", "sp-dim", "Periksa bahan blueprint, beri keputusan sendiri atau minta pendapat dua reviewer independen."));
    main.append(empty);
  }
  if (s.preview !== null || s.stage === "alur") main.append(materials);
  else controls.append(materials);
  if (review.status !== "berjalan") controls.append(aiReview(ctx));
  if (revision) controls.append(revision);
  grid.append(main, controls);
  return grid;
}
