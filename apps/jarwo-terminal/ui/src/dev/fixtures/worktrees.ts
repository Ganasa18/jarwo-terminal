// Worktrees for the browser preview: one sample session already works in
// one (Review hook relay), new ones can be made, merged or thrown away.
// Nothing touches git; the shapes are those of domains/workspace/worktrees.rs.
import type { Worktree, WorktreeChanges, WorktreePlan, WorktreeSetup } from "@shared/api/types";

export const SAMPLE_WORKTREE = "C:\\Users\\owner\\.jarwo\\worktrees\\my-app\\jarwo-review-relay";

const DIFF = [
  "diff --git a/apps/jarwo-terminal-hook/src/relay/reply.rs b/apps/jarwo-terminal-hook/src/relay/reply.rs",
  "@@ -40,7 +40,9 @@ pub fn reply(id: &str) -> Result<()> {",
  "   let ack = notch.wait(id);",
  "-  if ack.is_none() { return Ok(()); }",
  "+  let ack = timeout(Duration::from_millis(800), ack)",
  "+      .await",
  "+      .unwrap_or(Ack::Terminal);",
  "   reply.send(ack)?;",
].join("\n");

export class SampleWorktrees {
  private setup: WorktreeSetup = { copy: [".env"], command: "pnpm install" };
  private list: Worktree[] = [{ path: SAMPLE_WORKTREE, branch: "jarwo/review-relay", base: "main", files: 3, add: 38, del: 12, setup: "" }];

  constructor(private root: string) {}

  plan = async (root: string): Promise<WorktreePlan> => ({
    root,
    current: "main",
    branches: ["main", "feat/dlmodule", "refactor/batch-io"],
    setup: this.setup,
    folder: `C:\\Users\\owner\\.jarwo\\worktrees\\${root.split(/[\\/]/).pop()}`,
  });

  worktrees = async (root: string): Promise<Worktree[]> => (root === this.root ? this.list.map((w) => ({ ...w })) : []);

  create = async (root: string, branch: string, base: string): Promise<Worktree> => {
    if (this.list.some((w) => w.branch === branch)) throw new Error(`Branch ${branch} sudah ada`);
    const wt: Worktree = { path: `C:\\Users\\owner\\.jarwo\\worktrees\\my-app\\${branch.replace(/[^\w.-]+/g, "-")}`, branch, base: base || "main", files: 0, add: 0, del: 0, setup: this.setup.command ? "running" : "" };
    if (root === this.root) this.list.push(wt);
    // The pretend install finishes after a moment.
    setTimeout(() => (wt.setup = ""), 2500);
    return { ...wt };
  };

  setupSave = async (_root: string, setup: WorktreeSetup): Promise<WorktreeSetup> => (this.setup = setup);

  changes = async (path: string): Promise<WorktreeChanges> => {
    const wt = this.list.find((w) => w.path === path);
    if (!wt) throw new Error("Bukan worktree dari Jarwo");
    return {
      branch: wt.branch,
      base: wt.base,
      commits: wt.files ? 2 : 0,
      files: wt.files
        ? [
            { path: "apps/jarwo-terminal-hook/src/relay/reply.rs", status: "M", add: 21, del: 9 },
            { path: "apps/jarwo-terminal-hook/src/relay/normalize.rs", status: "M", add: 6, del: 3 },
            { path: "apps/jarwo-terminal-hook/src/relay/tests.rs", status: "A", add: 11, del: 0 },
          ]
        : [],
    };
  };

  diff = async (_path: string, file: string): Promise<string> => (file.endsWith("reply.rs") ? DIFF : `+// ${file}\n+fn timeout_is_terminal() {}`);

  merge = async (path: string): Promise<string> => {
    const wt = this.drop(path);
    return `${wt.branch} digabung ke ${wt.base}`;
  };

  pullRequest = async (path: string): Promise<string> => {
    this.list.find((w) => w.path === path);
    return "https://github.com/owner/my-app/pull/42";
  };

  remove = async (path: string): Promise<void> => void this.drop(path);

  /** The branch of a worktree folder, for a session started there. */
  branchOf = (path: string): string | undefined => this.list.find((w) => w.path === path)?.branch;

  private drop(path: string): Worktree {
    const wt = this.list.find((w) => w.path === path);
    if (!wt) throw new Error("Bukan worktree dari Jarwo");
    this.list = this.list.filter((w) => w !== wt);
    return wt;
  }
}
