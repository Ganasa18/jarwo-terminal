// Git for the browser preview: the sample workspace on feat/dlmodule with
// five changed files, a history with a merged side branch, and a pull
// request that can be made. Nothing touches git; the shapes are those of
// domains/workspace/git (Rust).
import type { GitBlame, GitCommit, GitCommitDetail, GitPr, GitPrInfo, GitStatus, WorktreeFile } from "@shared/api/types";

const HOUR = 3600;
const now = () => Math.floor(Date.now() / 1000);
const CLAUDE = "Claude <noreply@anthropic.com>";

const FILES: WorktreeFile[] = [
  { path: "apps/band-tool/src/backup.rs", status: "M", add: 24, del: 3 },
  { path: "apps/band-tool/src/manifest.rs", status: "M", add: 7, del: 2 },
  { path: "apps/band-tool/src/backup/checksum.rs", status: "A", add: 5, del: 0 },
  { path: "apps/band-tool/tests/backup_test.rs", status: "M", add: 2, del: 4 },
  { path: "scratch/out.log", status: "A", add: 140, del: 0 },
];

const DIFF = [
  "@@ -31,9 +31,14 @@ pub fn save(entry: &Entry)",
  "     let dir = root.join(\"backup\");",
  "-    let name = entry.name.clone();",
  "+    let stamp = Local::now().format(\"%Y%m%d\");",
  "+    let name = format!(\"{}-{stamp}\", entry.name);",
  "     fs::create_dir_all(&dir)?;",
  "+    let sum = checksum::md5(&entry.bytes);",
  "     fs::write(dir.join(&name), &entry.bytes)?;",
  "+    manifest.add(&name, &sum);",
  "     Ok(name)",
].join("\n");

function c(hash: string, parents: string[], author: string, hoursAgo: number, subject: string, refs: string[] = [], coauthors = ""): GitCommit {
  return { hash: hash.padEnd(40, "0"), parents: parents.map((p) => p.padEnd(40, "0")), author, email: `${author.toLowerCase().replace(/\s+/g, ".")}@example.com`, time: now() - hoursAgo * HOUR, subject, refs, coauthors };
}

export class SampleGit {
  private files = FILES.map((f) => ({ ...f }));
  private branch = "feat/dlmodule";
  private ahead = 2;
  private pr: GitPr | null = null;
  private log: GitCommit[] = [
    c("a41c9e2", ["7d03b18"], "Yosua", 2, "Simpan backup dlmodule dengan checksum md5", ["HEAD -> feat/dlmodule"], CLAUDE),
    c("7d03b18", ["e92f5a0"], "Yosua", 3, "Manifest mencatat checksum", [], CLAUDE),
    c("e92f5a0", ["9b2e771"], "Yosua", 5, "Tes backup", ["origin/feat/dlmodule"]),
    c("c8bf17b", ["9b2e771", "3f1a0d4"], "Yosua", 26, "Gabung review-relay", ["origin/main", "main"]),
    c("3f1a0d4", ["9b2e771"], "OpenCode", 30, "Potong ACK izin setelah 800 ms"),
    c("9b2e771", ["1c871f9"], "Codex", 50, "Relay hook kirim ulang saat putus", [], "Codex <codex@openai.com>"),
    c("1c871f9", ["dac2e01"], "Yosua", 75, "Pisah domain session dan workspace", ["tag: v0.9.0"]),
    c("dac2e01", [], "Yosua", 100, "README: screenshot Pipeline"),
  ];

  status = async (path: string): Promise<GitStatus> => ({ root: path, branch: this.branch, upstream: this.branch === "feat/dlmodule" ? "origin/feat/dlmodule" : "", ahead: this.ahead, behind: 0, base: "main", files: this.files.map((f) => ({ ...f })) });

  diff = async (_path: string, file: string): Promise<string> => (file.endsWith("backup.rs") ? DIFF : `@@ -0,0 +1,3 @@\n+// ${file}\n+pub fn md5(bytes: &[u8]) -> String {\n+    format!(\"{:x}\", md5::compute(bytes))`);

  commit = async (_path: string, files: string[], message: string, branch = ""): Promise<string> => {
    if (!message.trim()) throw new Error("Tulis pesan commit dulu");
    if (branch) this.branch = branch;
    this.files = this.files.filter((f) => !files.includes(f.path));
    const hash = Math.random().toString(16).slice(2, 9);
    const head = this.log.findIndex((x) => x.refs.some((r) => r.startsWith("HEAD -> ")));
    if (head >= 0) this.log[head] = { ...this.log[head], refs: this.log[head].refs.filter((r) => !r.startsWith("HEAD -> ")) };
    this.log.unshift(c(hash, [this.log[Math.max(head, 0)].hash.slice(0, 7)], "Yosua", 0, message.split("\n")[0], [`HEAD -> ${this.branch}`]));
    this.ahead += 1;
    return `${hash} ${message.split("\n")[0]}`;
  };

  push = async (): Promise<string> => {
    this.ahead = 0;
    return this.branch;
  };

  branches = async (): Promise<string[]> => [this.branch, "main", "refactor/batch-io"].filter((b, i, all) => all.indexOf(b) === i);

  show = async (_path: string, hash: string): Promise<GitCommitDetail> => {
    const commit = this.log.find((x) => x.hash === hash) ?? this.log[0];
    return { ...commit, body: "Nama file bertanggal di backup/, checksum dicatat di manifest.", files: this.files.slice(0, 3) };
  };

  history = async (_path: string, _all: boolean, skip: number): Promise<GitCommit[]> => (skip ? [] : this.log.map((x) => ({ ...x })));

  prInfo = async (_path: string, base: string): Promise<GitPrInfo> => ({
    branch: this.branch, base: base || "main", commits: this.log.slice(0, 3), files: 6, add: 124, del: 31, conflicts: false, unpushed: this.ahead, gh: "ok", open: this.pr,
  });

  prCreate = async (_path: string, _base: string, title: string): Promise<GitPr> => {
    this.ahead = 0;
    this.pr = { number: 42, url: "https://github.com/my-org/my-app/pull/42", title, state: "OPEN" };
    return this.pr;
  };

  blame = async (_path: string, file: string): Promise<GitBlame> => {
    const lines = (file.endsWith("backup.rs") ? 40 : 12);
    const [a, b] = [this.log[0], this.log[6]];
    return {
      commits: { [a.hash]: { author: a.author, email: CLAUDE, time: a.time, summary: a.subject }, [b.hash]: { author: b.author, email: b.email, time: b.time, summary: b.subject } },
      lines: Array.from({ length: lines }, (_, i) => (i % 5 === 1 || i % 7 === 3 ? a.hash : b.hash)),
    };
  };

  fileLog = async (): Promise<GitCommit[]> => [this.log[0], this.log[1], this.log[2], this.log[5], this.log[7]].map((x) => ({ ...x }));
}
