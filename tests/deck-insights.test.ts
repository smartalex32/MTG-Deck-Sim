import test from "node:test";
import assert from "node:assert/strict";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import type { DeckDraft, DeckDraftCard } from "../src/decks/import.ts";
import { classifyCard } from "../src/decks/library.ts";
import {
  computeDeckInsights,
  drawGoldfishHand,
  pipsInSymbols,
  seededRandom,
} from "../src/decks/insights.ts";

function card(gameplayId: string, qty = 1, commander = false): DeckDraftCard {
  const record = fixtureCatalog.getByGameplayId(gameplayId)!;
  return {
    gameplayId,
    name: record.name,
    commander,
    section: "mainboard",
    copies: Array.from({ length: qty }, (_, i) => ({ copyId: `${gameplayId}-${i}`, printingId: record.defaultPrintingId })),
  };
}

function draft(cards: DeckDraftCard[]): DeckDraft {
  return { id: "d", name: "Test", role: "account", updatedAt: "2026-01-01T00:00:00Z", cards, unresolvedEntries: [] };
}

const sample = draft([
  card("oracle-krenko", 1, true),
  card("oracle-sol-ring"), // MV1 Ramp
  card("oracle-llanowar-elves", 2), // MV1 G source Ramp
  card("oracle-counterspell"), // MV2 UU
  card("oracle-muldrotha"), // MV6
  card("oracle-forest", 5),
  card("oracle-island", 2),
  card("faces:oracle-face-zndrsplt-a+oracle-face-zndrsplt-b"), // no metadata
]);

test("curve buckets non-land cards, averages known MV, and counts Unknown separately", () => {
  const { curve } = computeDeckInsights(sample, fixtureCatalog);
  assert.deepEqual(curve.buckets, [0, 3, 1, 0, 1, 0, 1, 0]); // sol ring + 2 elves, counterspell, krenko(4), muldrotha(6)
  assert.equal(curve.counted, 6);
  assert.equal(curve.unknown, 1);
  assert.equal(curve.average, (1 + 1 + 1 + 2 + 4 + 6) / 6);
});

test("curve clamps 7+ into the last bucket", () => {
  const cat = {
    ...fixtureCatalog,
    getByGameplayId: (id: string) => {
      const r = fixtureCatalog.getByGameplayId(id)!;
      return id === "oracle-muldrotha" ? { ...r, mana: { manaValue: 9, manaSymbols: [], producedColors: [] } } : r;
    },
  };
  assert.equal(computeDeckInsights(draft([card("oracle-muldrotha")]), cat).curve.buckets[7], 1);
});

test("pips vs sources totals and thin-color notes", () => {
  assert.deepEqual(pipsInSymbols(["2", "G", "G", "W/U"]), { G: 2, W: 1, U: 1 });
  const { pips } = computeDeckInsights(sample, fixtureCatalog);
  const by = Object.fromEntries(pips.colors.map((c) => [c.color, c]));
  assert.equal(by.U!.pips, 3); // counterspell UU + muldrotha U
  assert.equal(by.U!.sources, 2);
  assert.equal(by.G!.sources, 2 + 5); // elves + forests
  assert.equal(by.G!.thin, false);
  assert.equal(by.R!.pips, 2); // commander pips still counted
  assert.equal(by.R!.sources, 0);
  assert.equal(by.R!.thin, true);
  assert.ok(pips.notes.some((n) => n.startsWith("Red is thin")));
  assert.equal(pips.unknown, 1);
});

test("roles count multi-role cards in each role and track Unknown explicitly", () => {
  const roles = computeDeckInsights(sample, fixtureCatalog).roles;
  assert.equal(roles.counts.Ramp, 3);
  assert.equal(roles.counts.Interaction, 1);
  assert.equal(roles.counts["Win con"], 1);
  assert.equal(roles.unknown, 1);
  assert.equal(roles.unknownNames.length, 1);
  const multi = computeDeckInsights(draft([card("oracle-thrasios")]), fixtureCatalog).roles;
  assert.equal(multi.multiRole, 1);
  assert.equal(multi.counts.Ramp, 1);
  assert.equal(multi.counts["Card draw"], 1);
  assert.equal(multi.segmentTotal, 2);
});

test("lands are excluded from curve and roles but counted separately", () => {
  const i = computeDeckInsights(sample, fixtureCatalog);
  assert.equal(i.landCount, 7);
  assert.equal(i.nonLandCount, 7);
});

test("goldfish draws 7 without replacement, never commanders, deterministically under a seed", () => {
  const a = drawGoldfishHand(sample, fixtureCatalog, seededRandom(42));
  const b = drawGoldfishHand(sample, fixtureCatalog, seededRandom(42));
  assert.deepEqual(a, b);
  assert.equal(a.cards.length, 7);
  assert.equal(a.librarySize, 13);
  assert.equal(a.lands + a.nonLands, 7);
  assert.ok(!a.cards.some((c) => c.gameplayId === "oracle-krenko"));
  const used = new Map<string, number>();
  for (const c of a.cards) used.set(c.gameplayId, (used.get(c.gameplayId) ?? 0) + 1);
  for (const [id, n] of used) assert.ok(n <= sample.cards.find((c) => c.gameplayId === id)!.copies.length);
  const c = drawGoldfishHand(sample, fixtureCatalog, seededRandom(7));
  assert.notDeepEqual(a.cards, c.cards);
});

test("goldfish handles libraries smaller than the hand size", () => {
  const hand = drawGoldfishHand(draft([card("oracle-forest", 3)]), fixtureCatalog, seededRandom(1));
  assert.equal(hand.cards.length, 3);
});

test("role tags drive the Ramp/Interaction type filters", () => {
  assert.equal(classifyCard(fixtureCatalog.getByGameplayId("oracle-sol-ring")), "ramp");
  assert.equal(classifyCard(fixtureCatalog.getByGameplayId("oracle-swords-to-plowshares")), "interaction");
});
