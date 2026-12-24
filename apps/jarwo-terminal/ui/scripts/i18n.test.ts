import assert from "node:assert/strict";
import { test } from "node:test";
import { setLang, t, tIn } from "../src/shared/i18n/index.ts";

// String translation uses the real dictionaries. This document stub lets
// setLang run without mounting the browser interface in the Node test runner.
Object.assign(globalThis, {
  Node: { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_FRAGMENT_NODE: 11 },
  document: { documentElement: { lang: "id" }, body: { nodeType: 9 } },
});

test("specific metadata patterns take precedence over a generic screen count", () => {
  setLang("en");
  assert.equal(
    t("1 layar · diubah 2 jam lalu · dipakai Simpan"),
    "1 screen · changed 2 hours ago · used by Simpan",
  );
  assert.equal(
    t("2 layar · diubah baru saja · tidak dipakai"),
    "2 screens · changed just now · unused",
  );
});

test("template values preserve names that are also dictionary words", () => {
  setLang("en");
  assert.equal(t('Hapus desain "baru"?'), 'Delete design "baru"?');
  assert.equal(t("  Tutup\n"), "  Close\n");
});

test("switching repeatedly translates both source languages", () => {
  for (let i = 0; i < 3; i++) {
    setLang("id");
    assert.equal(t("Search sizes"), "Cari ukuran");
    assert.equal(t("Tutup"), "Tutup");
    setLang("en");
    assert.equal(t("Search sizes"), "Search sizes");
    assert.equal(t("Tutup"), "Close");
  }
});

test("a context picks the meaning of a shared word", () => {
  setLang("en");
  assert.equal(t("Simpan"), "Save");
  assert.equal(tIn("usulan", "Simpan"), "Keep");
  assert.equal(tIn("usulan", "Tutup"), "Close", "no key for the context falls back to the word");
  setLang("id");
  assert.equal(tIn("usulan", "Simpan"), "Simpan");
});

test("the Metrik view's words and durations have English", () => {
  setLang("en");
  assert.deepEqual(["<1 mnt", "12 mnt", "1 j 5 mnt", "1 hari 2 j", "2× kerja", "1× dikembalikan", "dari 1 issue", "dari 6 issue", "dari 4 selesai"].map(t), ["<1 min", "12 min", "1 h 5 min", "1 d 2 h", "2× work", "1× sent back", "of 1 issue", "of 6 issues", "of 4 done"]);
  setLang("id");
  assert.equal(t("12 mnt"), "12 mnt");
});
