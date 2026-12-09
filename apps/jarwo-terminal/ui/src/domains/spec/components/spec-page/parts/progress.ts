// The interview in progress: the agent's question, or what the agent is doing
// now (and whether it seems stopped); then the blueprint's steps so far and
// what the agent took from the description — or the finished card.
import { el } from "@shared/helpers/dom";
import { timeAgo } from "@shared/helpers/time";
import { button } from "@shared/ui/atoms/button/button";
import { activity, continueText, nowStatus, type NowStatus, type Step } from "../../../model/activity";
import type { SpecCtx } from "../context";
import { doneCard } from "./done-card";
import { questionCard } from "./question-card";

/** The pane, and how to refresh the agent's card without a redraw. */
export function progressPane(ctx: SpecCtx): { pane: HTMLElement; updateActivity: (() => void) | null } {
  const spec = ctx.s.spec!;
  const s = spec.state;
  const pane = el("div", "sp-pane");
  const q = ctx.hook.question();
  if (s.stage === "selesai") {
    // An agent may still ask after the blueprint is done (while designing): the question comes first.
    if (q) pane.append(questionCard(ctx, q));
    else pane.classList.add("mid");
    pane.append(doneCard(ctx, spec));
    return { pane, updateActivity: null };
  }
  let updateActivity: (() => void) | null = null;
  if (q) pane.append(questionCard(ctx, q));
  else {
    const card = nowCard(ctx);
    updateActivity = card.update;
    pane.append(card.root);
  }
  // The question on screen is not repeated as a step.
  const steps = activity(spec).filter((st, i) => !(q && i === 0 && st.kind === "ask"));
  if (steps.length) pane.append(timeline(steps));
  if (s.roles.length || s.features.length) {
    const got = el("details", "sp-got");
    const chips = el("div", "sp-chips");
    for (const c of [...s.roles, ...s.features, ...(s.complexity ? [s.complexity] : [])]) chips.append(el("span", "sp-chip", c));
    const count = s.roles.length + s.features.length;
    got.append(el("summary", "", `Dari deskripsimu · ${count}`), chips);
    pane.append(got);
  }
  return { pane, updateActivity };
}

/** What the agent is doing now, kept fresh by update(). */
function nowCard(ctx: SpecCtx): { root: HTMLElement; update: () => void } {
  const { store, hook } = ctx;
  const root = el("div", "sp-block sp-now");
  const head = el("div", "sp-now-head");
  const dot = el("span", "sp-now-dot");
  const title = el("div", "sp-now-title");
  head.append(dot, title);
  const detail = el("p", "sp-now-detail");
  const bar = el("div", "sp-now-bar");
  const fill = el("span");
  bar.append(fill);
  const foot = el("div", "sp-now-foot");
  const acts = el("div", "sp-now-acts");
  root.append(head, detail, bar, foot, acts);
  let shown: NowStatus["tone"] | null = null;

  const update = () => {
    const spec = ctx.s.spec;
    if (!spec) return;
    const session = spec.state.session;
    const who = session ? store.session(session) : undefined;
    const now = nowStatus(spec, who, Date.now());
    root.dataset.tone = now.tone;
    title.textContent = now.title;
    detail.textContent = now.detail;
    // The agent's own words (its tool and target) are not ours to translate.
    detail.classList.toggle("no-i18n", now.tone === "busy" && Boolean(who?.detail) && now.detail === who?.detail);
    bar.hidden = now.progress === null;
    fill.style.width = `${Math.round((now.progress ?? 0) * 100)}%`;
    foot.replaceChildren(...footPieces(now));
    if (shown === now.tone) return;
    shown = now.tone;
    acts.replaceChildren();
    if (ctx.openSession && session) acts.append(button("Buka sesi agen", () => ctx.openSession!(session), { primary: now.tone !== "stalled" }));
    if (now.tone === "stalled" && session) acts.append(button("Minta lanjutkan", () => void hook.nudge(session, continueText(spec)), { primary: true }));
    acts.hidden = !acts.childElementCount;
  };
  update();
  return { root, update };
}

/** "Last step 4 min ago · terminal just now", each piece translated on its own. */
function footPieces(now: NowStatus): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (now.lastStep) out.push(el("span", "", "Langkah terakhir"), el("span", "", timeAgo(now.lastStep)));
  if (now.terminal && now.tone !== "off") {
    if (out.length) out.push(el("span", "sp-sep", "·"));
    out.push(el("span", "", "terminal"), el("span", "", timeAgo(now.terminal)));
  }
  return out;
}

/** The blueprint's steps, newest first. */
function timeline(steps: Step[]): HTMLElement {
  const wrap = el("div", "sp-activity");
  wrap.append(el("div", "sp-t", "Aktivitas"));
  const list = el("ol", "sp-steplist");
  for (const step of steps) {
    const row = el("li", step.tone ? `sp-step ${step.tone}` : "sp-step");
    const body = el("div", "sp-step-body");
    body.append(el("div", "sp-step-title", step.title));
    const pieces = step.detail.filter((p) => p.text);
    if (pieces.length) {
      const line = el("div", "sp-step-detail");
      pieces.forEach((p, i) => {
        if (i) line.append(el("span", "sp-sep", "·"));
        line.append(el("span", p.raw ? "no-i18n" : "", p.text));
      });
      body.append(line);
    }
    row.append(el("span", "sp-step-dot"), body, el("span", "sp-step-at", timeAgo(step.at)));
    list.append(row);
  }
  wrap.append(list);
  return wrap;
}
