import assert from "node:assert/strict";
import { test } from "node:test";
import { editOf, paint, patchParts, type AgentEdit } from "../src/domains/session/model/edits.ts";

test("a patch is cut into parts with the line numbers of both files", () => {
  const parts = patchParts("@@ -3,3 +3,4 @@ fn save() {\n a\n-b\n+c\n+d\r\n e\n@@ -0,0 +20,1 @@\n+z\n\\ No newline at end of file\n");
  assert.deepEqual(parts.map((p) => [p.line, p.title, p.lines.map((l) => `${l.no}${l.kind}${l.text}`)]), [
    [3, "fn save() {", ["3 a", "4-b", "4+c", "5+d", "6 e"]],
    [20, "", ["20+z"]],
  ]);
});

test("a path of the conversation finds its edit, not one with the same name elsewhere", () => {
  const edit = (path: string, outside = false) => ({ path, outside }) as AgentEdit;
  const list = { locked: false, files: [edit("lib.rs"), edit("src/main.rs"), edit("C:/x/lib.rs", true)] };
  const root = "D:\\dev\\app";
  assert.equal(editOf(list, "D:\\dev\\app\\src\\main.rs", root), list.files[1]);
  assert.equal(editOf(list, "src/main.rs", root), list.files[1]);
  assert.equal(editOf(list, "c:/x/LIB.rs", root), list.files[2]);
  assert.equal(editOf(list, "D:/dev/app/src/lib.rs", root), undefined);
});

test("code is coloured without losing a character", () => {
  const line = `    let name = format!("{}-{stamp}", entry.name); // it's dated`;
  const tokens = paint(line, "a/b.rs");
  assert.equal(tokens.map((t) => t.text).join(""), line);
  assert.deepEqual(tokens.filter((t) => t.as).map((t) => [t.as, t.text]), [["word", "let"], ["call", "format"], ["text", `"{}-{stamp}"`], ["note", "// it's dated"]]);
  assert.deepEqual(paint("# a note", "x.py"), [{ text: "# a note", as: "note" }]);
  assert.deepEqual(paint("let it be", "README.md"), [{ text: "let it be", as: "" }]);
});
