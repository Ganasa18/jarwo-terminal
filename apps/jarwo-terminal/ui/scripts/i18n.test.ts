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
