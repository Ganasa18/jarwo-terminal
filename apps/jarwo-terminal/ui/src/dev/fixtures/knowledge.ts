// Pengetahuan produk in the sample backend: my-app and jarwo-mobile linked as
// one product, two proposals waiting and a few shared notes. In memory only.
import type { KnowledgeNote, KnowledgeRepo, KnowledgeSearch, KnowledgeView, LinkedRepo, NoteAction, NoteDraft, UnlinkNotes } from "@shared/api/knowledge-types";

const MY_APP = "D:\\Dev\\my-app";
const MOBILE = "D:\\Dev\\jarwo-mobile";
const ACME = "D:\\Dev\\acme";
const MIN = 60_000;

const repo = (path: string, name: string, role: string, files: number, ago: number, more: Partial<KnowledgeRepo> = {}): KnowledgeRepo => ({
  path, name, role, read: true, shared: true, propose: true, paused: false, exclude: [], missing: false, files, indexed_ms: Date.now() - ago * MIN, indexing: false, pending: 0, error: "", ...more,
});

const note = (id: string, kind: KnowledgeNote["kind"], title: string, body: string, repoPath: string, file: string, more: Partial<KnowledgeNote> = {}): KnowledgeNote => ({
  id, kind, title, body, repo: repoPath, repo_name: repoPath ? repoPath.split("\\").pop()! : "", file, card: "", status: "active", stale: false, by: "", edited: false, created_ms: Date.now() - 3 * 60 * MIN, last_read: null, reads_today: 0, ...more,
});

export class SampleKnowledge {
  private linked = true;
  private enabled = true;
  private repos: KnowledgeRepo[] = [
    repo(MY_APP, "my-app", "pc", 1240, 2),
    repo(MOBILE, "jarwo-mobile", "mobile", 386, 60, { exclude: ["build/", ".dart_tool/", "*.g.dart"] }),
  ];
  private notes: KnowledgeNote[] = [
    note("n1", "contract", "tool_output paging for the phone", "The phone asks tool_output with session_id, row, part and offset. Reply: text (max 8 KiB), offset, bytes, partial, next_offset, next_match.", MY_APP, "docs/mobile/tool-output.md", {
      by: "claude",
      stale: true, last_read: { agent: "codex", repo: MOBILE, ms: Date.now() - 20 * MIN }, reads_today: 2,
    }),
    note("n2", "contract", "QA tests from phone chat (qa_chat_v1)", "Runs are pushed as qa_changed; video comes in 384 KiB chunks, at most 128 MB.", MY_APP, "docs/mobile/qa-chat.md", { by: "codex" }),
    note("n3", "rule", "Every UI text has an English entry", "Indonesian is the source; add the English line in shared/i18n/en.", "", ""),
    note("n4", "decision", "One error frame for every phone request", "{type:\"error\", request_id, message} for all WebSocket failures.", MY_APP, "src/routes/ws/mod.rs", { card: "ISS-007", by: "claude" }),
    note("n5", "decision", "Pull to refresh reloads sessions only", "The phone keeps its drafts when the list reloads.", MOBILE, "lib/sessions/list.dart", { card: "ISS-012", by: "gemini" }),
  ];
  private proposals: KnowledgeNote[] = [
    note("p1", "contract", "tool_output has a next_match field", "next_match: the byte offset of the next find hit, or null.", MY_APP, "docs/mobile/tool-output.md", { status: "proposed", card: "ISS-021", by: "claude" }),
    note("p2", "decision", "QA video is sent in 384 KiB chunks", "qa_media streams the MP4 in 384 KiB chunks; the phone joins them.", MY_APP, "", { status: "proposed", card: "ISS-018", by: "codex" }),
  ];

  open = async (root: string): Promise<KnowledgeView> => {
    const inProduct = this.linked && this.repos.some((r) => r.path === root);
    const candidates = [
      { path: MY_APP, name: "my-app" },
      { path: MOBILE, name: "jarwo-mobile" },
      ...["web", "api", "mobile"].map((n) => ({ path: `${ACME}\\${n}`, name: n })),
    ].map((c) => ({ ...c, product: this.linked && this.repos.some((r) => r.path === c.path) ? "my-app" : "" }));
    return structuredClone({
      product: inProduct ? { id: "p-sample", name: "my-app", enabled: this.enabled, repos: this.repos, proposals: this.proposals, notes: this.notes } : null,
      candidates,
    });
  };

