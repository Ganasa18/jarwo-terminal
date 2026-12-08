// A Git pane's state and actions (components/git-pane): the folder's status,
// the files chosen for a commit and its message, the history and the commit
// picked in it, and the pull request being written. No DOM; the pane draws
// it and passes `notify` (a toast).
import type { Store } from "@app/state/store";
import type { GitCommit, GitCommitDetail, GitPr, GitPrInfo, GitStatus } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState, latest } from "@shared/state";
import { branchFrom, messageFrom, prBody } from "../model/git-graph";
import { gitTabName } from "../model/git-tab";
import { samePath } from "../model/worktree";
import { rememberPr } from "./use-pr-marks";

export type GitTabName = "changes" | "history" | "pr";

/** Commits asked for at a time. */
const PAGE = 200;

export interface GitView {
  tab: GitTabName;
  status: GitStatus | null;
  error: string;
  /** What runs now ("Commit…"), or "". */
  busy: string;
  /** Files left out of the next commit. */
  skipped: Set<string>;
  file: string;
  diff: string;
  message: string;
  /** On the default branch: the branch the commit goes to ("" = commit there). */
  newBranch: string;
  commits: GitCommit[];
  more: boolean;
  allBranches: boolean;
  query: string;
  hash: string;
  detail: GitCommitDetail | null;
  detailFile: string;
  detailDiff: string;
  branches: string[];
  pr: GitPrInfo | null;
  prBase: string;
  prTitle: string;
  prBody: string;
  draft: boolean;
  created: GitPr | null;
}

