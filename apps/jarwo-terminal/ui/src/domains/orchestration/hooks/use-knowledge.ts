// Pengetahuan produk: the product the workspace is in, its repos and shared
// notes, the search, and the dialogs (link repos, a repo's settings, unlink,
// a note the owner writes or an agent's proposal the owner edits). No DOM: parts/knowledge-*.ts draw what this holds.
import type { Store } from "@app/state/store";
import type { KnowledgeKind, KnowledgeSearch, KnowledgeView, LinkedRepo, NoteAction, NoteDraft, UnlinkNotes } from "@shared/api/knowledge-types";
import { errorMessage } from "@shared/helpers/error";
import { createState, latest } from "@shared/state";

export const ROLES = ["pc", "mobile", "backend", "frontend", "web", "library", "other"] as const;

export type KnowledgeDialog =
  | { kind: "link"; picks: Record<string, string> }
  | { kind: "repo"; draft: LinkedRepo; adding: string }
  | { kind: "unlink"; path: string; name: string; notes: UnlinkNotes }
  /** `id` "" writes a new note; otherwise the note (or proposal) it changes. */
  | { kind: "note"; id: string; by: string; from: string; draft: NoteDraft };

export interface KnowledgeState {
  root: string;
  view: KnowledgeView | null;
  error: string;
  busy: boolean;
  query: string;
  kind: KnowledgeKind | "";
  found: KnowledgeSearch | null;
  /** Notes shown in full. */
  open: string[];
  dialog: KnowledgeDialog | null;
}

const SEARCH_AFTER = 250;
const POLL = 1500;

