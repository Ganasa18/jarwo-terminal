// Spec (after SpecKit's flow, built again here): a project blueprint —
// PRD, requirements, user flows, decisions — written by a coding agent from
// an interview with the owner. The owner describes the app and picks the
// agent; the agent analyses it, asks one multiple-choice question at a time
// (tanya_pengguna, answered here), and writes Markdown to docs/spec/<name>/.
// The flows in USER_FLOW.md open in the Diagram view.
//
// State and calls live in hooks/use-spec.ts; this container lays the page
// out from parts/.
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { currentWorkspace } from "@domains/workspace/components/workspace-picker";
import { el } from "@shared/helpers/dom";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { markdown } from "@shared/ui/organisms/markdown/markdown";
import { toast } from "@shared/ui/organisms/toast/toast";
import { useSpec } from "../../hooks/use-spec";
import { bindSpecPreviews } from "../../hooks/use-spec-previews";
import { docPicture } from "../doc-picture";
import type { SpecCtx } from "./context";
import { drawPlan } from "./parts/doc-plan";
import { newBlueprint } from "./parts/new-blueprint";
import { progressPane } from "./parts/progress";
import { drawSide } from "./parts/side-list";
import { drawBar } from "./parts/top-bar";

export function specView(store: Store, openDiagram: (name: string) => void, openSession?: (id: string) => void): View {
  const side = el("div");
  const { root, body } = viewMain("Spec", "Blueprint proyek dari interview — docs/spec");
  const bar = el("div", "sp-bar");
  const center = el("div", "sp-center");
  const right = el("aside", "sp-right");
  const page = el("div", "sp-page");
  page.append(center, right);
  body.classList.add("full");
  body.append(bar, page);

  const hook = useSpec(store, { notify: toast, workspace: () => currentWorkspace(store) });
  // Pictures of the documents for the Chat cards, asked for whether or not this page is open.
  bindSpecPreviews(store, docPicture);
  const ctx: SpecCtx = { store, hook, s: hook.state.value, openDiagram, openSession };
  /** The writer agent's activity line, kept fresh between redraws. */
  let updateActivity: (() => void) | null = null;

  function draw(): void {
    const { s } = ctx;
    updateActivity = null;
    drawSide(ctx, side);
    drawBar(ctx, bar);
    center.replaceChildren();
    right.replaceChildren();
    page.classList.toggle("wide", s.mode === "docs" || s.mode === "new" || !s.spec);
    if (s.mode === "new" || !s.spec) return void center.append(newBlueprint(ctx));
    if (s.mode === "docs") return void center.append(docView(s.docText, s.raw));
    const progress = progressPane(ctx);
    updateActivity = progress.updateActivity;
    center.append(progress.pane);
    drawPlan(ctx, right);
  }

  hook.state.subscribe(draw);
  hook.side.subscribe(() => drawSide(ctx, side));
  store.subscribe(() => { if (ctx.s.active) updateActivity?.(); });
  // Nothing happens when an agent stops: look again now and then, so the card says so.
  let tick = 0;
  const enter = () => {
    window.clearInterval(tick);
    tick = window.setInterval(() => { if (ctx.s.active) updateActivity?.(); }, 15_000);
    return hook.enter();
  };
  const leave = () => {
    window.clearInterval(tick);
    return hook.leave();
  };

  return { side, main: root, enter, leave };
}

/** A document: rendered Markdown, or its source. */
function docView(text: string, raw: boolean): HTMLElement {
  const wrap = el("div", "sp-doc");
  wrap.append(raw ? el("pre", "sp-raw", text) : markdown(text));
  return wrap;
}