export function useGit(store: Store, folder: string, notify: (text: string) => void) {
  const backend = store.backend;
  const state = createState<GitView>({
    tab: "changes", status: null, error: "", busy: "", skipped: new Set(), file: "", diff: "", message: "", newBranch: "",
    commits: [], more: false, allBranches: true, query: "", hash: "", detail: null, detailFile: "", detailDiff: "",
    branches: [], pr: null, prBase: "", prTitle: "", prBody: "", draft: false, created: null,
  });
  const v = state.value;
  const diffs = latest();
  const details = latest();

  /** Runs a change; the error is shown, then everything is read again. */
  async function run(label: string, work: () => Promise<string | void>): Promise<boolean> {
    if (v.busy) return false;
    state.set({ busy: label });
    try {
      const done = await work();
      if (done) notify(done);
      return true;
    } catch (e) {
      notify(errorMessage(e));
      return false;
    } finally {
      state.set({ busy: "" });
      await refresh();
    }
  }

  async function refresh(): Promise<void> {
    try {
      const status = await backend.gitStatus(folder);
      const known = new Set(status.files.map((f) => f.path));
      for (const f of [...v.skipped]) if (!known.has(f)) v.skipped.delete(f);
      const file = known.has(v.file) ? v.file : status.files[0]?.path ?? "";
      const moved = JSON.stringify(status) !== JSON.stringify(v.status);
      state.set({ status, error: "", file });
      if (moved || file !== v.file || !v.diff) void loadDiff();
      if (v.tab === "history" && moved) void loadHistory(true);
      if (v.tab === "pr" && moved && !v.created) void loadPr();
      if (!v.newBranch && status.branch && status.branch === status.base) state.set({ newBranch: branchFrom(firstLine(v.message)) });
    } catch (e) {
      state.set({ error: errorMessage(e), status: null });
    }
  }

  async function loadDiff(): Promise<void> {
    const ticket = diffs.next();
    const diff = v.file ? await backend.gitDiff(folder, v.file, true).catch((e) => `! ${errorMessage(e)}`) : "";
    if (diffs.is(ticket)) state.set({ diff });
  }

  async function loadHistory(reset: boolean): Promise<void> {
    const skip = reset ? 0 : v.commits.length;
    const page = await backend.gitLog(folder, v.allBranches, skip, PAGE).catch((e) => (state.set({ error: errorMessage(e) }), [] as GitCommit[]));
    const commits = reset ? page : [...v.commits, ...page];
    state.set({ commits, more: page.length === PAGE });
    if (!v.hash || !commits.some((c) => c.hash === v.hash)) void pick(commits[0]?.hash ?? "");
  }

  async function pick(hash: string): Promise<void> {
    const ticket = details.next();
    state.set({ hash, detail: null, detailFile: "", detailDiff: "" });
    if (!hash) return;
    const detail = await backend.gitShow(folder, hash).catch(() => null);
    if (details.is(ticket)) state.set({ detail });
  }

  async function loadPr(): Promise<void> {
    try {
      const [pr, branches] = await Promise.all([backend.gitPrInfo(folder, v.prBase), v.branches.length ? Promise.resolve(v.branches) : backend.gitBranches(folder)]);
      const prBase = v.prBase || pr.base;
      rememberPr(workspaceName(), pr.branch, pr.open);
      state.set({ pr, branches, prBase, prTitle: v.prTitle || pr.commits[0]?.subject || "", prBody: v.prBody || prBody([...pr.commits].reverse(), "") });
    } catch (e) {
      state.set({ pr: null, error: errorMessage(e) });
    }
  }

  /** The newest answer of the agent working in this folder ("" when none). */
  async function agentSummary(): Promise<string> {
    const session = [...store.state.sessions].filter((s) => samePath(s.cwd, folder) || samePath(s.cwd, v.status?.root ?? "")).sort((a, b) => b.last_ms - a.last_ms)[0];
    if (!session) return "";
    const t = await backend.transcript(session.id, "").catch(() => null);
    return [...(t?.items ?? [])].reverse().find((i) => i.k === "agent")?.text ?? "";
  }

  const workspaceName = () => gitTabName(folder, store.state.workspaces);
  const chosen = () => (v.status?.files ?? []).map((f) => f.path).filter((p) => !v.skipped.has(p));
  const onBase = () => !!v.status?.branch && v.status.branch === v.status.base;

  const api = {
    state,
    refresh,
    setTab(tab: GitTabName) {
      state.set({ tab });
      if (tab === "history" && !v.commits.length) void loadHistory(true);
      if (tab === "pr" && !v.pr) void loadPr();
    },
    toggleFile(path: string) {
      state.update((s) => (s.skipped.has(path) ? s.skipped.delete(path) : s.skipped.add(path)));
    },
    toggleAll() {
      const files = v.status?.files ?? [];
      state.update((s) => {
        s.skipped = s.skipped.size ? new Set() : new Set(files.map((f) => f.path));
      });
    },
    pickFile(file: string) {
      state.set({ file, diff: "" });
      void loadDiff();
    },
    setMessage(message: string) {
      const guessed = branchFrom(firstLine(v.message));
      state.set({ message, ...(onBase() && (!v.newBranch || v.newBranch === guessed) ? { newBranch: branchFrom(firstLine(message)) } : {}) });
    },
    setNewBranch: (newBranch: string) => state.set({ newBranch }),
    async writeFromAgent(): Promise<void> {
      const text = messageFrom(await agentSummary());
      if (text) api.setMessage(text);
      else notify("Belum ada jawaban agen di folder ini.");
    },
    /** Commits the chosen files; then pushes, or opens the Pull request tab. */
    async commit(then: "" | "push" | "pr", onNewBranch = onBase() && !!v.newBranch.trim()): Promise<void> {
      const files = chosen();
      const branch = onNewBranch ? v.newBranch.trim() : "";
      const ok = await run("Commit…", async () => {
        const head = await backend.gitCommit(folder, files, v.message, branch);
        if (then === "push") await backend.gitPush(folder);
        return `${then === "push" ? "Di-commit dan di-push" : "Di-commit"}: ${head}`;
      });
      if (!ok) return;
      state.set({ message: "", newBranch: "", skipped: new Set() });
      if (v.tab === "history" || v.commits.length) void loadHistory(true);
      if (then === "pr") {
        state.set({ pr: null, prTitle: "", prBody: "", created: null });
        api.setTab("pr");
      }
    },
    push: () => run("Push…", async () => `Di-push: ${await backend.gitPush(folder)}`),
    pull: () => run("Pull…", async () => `Ditarik: ${await backend.gitPull(folder)}`),
    async switchBranch(branch: string): Promise<void> {
      const ok = await run("Pindah branch…", async () => {
        await backend.gitSwitch(folder, branch);
        return `Pindah ke ${branch}`;
      });
      if (ok) state.set({ pr: null, created: null, prTitle: "", prBody: "", prBase: "", commits: [] });
      if (ok && v.tab !== "changes") api.setTab(v.tab);
    },
    async loadBranches(): Promise<string[]> {
      const branches = await backend.gitBranches(folder).catch(() => [] as string[]);
      state.set({ branches });
      return branches;
    },
    loadMore: () => loadHistory(false),
    setAllBranches(allBranches: boolean) {
      state.set({ allBranches });
      void loadHistory(true);
    },
    setQuery: (query: string) => state.set({ query }),
    pick,
    async pickDetailFile(file: string): Promise<void> {
      state.set({ detailFile: file, detailDiff: "" });
      const detailDiff = await backend.gitCommitDiff(folder, v.hash, file, true).catch((e) => `! ${errorMessage(e)}`);
      if (v.detailFile === file) state.set({ detailDiff });
    },
    cherryPick: (hash: string) => run("Cherry-pick…", async () => `Diambil: ${await backend.gitCherryPick(folder, hash)}`).then(async (ok) => {
      if (ok) await loadHistory(true);
    }),
    revert: (hash: string) => run("Revert…", async () => `Dibalik: ${await backend.gitRevert(folder, hash)}`).then(async (ok) => {
      if (ok) await loadHistory(true);
    }),
    branchFrom: (hash: string, name: string) => run("Membuat branch…", async () => {
      await backend.gitBranchFrom(folder, hash, name);
      return `Branch ${name} dibuat dan dipakai`;
    }).then(async (ok) => {
      if (ok) await loadHistory(true);
    }),
    setPrBase(prBase: string) {
      state.set({ prBase });
      void loadPr();
    },
    setPr: (patch: Partial<Pick<GitView, "prTitle" | "prBody" | "draft">>) => state.set(patch),
    async prFromAgent(): Promise<void> {
      const summary = await agentSummary();
      if (!summary) notify("Belum ada jawaban agen di folder ini.");
      state.set({ prBody: prBody([...(v.pr?.commits ?? [])].reverse(), summary.slice(0, 1500)) });
    },
    async createPr(): Promise<void> {
      let created: GitPr | null = null;
      const ok = await run("Push lalu membuat pull request…", async () => {
        created = await backend.gitPrCreate(folder, v.prBase, v.prTitle, v.prBody, v.draft);
      });
      if (ok && created) {
        state.set({ created });
        rememberPr(workspaceName(), v.pr?.branch ?? v.status?.branch ?? "", created);
      }
    },
    openPr: () => void backend.gitPrOpen(folder).catch((e) => notify(errorMessage(e))),
    reloadPr: () => loadPr(),
  };
  return api;
}

export type GitHook = ReturnType<typeof useGit>;

function firstLine(text: string): string {
  return text.trim().split("\n")[0] ?? "";
}
