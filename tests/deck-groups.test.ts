import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import { acceptDeckImport, reviewPastedDecklist } from "../src/decks/import.ts";
import { groupDraftCards, moveDraftCard } from "../src/decks/deck-groups.ts";

const paste = [
  "Commander",
  "1 Thrasios, Triton Hero",
  "Deck",
  "1 Tymna the Weaver",
  "1 Sol Ring",
  "1 Counterspell",
  "10 Forest",
  "Sideboard",
  "1 Swords to Plowshares",
].join("\n");
const draft = acceptDeckImport(reviewPastedDecklist(paste, fixtureCatalog), fixtureCatalog, { name: "T", role: "account" });

test("groupDraftCards puts commanders first, main deck by type, then side sections", () => {
  const groups = groupDraftCards(draft, fixtureCatalog, "type");
  assert.deepEqual(groups.map((group) => group.label), ["Commander", "Creatures", "Lands", "Instants", "Artifacts", "Sideboard"]);
  assert.equal(groups.find((group) => group.label === "Lands")?.count, 10);
  const mana = groupDraftCards(draft, fixtureCatalog, "mana");
  assert.equal(mana[0].key, "commander");
  assert.ok(mana.some((group) => group.key === "mana-land"));
  assert.ok(mana.findIndex((group) => group.key === "mana-1") < mana.findIndex((group) => group.key === "mana-land"));
});

test("moveDraftCard moves a row between sections and merges copies", () => {
  const sol = draft.cards.find((card) => card.name === "Sol Ring")!;
  const moved = moveDraftCard(draft, sol.gameplayId, "mainboard", false, "maybeboard", "t");
  assert.equal(moved.cards.find((card) => card.name === "Sol Ring")?.section, "maybeboard");
  const back = moveDraftCard(moved, sol.gameplayId, "maybeboard", false, "mainboard", "t");
  assert.equal(back.cards.filter((card) => card.name === "Sol Ring").length, 1);

  const swords = draft.cards.find((card) => card.name === "Swords to Plowshares")!;
  const withMain = moveDraftCard(draft, swords.gameplayId, "sideboard", false, "mainboard", "t");
  const merged = moveDraftCard(
    { ...withMain, cards: [...withMain.cards, { ...swords, copies: [{ copyId: "copy-x", printingId: swords.copies[0].printingId }] }] },
    swords.gameplayId,
    "sideboard",
    false,
    "mainboard",
    "t",
  );
  const rows = merged.cards.filter((card) => card.name === "Swords to Plowshares");
  assert.equal(rows.length, 1, "copies merge into the existing main-deck row");
  assert.equal(rows[0].copies.length, 2);
  assert.equal(moveDraftCard(draft, sol.gameplayId, "mainboard", false, "mainboard"), draft, "no-op move returns the same draft");
});
