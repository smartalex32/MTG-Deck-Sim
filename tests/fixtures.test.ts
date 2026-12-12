import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFixtureDeck } from "../src/dashboard/sample.ts";
import { describeDeck } from "../src/fixtures.ts";

test("pins a curated fixture to its content hash and provenance", async () => {
  const deck = await describeDeck("fixtures/mono-green-landfall.dck");
  assert.match(deck.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(deck.fixture, {
    fileName: "mono-green-landfall.dck",
    archetype: "Mono-Green Landfall",
    format: "Standard",
    sourceUrl: "https://www.mtggoldfish.com/deck/7917387",
    event: "Standard Challenge 32",
    eventDate: "2026-08-18",
    retrievedAt: "2026-08-23",
  });
});


test("reads the main deck and sideboard from a Windows-format fixture", async () => {
  const fixture = await readFile("fixtures/mono-green-landfall.dck", "utf8");
  const cards = readFixtureDeck(fixture.replace(/\r?\n/g, "\r\n"));
  assert.equal(cards.main.reduce((sum, card) => sum + card.quantity, 0), 60);
  assert.equal(cards.sideboard.reduce((sum, card) => sum + card.quantity, 0), 15);
  assert.deepEqual(cards.main[0], { quantity: 4, name: "Ba Sing Se" });
});
