// Sample edits of an agent to accept or put back (backend: routes/ws/review/edits.rs).
import type { AgentEdit, EditAct, EditDiff, EditList } from "@domains/session/model/edits";
import type { ChatItem } from "@shared/api/types";

const DIR = "apps/band-tool/src";
type Row = { path: string; state: AgentEdit["state"]; hunks: string[]; newer?: string };

const FILES: Row[] = [
  { path: `${DIR}/backup.rs`, state: "edit", hunks: [
    `@@ -28,6 +28,8 @@ fn save
 pub fn save(entry: &Entry) -> Result<PathBuf> {
     let dir = config::data_dir()?.join("backup");
-    let name = entry.name.clone();
+    let stamp = Local::now().format("%Y%m%d");
+    let name = format!("{}-{stamp}", entry.name);
     fs::create_dir_all(&dir)?;
     fs::write(dir.join(&name), &entry.bytes)?;
+    manifest.add(&name, checksum::md5(&entry.bytes))?;
     Ok(dir.join(name))`,
    `@@ -59,4 +61,4 @@ fn restore
     let path = backup_dir()?.join(name);
-    if !path.exists() {
+    if !path.try_exists()? {
         bail!("no backup named {name}");
     }`] },
  { path: `${DIR}/checksum.rs`, state: "new", hunks: [
    `@@ -0,0 +1,6 @@
+use md5::{Digest, Md5};
+
+/// The md5 of a file's bytes, as the manifest keeps it.
+pub fn md5(bytes: &[u8]) -> String {
+    format!("{:x}", Md5::digest(bytes))
+}`] },
  { path: `${DIR}/manifest.rs`, state: "edit", hunks: [
    `@@ -12,3 +12,6 @@ struct Entry
 pub struct Entry {
     pub name: String,
+    /// Empty for backups made before checksums.
+    #[serde(default)]
+    pub md5: String,
 }`] },
];

const count = (hunks: string[], mark: string) => hunks.join("\n").split("\n").filter((l) => l.startsWith(mark)).length;

export class SampleEdits {
  private rows = FILES.map((f) => ({ ...f, first: f.hunks, did: "" as AgentEdit["did"], stamp: 0 }));

  /** `edits=40`: a turn of many files; `edits=clash`: one that changed since. */
  constructor(private kind = new URLSearchParams(location.search).get("edits")) {
    if (kind === "40") for (let i = 1; i <= 37; i++) this.rows.push({ ...this.rows[2], path: `${DIR}/parts/part_${i}.rs` });
    if (kind === "clash") this.rows[0].newer = `@@ -30,3 +30,3 @@
-    let stamp = Local::now().format("%Y%m%d");
+    let stamp = Local::now().format("%Y%m%d-%H%M");`;
  }

  /** With `edits=…` the conversation ends with the turn that made them. */
  chat(items: ChatItem[]): ChatItem[] {
    if (!this.kind) return items;
    return [
      { k: "user", text: "tambahkan checksum ke backup dan pakai nama bertanggal", at: Date.now() - 400_000 },
      ...this.rows.map((r): ChatItem => ({ k: "tool", name: "apply_patch", result: "ok", text: `*** Update File: ${r.path}\n${r.first.join("\n")}`, at: Date.now() - 300_000 })),
      { k: "agent", text: "Backup sekarang memakai nama bertanggal, dan manifest menyimpan md5 tiap file. Backup lama tetap bisa dipulihkan. Semua tes lulus.", at: Date.now() - 200_000, tok: 48_000 },
    ];
  }

  list = async (): Promise<EditList> => ({
    locked: false, others: 1,
    files: this.rows.map((r) => ({ path: r.path, state: r.state, add: count(r.hunks, "+"), del: count(r.hunks, "-"), parts: r.hunks.length, stamp: String(r.stamp),
      did: r.did, can_revert: true, changed: !!r.newer && !r.did, outside: false, touched: r.hunks !== r.first })),
  });

  diff = async (path: string): Promise<EditDiff> => {
    const row = this.rows.find((r) => r.path === path)!;
    return { patch: row.hunks.join("\n"), stamp: String(row.stamp), parts: !row.did && !row.newer, newer: row.did ? undefined : row.newer };
  };

  decide = async (action: EditAct, on: { path?: string; part?: number; force?: boolean } = {}): Promise<EditList> => {
    let left = 0;
    for (const row of this.rows.filter((r) => (on.path ? r.path === on.path : !r.did))) {
      row.stamp++;
      if (action === "undo") Object.assign(row, { did: "", hunks: row.first });
      else if (on.part !== undefined && row.hunks.length > 1) row.hunks = row.hunks.filter((_, i) => i !== on.part);
      else if (action === "revert" && row.newer && !on.force) left++;
      else row.did = action === "keep" ? "kept" : "reverted";
    }
    return { ...(await this.list()), left };
  };
}
