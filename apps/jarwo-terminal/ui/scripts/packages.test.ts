import assert from "node:assert/strict";
import { test } from "node:test";
import { goesWith, packed, places } from "../src/domains/pipeline/model/packages";
import { workflowActivity } from "../src/domains/pipeline/model/activity";
import type { FlowCard } from "../src/shared/api/types";
import { setLang, t } from "../src/shared/i18n/index.ts";

Object.assign(globalThis, {
  Node: { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_FRAGMENT_NODE: 11 },
  document: { documentElement: { lang: "id" }, body: { nodeType: 9 } },
});

const card = (id: string, status: FlowCard["status"], more: Partial<FlowCard> = {}) =>
  ({ id, status, title: id, body: "", criteria: [], priority: "P1", deps: [], labels: [], estimate: "", session: "", notes: [], ...more }) as FlowCard;
const pay = { name: "Pay", cards: ["A1", "A2", "A3", "A4"] };

test("a lane shows a package's cards together, and a card of none by itself", () => {
  const items = ["A1", "X", "A3", "A4"].map((id) => card(id, "backlog"));
  const groups = packed(items, [pay]);
  assert.deepEqual(groups.map((g) => [g.pack?.name ?? "", g.cards.map((c) => c.id).join(" ")]), [["Pay", "A1 A3 A4"], ["", "X"]]);
  assert.equal(places(pay, groups[0].cards), "1, 3–4 / 4");
  assert.equal(places(pay, [items[0]]), "1 / 4");
  assert.equal(places({ name: "Promo", cards: ["A1", "A3"] }, [items[0], items[2]]), "2 / 2");
});

test("an earlier card of a package goes with its last one", () => {
  const cards = [card("A1", "review"), card("A2", "dikerjakan", { chain: ["A1"] }), card("B1", "qa"), card("B2", "qa", { qa_with: ["B1"] })];
  assert.deepEqual(cards.map((c) => goesWith(c, cards)?.id ?? ""), ["A2", "", "B2", ""]);
  cards[1].status = "selesai";
  assert.equal(goesWith(cards[0], cards), undefined);
});

test("what the PC says about packages has English", () => {
  setLang("en");
  assert.deepEqual([
    "menunggu paket Payment", "mengubah file yang sama: checkout.ts", "Direview sekaligus setelah kartu terakhir",
    "Dihentikan pemilik; pekerjaannya tetap di foldernya → kembali ke Backlog.", "Lulus QA bersama ISS-003.",
    "Satu review untuk seluruh paket: putuskan di ISS-003.",
  ].map(t), [
    "waiting for the Payment package", "changes the same file: checkout.ts", "Reviewed together after the last card",
    "Stopped by the owner; its work stays in its folder → back to the backlog.", "Passed QA together with ISS-003.",
    "One review for the whole package: decide on ISS-003.",
  ]);
  setLang("id");
  assert.deepEqual(workflowActivity(["10:00:00 Semua proses dihentikan pemilik (3 sesi)", "10:01:00 ISS-004: pemeriksaan akhir untuk gabungan semua issue di dev/toko"], ["ISS-004"]).map((l) => l.event).sort(),
    ["Pemeriksaan akhir ditambahkan", "Semua proses dihentikan"]);
});
