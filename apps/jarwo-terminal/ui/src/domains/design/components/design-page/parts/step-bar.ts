// The steps of a layout over the canvas: Boxes, Colour, Content, Result, and "Approve layout"
// while boxes on this page wait for the owner. Only there when the page has screens laid out in
// boxes (domains/design/model/boxes.ts). Approving is one undo step, and the agent that made the
// boxes is told to go on.
import { sendToSession } from "@domains/session/components/session-picker";
import { el } from "@shared/helpers/dom";
import { toast } from "@shared/ui/organisms/toast/toast";
import { hasBoxes, waitingScreens } from "../../../model/boxes";
import { BOX_STEPS, type BoxStep } from "../../../render/box-view";
import { ownerAsked } from "../../../review/review";
import type { PageCtx } from "../context";

const LABEL: Record<BoxStep, string> = { boxes: "Boxes", colour: "Colour", content: "Content", result: "Result" };

export interface StepBar {
  readonly root: HTMLElement;
  draw(): void;
  /** The session that wrote boxes last: it hears about the approval. */
  writer(session: string): void;
}

export function stepBar(ctx: PageCtx): StepBar {
  const { canvas, store } = ctx;
  const root = el("div", "dw-steps");
  root.setAttribute("role", "toolbar");
  root.setAttribute("aria-label", "Design steps");
  let maker = "";

  function approve(): void {
    const list = waitingScreens(canvas.roots());
    if (!list.length) return;
    const names = list.map((s) => `"${s.name}"`).join(", ");
    canvas.remember();
    for (const s of list) delete s.waiting;
    canvas.commit();
    // The owner asked for more work: the agent's write budget starts again.
    ownerAsked(ctx.s.name);
    const pick = ctx.picker();
    const to = store.session(maker)?.alive ? maker : pick.disabled ? "" : pick.value;
    if (!to) return toast("Layout approved. Ask an agent to fill the boxes.");
    const text = `I approve the layout of ${names} in canvas design "${ctx.s.name}". Go on with colour and content: fill every box by name with op fill. The boxes do not move; when a text is too long, shorten it or make its box bigger.`;
    sendToSession(store, to, text).then(() => toast("Layout approved. The agent goes on."), (e) => toast(`Layout approved, but the agent was not told: ${String(e)}`));
  }

  function draw(): void {
    const laid = canvas.scope ? [] : canvas.roots().filter(hasBoxes);
    root.hidden = !ctx.s.name || !laid.length;
    if (root.hidden) return root.replaceChildren();
    const waiting = waitingScreens(laid);
    // Nothing but boxes yet: the other steps have nothing to show.
    const only = waiting.length === laid.length;
    const now = only ? "boxes" : canvas.step;
    const steps = BOX_STEPS.map((step) => {
      const b = el("button", now === step ? "on" : "", LABEL[step]);
      b.type = "button";
      b.disabled = only && step !== "boxes";
      b.setAttribute("aria-pressed", String(now === step));
      b.addEventListener("click", () => canvas.showStep(step));
      return b;
    });
    const go = el("button", "go", "Approve layout");
    go.type = "button";
    go.addEventListener("click", approve);
    root.replaceChildren(...steps, ...(waiting.length ? [go] : []));
  }
  return { root, draw, writer: (session) => (maker = session) };
}