  link = async (root: string, picks: { path: string; role: string }[]): Promise<KnowledgeView> => {
    if (!this.linked) this.repos = [];
    this.linked = true;
    for (const p of picks) {
      const had = this.repos.find((r) => r.path === p.path);
      if (had) had.role = p.role;
      else this.repos.push(repo(p.path, p.path.split("\\").pop()!, p.role, 0, 0, { indexing: true, pending: 120, indexed_ms: 0 }));
    }
    return this.open(root);
  };

  repoSave = async (root: string, saved: LinkedRepo): Promise<KnowledgeView> => {
    const r = this.repos.find((x) => x.path === saved.path);
    if (!r) throw new Error("repo tidak ditemukan");
    Object.assign(r, { role: saved.role, read: saved.read, shared: saved.shared, propose: saved.propose, paused: saved.paused, exclude: saved.exclude });
    return this.open(root);
  };

  unlink = async (root: string, path: string, notes: UnlinkNotes): Promise<KnowledgeView> => {
    this.repos = this.repos.filter((r) => r.path !== path);
    if (notes === "delete") this.notes = this.notes.filter((n) => n.repo !== path);
    if (notes === "archive") for (const n of this.notes) if (n.repo === path && n.status === "active") n.status = "archived";
    if (!this.repos.length) this.linked = false;
    return this.open(root === path && this.repos[0] ? this.repos[0].path : root);
  };

  setEnabled = async (root: string, on: boolean): Promise<KnowledgeView> => {
    this.enabled = on;
    return this.open(root);
  };

  noteAction = async (root: string, id: string, action: NoteAction): Promise<KnowledgeView> => {
    const proposal = this.proposals.find((n) => n.id === id);
    if (proposal && action === "keep") this.notes.unshift({ ...proposal, status: "active" });
    if (proposal) this.proposals = this.proposals.filter((n) => n.id !== id);
    const n = this.notes.find((x) => x.id === id);
    if (n && action === "forget") n.status = "forgotten";
    if (n && action === "restore") n.status = "active";
    if (n && (action === "refresh" || action === "accept")) n.stale = false;
    return this.open(root);
  };

  write = async (root: string, id: string, d: NoteDraft): Promise<KnowledgeView> => {
    if (!d.title.trim() || !d.body.trim()) throw new Error("Judul wajib, paling banyak 200 karakter.");
    const fields = { kind: d.kind, title: d.title.trim(), body: d.body.trim(), repo: d.repo, repo_name: d.repo ? d.repo.split("\\").pop()! : "", file: d.file.trim(), stale: false };
    const proposal = this.proposals.find((n) => n.id === id);
    if (proposal) {
      this.proposals = this.proposals.filter((n) => n.id !== id);
      this.notes.unshift({ ...proposal, ...fields, status: "active", edited: true });
    } else if (id) {
      const n = this.notes.find((x) => x.id === id);
      if (n) Object.assign(n, fields, { edited: n.by !== "" });
    } else {
      this.notes.unshift(note(`n${Date.now()}`, d.kind, fields.title, fields.body, d.repo, fields.file, { created_ms: Date.now() }));
    }
    return this.open(root);
  };

  reindex = async (root: string, path: string): Promise<KnowledgeView> => {
    const r = this.repos.find((x) => x.path === path);
    if (r) Object.assign(r, { indexing: true, pending: r.files, indexed_ms: 0 });
    return this.open(root);
  };

  search = async (_root: string, query: string, kind: string): Promise<KnowledgeSearch> => {
    const terms = query.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter((t) => t.length > 1);
    const hit = (text: string) => terms.every((t) => text.toLowerCase().includes(t));
    const notes = this.notes.filter((n) => (!kind || n.kind === kind) && hit(`${n.title} ${n.body} ${n.file}`));
    const files = (!kind || kind === "file") && terms.some((t) => "tool_output".includes(t))
      ? [{ repo: MOBILE, repo_name: "jarwo-mobile", file: "lib/remote/tool_output.dart", lines: [[12, "Future<ToolOutput> toolOutput(String session, int row) async {"], [31, "// tool_output: next_offset pages the text"]] as [number, string][], count: 3 }]
      : [];
    return structuredClone({ notes, files });
  };
}
