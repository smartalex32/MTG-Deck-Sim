import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { importDecklist } from "../../src/deck/import.ts";
import { describeDeck } from "../../src/forge/fixtures.ts";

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
  const { lines } = importDecklist(fixture.replace(/\r?\n/g, "\r\n"));
  const count = (board: string) => lines.filter((line) => line.board === board).reduce((sum, line) => sum + line.qty!, 0);
  assert.equal(count("main"), 60);
  assert.equal(count("side"), 15);
  assert.equal(lines[0].name, "Ba Sing Se");
  assert.equal(lines[0].qty, 4);
});
