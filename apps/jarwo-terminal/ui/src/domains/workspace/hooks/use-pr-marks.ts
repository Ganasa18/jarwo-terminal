// The pull requests a branch has open, remembered per workspace and branch
// so the sidebar can mark a session's card "PR #42" (the Git pane learns
// them from gh). Kept in localStorage; a change is told with the
// "jarwo-prs" window event. No DOM.
import type { GitPr } from "@shared/api/types";

const KEY = "jarwo.git.prs";
export const PRS_CHANGED = "jarwo-prs";

type Marks = Record<string, { number: number; url: string }>;

function read(): Marks {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

const key = (workspace: string, branch: string) => `${workspace}\n${branch}`;

/** An open PR for the branch, or none (merged, closed, never made). */
export function rememberPr(workspace: string, branch: string, pr: GitPr | null): void {
  if (!workspace || !branch) return;
  const marks = read();
  const was = JSON.stringify(marks[key(workspace, branch)] ?? null);
  if (pr && pr.state === "OPEN") marks[key(workspace, branch)] = { number: pr.number, url: pr.url };
  else delete marks[key(workspace, branch)];
  if (JSON.stringify(marks[key(workspace, branch)] ?? null) === was) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(marks));
  } catch {
    // Only the mark is lost.
  }
  window.dispatchEvent(new CustomEvent(PRS_CHANGED));
}

export function prOf(workspace: string, branch: string): { number: number; url: string } | undefined {
  return read()[key(workspace, branch)];
}
