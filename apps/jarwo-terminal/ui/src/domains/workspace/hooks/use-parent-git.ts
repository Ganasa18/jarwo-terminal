// The Git pane of a parent folder, "Semua": every repo's changes, the files
// chosen in each, and one message committed in every repo that has some (and
// pushed, when asked). No DOM.
import type { Store } from "@app/state/store";
import type { GitStatus, Repo } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState } from "@shared/state";
import { messageFrom } from "../model/git-graph";
import { samePath } from "../model/worktree";

export interface ParentGitView {
  status: Record<string, GitStatus | null>;
  error: Record<string, string>;
  /** "repoPath\nfile" left out of the commit. */
  skipped: Set<string>;
  folded: Set<string>;
  message: string;
  busy: string;
}

const key = (repo: string, file: string) => `${repo}\n${file}`;

export function useParentGit(store: Store, folder: string, repos: Repo[], notify: (text: string) => void) {
  const backend = store.backend;
  const state = createState<ParentGitView>({ status: {}, error: {}, skipped: new Set(), folded: new Set(), message: "", busy: "" });
  const v = state.value;

  async function refresh(): Promise<void> {
    await Promise.all(repos.map(async (r) => {
      try {
        v.status[r.path] = await backend.gitStatus(r.path);
        v.error[r.path] = "";
      } catch (e) {
        v.status[r.path] = null;
        v.error[r.path] = errorMessage(e);
      }
    }));
    state.notify();
  }

  /** Each repo's chosen files (repos with none left out). */
  const chosen = () => repos.map((r) => ({ repo: r, files: (v.status[r.path]?.files ?? []).map((f) => f.path).filter((f) => !v.skipped.has(key(r.path, f))) })).filter((x) => x.files.length);

  const api = {
    state,
    refresh,
    chosen,
    isSkipped: (repo: string, file: string) => v.skipped.has(key(repo, file)),
    toggleFile(repo: string, file: string) {
      state.update((s) => (s.skipped.has(key(repo, file)) ? s.skipped.delete(key(repo, file)) : s.skipped.add(key(repo, file))));
    },
    /** All of a repo's files in, or all out. */
    toggleRepo(repo: string) {
      const files = (v.status[repo]?.files ?? []).map((f) => key(repo, f.path));
      const allIn = files.every((k) => !v.skipped.has(k));
      state.update((s) => files.forEach((k) => (allIn ? s.skipped.add(k) : s.skipped.delete(k))));
    },
    fold(repo: string) {
      state.update((s) => (s.folded.has(repo) ? s.folded.delete(repo) : s.folded.add(repo)));
    },
    setMessage: (message: string) => state.set({ message }),
    async writeFromAgent(): Promise<void> {
      const session = [...store.state.sessions].filter((s) => samePath(s.cwd, folder)).sort((a, b) => b.last_ms - a.last_ms)[0];
      const t = session ? await backend.transcript(session.id, "").catch(() => null) : null;
      const text = messageFrom([...(t?.items ?? [])].reverse().find((i) => i.k === "agent")?.text ?? "");
      if (text) state.set({ message: text });
      else notify("Belum ada jawaban agen di folder ini.");
    },
    /** One commit in every repo with chosen files, the same message; pushed too when asked. */
    async commit(push: boolean): Promise<void> {
      const work = chosen();
      if (!work.length || !v.message.trim() || v.busy) return;
      state.set({ busy: push ? "Commit & push…" : "Commit…" });
      const done: string[] = [];
      const failed: string[] = [];
      for (const { repo, files } of work) {
        try {
          await backend.gitCommit(repo.path, files, v.message);
          if (push) await backend.gitPush(repo.path);
          done.push(repo.name);
        } catch (e) {
          failed.push(`${repo.name}: ${errorMessage(e)}`);
        }
      }
      state.set({ busy: "", ...(failed.length ? {} : { message: "" }), skipped: new Set() });
      if (done.length) notify(`${push ? "Di-commit dan di-push" : "Di-commit"} di ${done.join(", ")}`);
      for (const f of failed) notify(f);
      await refresh();
    },
  };
  return api;
}

export type ParentGitHook = ReturnType<typeof useParentGit>;
