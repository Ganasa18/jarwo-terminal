import assert from "node:assert/strict";
import { test } from "node:test";
import { boxTop, readScreen } from "../src/domains/session/model/cli-screen.ts";

const line = "─".repeat(40);
const box = [line, "❯", line, "  auto mode on"];
const talk = ["● Done.", ""];

test("the input box is found at the bottom only", () => {
  assert.equal(boxTop([...talk, ...box, "", ""]), 2);
  assert.equal(boxTop([line, "Update available", line, ...Array(8).fill("text")]), -1);
  assert.equal(boxTop(talk), -1);
});

test("a panel in place of the box is open, and only its own rows are read", () => {
  const rows = [...talk, "▔".repeat(40), "  Status  Usage", "", "    12% used", ""];
  assert.deepEqual(readScreen([...talk, ...box], rows, 0), { open: true, text: "Status  Usage\n\n  12% used" });
  const codex = [...talk, "  Usage", "› 1. View analytics", "  esc back"];
  assert.deepEqual(readScreen([...talk, ...box], codex, 0), { open: true, text: "  Usage\n› 1. View analytics\n  esc back" });
});

test("printed lines end at the box, also when they scrolled off the screen", () => {
  const printed = Array.from({ length: 30 }, (_, i) => ` row ${i}`);
  const screen = readScreen([...talk, ...box], [...talk, ...printed, ...box], 20);
  assert.equal(screen.open, false);
  assert.equal(screen.text.split("\n").length, 30);
  assert.deepEqual(readScreen([...talk, ...box], [...talk, ...box], 0), { open: false, text: "" });
});

test("history that no longer lines up is left out", () => {
  const rows = ["other", ...talk, "answer", ...box];
  assert.equal(readScreen([...talk, ...box], rows, 3).text, "answer");
});
