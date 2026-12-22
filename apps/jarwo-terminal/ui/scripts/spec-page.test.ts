import assert from "node:assert/strict";
import { test } from "node:test";
import { pageBlocks, plain } from "../src/domains/spec/model/page.ts";

test("a spec document becomes the blocks of its first page", () => {
  const md = [
    "---", "id: prd", "---",
    "# Backup dengan **checksum**", "",
    "## Tujuan", "Setiap file bisa dicek [utuh](#x) tanpa `unzip`.", "",
    "- [ ] Manifest md5", "1. Peringatan", "",
    "| Peran | Tugas |", "|---|---|", "| Admin | Memulihkan |", "",
    "```mermaid", "flowchart TD", "A-->B", "```",
    "```bash", "rm -rf /", "```",
    "> catatan", "---", "# Lampiran",
  ].join("\r\n");
  assert.deepEqual(pageBlocks(md), [
    { t: "title", text: "Backup dengan checksum" },
    { t: "gap" },
    { t: "heading", text: "Tujuan" },
    { t: "text", text: "Setiap file bisa dicek utuh tanpa unzip." },
    { t: "gap" },
    { t: "item", text: "Manifest md5" },
    { t: "item", text: "Peringatan" },
    { t: "gap" },
    { t: "row", text: "Peran · Tugas" },
    { t: "row", text: "Admin · Memulihkan" },
    { t: "gap" },
    { t: "diagram" },
    { t: "quote", text: "catatan" },
    { t: "heading", text: "Lampiran" },
  ]);
});

test("marks come off but words keep their underscores", () => {
  assert.equal(plain("**a** _b_ `c` ![d](x.png) snake_case_name"), "a b c d snake_case_name");
  assert.deepEqual(pageBlocks("\n\n"), []);
});
