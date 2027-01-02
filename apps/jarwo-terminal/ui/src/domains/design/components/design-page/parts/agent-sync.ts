// The agents' canvas tools and this page: their batches applied on the open
// design, a line saying what they do (and where), a skeleton where the next
// screen will appear, and following a design an agent starts.
import { bindDrawAgent } from "../../../agent/agent";
import { agentNotice, BUSY_MS, doing, nextScreen } from "../../agent-chat/notice";
import type { PageCtx } from "../context";

/** Windows may name one folder as \\?\D:\Dev and D:\Dev, in either case. */
const samePath = (a: string, b: string) => {
  const norm = (p: string) => p.replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "").toLowerCase();
  return norm(a) === norm(b);
};

export function syncAgents(ctx: PageCtx, root: HTMLElement, shown: () => boolean, laidOut: (session: string) => void): void {
  const { store, canvas, files } = ctx;
  const sameDesign = (dir: string, n: string) => samePath(dir, ctx.s.workspace) && n === ctx.s.name;
  const notice = agentNotice(root);
  const agentOf = (session: string) => store.agent(store.session(session)?.agent ?? "");
  bindDrawAgent(store, {
    doc: (dir, n) => (sameDesign(dir, n) ? canvas.doc : null),
    applied: (dir, n, a, session) => {
      if (!sameDesign(dir, n)) return;
      const agent = agentOf(session);
      canvas.preparing(null);
      if (a.screens.some((id) => a.doc.screens.find((s) => s.id === id)?.waiting)) laidOut(session);
      canvas.applyAgent(a, agent?.name ?? "Agent", agent?.color ?? "#e08a5f");
      ctx.drawSide();
      // Where it works, said where the owner looks: a screen on another page is otherwise invisible.
      const s = a.screens.map((id) => a.doc.screens.find((x) => x.id === id)).find(Boolean);
      if (s) notice.show(`${agent?.name ?? "Agent"} is designing ${s.name}${s.page && s.page !== canvas.page ? ` on ${s.page}` : ""}`, agent?.color ?? "#e08a5f", "Show", () => canvas.focus(s.id), BUSY_MS);
    },
    activity: (dir, n, tool, session, args) => {
      if (!samePath(dir, ctx.s.workspace)) return;
      const agent = agentOf(session);
      const here = !n || sameDesign(dir, n);
      notice.show(`${agent?.name ?? "An agent"} ${doing(tool, args)}${n ? ` · ${n}` : ""}`, agent?.color ?? "#e08a5f", here ? "Fit" : "Open", () => (here ? canvas.fit() : void files.open(n)), BUSY_MS);
      // A skeleton where the next screen will appear while it is prepared; the screen itself replaces it.
      // Nothing (or an empty design) open: the agent's design opens here on its first save, so its skeleton shows here too.
      if (!here && ctx.s.name && canvas.doc.screens.length) return;
      const next = nextScreen(tool, args, here ? canvas.doc : { screens: [] });
      const color = agent?.color ?? "#e08a5f";
      if (next !== null) canvas.preparing({ text: next ? `${agent?.name ?? "Agent"} is drawing ${next}` : `${agent?.name ?? "Agent"} ${doing(tool, args)}`, color }, BUSY_MS);
      else canvas.preparing(null);
    },
    saved: (dir, n, session, doc) => {
      if (!samePath(dir, ctx.s.workspace)) return;
      files.agentSaved(n);
      const agent = agentOf(session ?? "");
      // Nothing open yet: the design the agent is working on, on the canvas at once,
      // so its next batch finds it open and is shown being built.
      // An empty design open counts as nothing open: there is nothing to lose by following the agent.
      if ((!ctx.s.name || (n !== ctx.s.name && !canvas.doc.screens.length)) && shown()) {
        notice.show(`${agent?.name ?? "An agent"} started "${n}"`, agent?.color ?? "#e08a5f", "Fit", () => canvas.fit());
        return files.followAgent(n, doc ?? null);
      }
      ctx.drawSide();
      notice.show(`${agent?.name ?? "An agent"} changed "${n}"`, agent?.color ?? "#e08a5f", "Open", () => void files.open(n), BUSY_MS);
    },
  });
}
