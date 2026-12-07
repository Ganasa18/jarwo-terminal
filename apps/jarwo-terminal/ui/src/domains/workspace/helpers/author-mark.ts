// Who wrote a commit (the Git pane, the editor's blame): the agent's badge when an agent did (its name or its
// Co-authored-by line says so), else the author's initial.
import type { Store } from "@app/state/store";
import { agentOf } from "../model/git-graph";
import type { GitCommit } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";

export function authorMark(store: Store, c: Pick<GitCommit, "author" | "email" | "coauthors">): HTMLElement {
  const agent = store.agent(agentOf(c));
  if (agent) return badge(agent, true);
  return el("span", "gitp-avatar no-i18n", (c.author.trim()[0] ?? "?").toUpperCase());
}
