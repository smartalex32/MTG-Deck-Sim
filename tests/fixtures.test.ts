import test from "node:test";
import assert from "node:assert/strict";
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
