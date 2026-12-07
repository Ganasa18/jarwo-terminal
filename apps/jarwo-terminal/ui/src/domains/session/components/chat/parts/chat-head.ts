// Over the conversation in a session pane: who, where, what it is doing,
// and the Aktivitas toggle with how much is in it.
import type { Store } from "@app/state/store";
import type { Session, SessionState, Workspace } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon } from "@shared/ui/atoms/icon/icon";

export const BRANCH_ICON = "M6 3v12|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9";
export const SIDE_ICON = "M4 4h16v16H4z|M15 4v16";
const STATE: Record<SessionState, [string, string]> = { busy: ["bekerja", "busy"], ask: ["minta izin", "ask"], idle: ["menunggu input", "idle"], done: ["selesai", "done"] };

/** Workspace · branch, as the chips and the header show it: "my-app · feat/x";
 *  in a parent folder "acme · 3 repo" (all of them) or "acme/web · feat/x". */
export function whereText(session: Session | undefined, workspaces: Workspace[] = []): string {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const cwd = norm(session?.cwd ?? "");
  for (const ws of workspaces.filter((w) => w.repos?.length)) {
    if (cwd === norm(ws.path)) return `${ws.name} · ${ws.repos!.length} repo`;
    const repo = ws.repos!.find((r) => cwd === norm(r.path) || cwd.startsWith(`${norm(r.path)}/`));
    if (repo) return [`${ws.name}/${repo.name}`, session?.branch].filter(Boolean).join(" · ");
  }
  return [session?.workspace, session?.branch].filter(Boolean).join(" · ");
}

export function drawHead(head: HTMLElement, store: Store, session: Session | undefined, activity: HTMLElement): void {
  const agent = store.agent(session?.agent ?? "");
  const where = el("span", "where no-i18n");
  where.append(icon(BRANCH_ICON), el("span", "", whereText(session, store.state.workspaces)));
  const [label, tone] = session?.alive ? STATE[session.state] : ["berakhir", "done"];
  const pill = el("span", `state ${tone}`);
  pill.append(el("i"), el("span", "", label));
  head.replaceChildren(badge(agent, true), el("b", "no-i18n", session?.title ?? ""), where, pill, el("span", "fill"), activity);
}
