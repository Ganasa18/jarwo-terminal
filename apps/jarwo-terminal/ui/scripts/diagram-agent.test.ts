import assert from "node:assert/strict";
import { test } from "node:test";
import { describe, kindOf, sequenceName, written } from "../src/domains/diagram/model/agent-change.ts";
import { askText } from "../src/domains/diagram/model/ask.ts";
import { fromMermaid } from "../src/domains/diagram/model/mermaid.ts";
import type { Diagram } from "../src/shared/api/types.ts";

const FLOW = "```mermaid\nflowchart TD\n  A([Mulai]) --> B[Isi form]\n  B --> C{Valid?}\n  C -->|ya| D[Simpan]\n  C -- tidak --> B\n```";

test("a Mermaid flowchart, fenced or not, becomes shapes laid out top to bottom", () => {
  const d = fromMermaid(FLOW);
  assert.deepEqual(d.nodes.map((n) => [n.text, n.shape]), [["Mulai", "stadium"], ["Isi form", "rect"], ["Valid?", "diamond"], ["Simpan", "rect"]]);
  assert.equal(d.edges.length, 4);
  assert.equal(d.edges.find((e) => e.label === "ya")?.to, "D");
  assert.ok(d.nodes[1].y > d.nodes[0].y && d.nodes[2].y > d.nodes[1].y);
  assert.equal(fromMermaid("A[Satu] --> B[Dua]").nodes.length, 2);
});

test("a rewrite keeps the owner's colours and notes on shapes with the same words", () => {
  const before: Diagram = {
    nodes: [
      { id: "x1", x: 400, y: 400, w: 140, h: 56, shape: "rect", text: "Isi form", fill: "#20303a", note: "pakai validasi email" },
      { id: "x2", x: 0, y: 0, w: 140, h: 56, shape: "rect", text: "Lama" },
    ],
    edges: [{ from: "x1", to: "x2" }],
  };
  const made = written(before, { name: "daftar", mermaid: FLOW });
  assert.ok("doc" in made);
  const form = made.doc.nodes.find((n) => n.text === "Isi form")!;
  assert.equal(form.fill, "#20303a");
  assert.equal(form.note, "pakai validasi email");
  // Fresh ids, and every line meets a shape.
  const ids = new Set(made.doc.nodes.map((n) => n.id));
  assert.ok(!ids.has("A") && ids.size === 4);
  assert.ok(made.doc.edges.every((e) => ids.has(e.from) && ids.has(e.to)));
  assert.deepEqual(describe(before, made.doc), { added: ["Mulai", "Valid?", "Simpan"], removed: ["Lama"], line: "+3 bentuk · −1 bentuk · garis 1 → 4" });
});

test("what diagram_tulis refuses", () => {
  const err = (r: ReturnType<typeof written>) => ("error" in r ? r.error : "");
  assert.match(err(written(null, { name: "a·b", mermaid: FLOW })), /invalid diagram name/);
  assert.match(err(written(null, { name: "a", mermaid: FLOW, sequence: "A->B: x" })), /exactly one/);
  assert.match(err(written(null, { name: "a" })), /exactly one/);
  assert.match(err(written(null, { name: "a", mermaid: "hello" })), /no shapes/);
  assert.match(err(written(null, { name: "a", sequence: "A->B: x", from: "a" })), /NEW diagram/);
  const tables: Diagram = { nodes: [{ id: "t", x: 0, y: 0, w: 210, h: 80, shape: "table", text: "users", rows: [] }], edges: [] };
  assert.match(err(written(tables, { name: "skema", mermaid: FLOW })), /database tables/);
  const seq: Diagram = { nodes: [], edges: [], sequence: "A->B: x\n" };
  assert.match(err(written(seq, { name: "s", mermaid: FLOW })), /sequence diagram; write it with urutan/);
  assert.match(err(written(fromMermaid(FLOW), { name: "f", sequence: "A->B: x" })), /is a flow/);
  assert.match(err(written(null, { name: "s", sequence: "A->B: x\nthis is not a step" })), /line 2/);
});

test("a sequence made from a flow keeps where it came from", () => {
  const made = written(null, { name: "daftar - sequence", sequence: "participant User\nparticipant API\nUser->API: daftar\nAPI-->User: ok", from: "daftar" });
  assert.ok("doc" in made);
  assert.equal(made.doc.from, "daftar");
  assert.equal(made.doc.sequence?.endsWith("\n"), true);
  assert.equal(kindOf(made.doc), "sequence");
  assert.equal(describe(null, made.doc).line, "urutan baru · 2 peserta · 2 pesan");
  // Rewritten later without dari: still from the flow.
  const again = written(made.doc, { name: "daftar - sequence", sequence: "participant User\nparticipant API\nparticipant DB\nUser->API: daftar\nAPI->DB: simpan\nAPI-->User: ok" });
  assert.ok("doc" in again);
  assert.equal(again.doc.from, "daftar");
  assert.equal(describe(made.doc, again.doc).line, "+1 peserta · pesan 2 → 3");
});

test("the sequence name stays within 80", () => {
  assert.equal(sequenceName("daftar"), "daftar - sequence");
  const long = sequenceName("x".repeat(80));
  assert.equal(long.length, 80);
  assert.ok(long.endsWith(" - sequence"));
});

test("the request typed into the session is one line and names the tools", () => {
  const edit = askText({ name: "daftar", sequence: false, mermaid: ".jarwo/diagrams/daftar.md", png: ".jarwo/diagrams/daftar.png", request: "tambah OTP\nsetelah login" });
  assert.ok(!edit.includes("\n"));
  assert.match(edit, /diagram_baca nama "daftar"/);
  assert.match(edit, /diagram_tulis nama "daftar", mermaid/);
  assert.match(edit, /tambah OTP setelah login/);
  const seq = askText({ name: "daftar", sequence: false, mermaid: "m.md", png: "", request: "", toSequence: true });
  assert.match(seq, /diagram_tulis nama "daftar - sequence"/);
  assert.match(seq, /dari "daftar"/);
  assert.match(seq, /jangan diubah/);
  assert.ok(!seq.includes("Permintaan pemilik"));
});
