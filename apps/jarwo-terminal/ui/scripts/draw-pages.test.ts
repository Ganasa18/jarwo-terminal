import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyDoc, pageOf, type DrawDoc, type DrawNode } from "../src/domains/design/model/document.ts";
import { deletePage, duplicatePage, moveScreens, renamePage, uniquePage } from "../src/domains/design/components/side-panel/sections/pages.ts";

const screen = (id: string, name: string, page?: string, x = 0, link?: string): DrawNode => ({
  id, name, type: "frame", x, y: 0, w: 390, h: 844, ...(page ? { page } : {}),
  children: [{ id: `${id}-btn`, name: "Tombol", type: "frame", x: 0, y: 0, w: 100, h: 40, ...(link ? { link } : {}) } as DrawNode],
} as DrawNode);

function doc(): DrawDoc {
  const d = emptyDoc();
  d.pages = ["Rancangan", "Eksplorasi lama"];
  d.screens = [screen("a", "Daftar", undefined, 0, "b"), screen("b", "Form", "Rancangan", 500), screen("c", "Lama", "Eksplorasi lama", 0)];
  d.sections = [{ id: "s1", name: "Alur 1", x: -20, y: -20, w: 1000, h: 900 }];
  d.comments = [{ id: "k", screen: "c", x: 1, y: 1, text: "ganti warna", author: "pemilik", at: 1 }];
  return d;
}

test("renaming the first page keeps its screens and sections on it", () => {
  const d = doc();
  assert.equal(renamePage(d, "Rancangan", "Final"), true);
  assert.deepEqual(d.pages, ["Final", "Eksplorasi lama"]);
  assert.deepEqual(d.screens.map((s) => pageOf(d, s)), ["Final", "Final", "Eksplorasi lama"]);
  assert.equal(d.sections![0].page, "Final");
  assert.equal(renamePage(d, "Final", "eksplorasi LAMA"), false, "another page has that name");
  assert.equal(renamePage(d, "Final", "  "), false);
});

test("a duplicated page has new ids, its own names and links to its own screens", () => {
  const d = doc();
  const copy = duplicatePage(d, "Rancangan");
  assert.equal(copy, "Rancangan salinan");
  assert.deepEqual(d.pages, ["Rancangan", "Rancangan salinan", "Eksplorasi lama"]);
  const copies = d.screens.filter((s) => s.page === copy);
  assert.deepEqual(copies.map((s) => s.name), ["Daftar salinan", "Form salinan"]);
  assert.ok(copies.every((s) => !["a", "b"].includes(s.id)));
  assert.equal(copies[0].children![0].link, copies[1].id, "the copy's button opens the copied Form");
  assert.equal(d.sections!.filter((s) => s.page === copy).length, 1);
  assert.equal(uniquePage(d, "Rancangan salinan"), "Rancangan salinan 2");
});

test("moving screens puts them right of what the other page has", () => {
  const d = doc();
  assert.equal(moveScreens(d, "Eksplorasi lama", "Rancangan"), 1);
  const moved = d.screens.find((s) => s.id === "c")!;
  assert.equal(moved.page, "Rancangan");
  assert.equal(moved.x, 500 + 390 + 200);
  assert.equal(moveScreens(d, "Rancangan", "Rancangan"), 0);
});

test("deleting a page takes its screens and their comments; the last page stays", () => {
  const d = doc();
  assert.equal(deletePage(d, "Eksplorasi lama"), 1);
  assert.deepEqual(d.pages, ["Rancangan"]);
  assert.deepEqual(d.screens.map((s) => s.id), ["a", "b"]);
  assert.equal(d.comments!.length, 0);
  assert.equal(deletePage(d, "Rancangan"), 0);
  assert.deepEqual(d.pages, ["Rancangan"]);
});

test("deleting the first page keeps the others' screens where they are", () => {
  const d = doc();
  d.screens.push(screen("d", "Tanpa page"));
  assert.equal(deletePage(d, "Rancangan"), 3);
  assert.deepEqual(d.pages, ["Eksplorasi lama"]);
  assert.deepEqual(d.screens.map((s) => [s.id, pageOf(d, s)]), [["c", "Eksplorasi lama"]]);
  assert.equal(d.sections!.length, 0);
});