export function useKnowledge(store: Store) {
  const backend = store.backend;
  const state = createState<KnowledgeState>({ root: "", view: null, error: "", busy: false, query: "", kind: "", found: null, open: [], dialog: null });
  const s = state.value;
  const loads = latest();
  const searches = latest();
  let searchTimer = 0;
  let pollTimer = 0;

  function poll(): void {
    window.clearTimeout(pollTimer);
    if (s.view?.product?.repos.some((r) => r.indexing)) pollTimer = window.setTimeout(() => void load(s.root, true), POLL);
  }

  async function load(root: string, quiet = false): Promise<void> {
    const ticket = loads.next();
    if (!quiet) state.set({ root, view: root === s.root ? s.view : null, error: "" });
    if (!root) return;
    try {
      const view = await backend.knowledgeOpen(root);
      if (loads.is(ticket) && root === s.root) state.set({ view });
      poll();
    } catch (e) {
      if (loads.is(ticket)) state.set({ error: errorMessage(e) });
    }
  }

  /** Run a change; the backend answers with the page as it is after it. */
  async function act(run: () => Promise<KnowledgeView>, close = false): Promise<void> {
    state.set({ busy: true, error: "" });
    try {
      const view = await run();
      state.set({ view, busy: false, ...(close ? { dialog: null } : {}) });
      poll();
      if (s.query.trim()) void search();
    } catch (e) {
      state.set({ busy: false, error: errorMessage(e) });
    }
  }

  async function search(): Promise<void> {
    const ticket = searches.next();
    if (!s.query.trim()) return state.set({ found: null });
    try {
      const found = await backend.knowledgeSearch(s.root, s.query, s.kind);
      if (searches.is(ticket)) state.set({ found });
    } catch (e) {
      if (searches.is(ticket)) state.set({ error: errorMessage(e) });
    }
  }

  const dialog = <K extends KnowledgeDialog["kind"]>(kind: K) => (s.dialog?.kind === kind ? (s.dialog as Extract<KnowledgeDialog, { kind: K }>) : null);

  return {
    state,
    load,
    setQuery(query: string) {
      state.set({ query });
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => void search(), SEARCH_AFTER);
    },
    setKind(kind: KnowledgeKind | "") {
      state.set({ kind });
      if (s.query.trim()) void search();
    },
    toggleNote(id: string) {
      state.set({ open: s.open.includes(id) ? s.open.filter((x) => x !== id) : [...s.open, id] });
    },
    note: (id: string, action: NoteAction) => act(() => backend.knowledgeNote(s.root, id, action)),
    setEnabled: (on: boolean) => act(() => backend.knowledgeEnabled(s.root, on)),
    reindex: (path: string) => act(() => backend.knowledgeReindex(s.root, path)),
    close() {
      state.set({ dialog: null, error: "" });
    },
    openLink() {
      const picks: Record<string, string> = {};
      for (const r of s.view?.product?.repos ?? []) picks[r.path] = r.role;
      if (!s.view?.product) picks[s.root] = "";
      state.set({ dialog: { kind: "link", picks }, error: "" });
    },
    togglePick(path: string) {
      const d = dialog("link");
      if (!d) return;
      const picks = { ...d.picks };
      if (path in picks) delete picks[path];
      else picks[path] = "";
      state.set({ dialog: { ...d, picks } });
    },
    setRole(path: string, role: string) {
      const d = dialog("link");
      if (d) state.set({ dialog: { ...d, picks: { ...d.picks, [path]: role } } });
    },
    confirmLink() {
      const d = dialog("link");
      if (!d) return;
      return act(() => backend.knowledgeLink(s.root, Object.entries(d.picks).map(([path, role]) => ({ path, role }))), true);
    },
    openRepo(path: string) {
      const r = s.view?.product?.repos.find((x) => x.path === path);
      if (!r) return;
      const draft: LinkedRepo = { path: r.path, name: r.name, role: r.role, read: r.read, shared: r.shared, propose: r.propose, paused: r.paused, exclude: [...r.exclude] };
      state.set({ dialog: { kind: "repo", draft, adding: "" }, error: "" });
    },
    patchRepo(patch: Partial<LinkedRepo>) {
      const d = dialog("repo");
      if (d) state.set({ dialog: { ...d, draft: { ...d.draft, ...patch } } });
    },
    setAdding(adding: string) {
      const d = dialog("repo");
      if (d) state.value.dialog = { ...d, adding };
    },
    addExclude() {
      const d = dialog("repo");
      const text = d?.adding.trim();
      if (!d || !text || d.draft.exclude.includes(text)) return;
      state.set({ dialog: { ...d, adding: "", draft: { ...d.draft, exclude: [...d.draft.exclude, text] } } });
    },
    removeExclude(pattern: string) {
      const d = dialog("repo");
      if (d) state.set({ dialog: { ...d, draft: { ...d.draft, exclude: d.draft.exclude.filter((p) => p !== pattern) } } });
    },
    saveRepo() {
      const d = dialog("repo");
      if (d) return act(() => backend.knowledgeRepoSave(s.root, d.draft), true);
    },
    openUnlink() {
      const d = dialog("repo");
      if (d) state.set({ dialog: { kind: "unlink", path: d.draft.path, name: d.draft.name, notes: "archive" } });
    },
    setUnlinkNotes(notes: UnlinkNotes) {
      const d = dialog("unlink");
      if (d) state.set({ dialog: { ...d, notes } });
    },
    openWrite() {
      state.set({ dialog: { kind: "note", id: "", by: "", from: "", draft: { kind: "rule", title: "", body: "", repo: "", file: "" } }, error: "" });
    },
    openEdit(id: string) {
      const p = s.view?.product;
      const n = [...(p?.proposals ?? []), ...(p?.notes ?? [])].find((x) => x.id === id);
      if (!n) return;
      const from = [n.repo_name, n.card].filter(Boolean).join(" · ");
      state.set({ dialog: { kind: "note", id, by: n.by, from, draft: { kind: n.kind, title: n.title, body: n.body, repo: n.repo, file: n.file } }, error: "" });
    },
    /** Typing changes the draft without a redraw; choices redraw. */
    patchNote(patch: Partial<NoteDraft>, redraw = false) {
      const d = dialog("note");
      if (!d) return;
      const next = { ...d, draft: { ...d.draft, ...patch } };
      if (redraw) state.set({ dialog: next });
      else state.value.dialog = next;
    },
    saveNote() {
      const d = dialog("note");
      if (d) return act(() => backend.knowledgeWrite(s.root, d.id, d.draft), true);
    },
    confirmUnlink() {
      const d = dialog("unlink");
      if (d) return act(() => backend.knowledgeUnlink(s.root, d.path, d.notes), true);
    },
  };
}

export type KnowledgeHook = ReturnType<typeof useKnowledge>;
