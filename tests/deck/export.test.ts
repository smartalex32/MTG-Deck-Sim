import assert from "node:assert/strict";
import test from "node:test";
import { EXPORT_FORMATS, exportDeck, exportLibrary, type ExportFormat } from "../../src/deck/export.ts";
import { buildDeck, importDecklist } from "../../src/deck/import.ts";
import { addCard, createDeck, updateCategory } from "../../src/deck/model.ts";
import type { Board, Deck } from "../../src/deck/types.ts";
import { card, fixtureStore, fixtures } from "../cards/helpers.ts";

const lookup = (entry: { printingId: string }) => fixtures.find((item) => item.id === entry.printingId);

function sample(): Deck {
  let deck = createDeck({ name: "Round trip" });
  const add = (name: string, qty: number, board: Board, categories: string[] = [], foil = false) => (deck = addCard(deck, card(name), { qty, board, categories, foil }));
  add("Krenko, Mob Boss", 1, "commander", [], true);
  add("Mountain", 94, "main");
  add("Bala Ged Recovery", 1, "main");
  add("Fire // Ice", 1, "main", ["Removal"]);
  add("Bonecrusher Giant", 1, "main", ["Removal", "Big stuff"]);
  add("Nazgûl", 1, "main");
  add("Sol Ring", 1, "main", ["Bench"]);
  add("Murder", 1, "side", ["Removal"]);
  add("Counterspell", 1, "maybe", ["Later"]);
  deck = updateCategory(deck, "Bench", { inDeck: false, inPrice: false });
  return deck;
}

const contents = (deck: Deck, keep: { printing?: boolean; foil?: boolean; categories?: boolean; maybe?: boolean }) =>
  deck.entries
    .filter((entry) => keep.maybe || entry.board !== "maybe")
    .map((entry) => [entry.board, entry.qty, entry.name, keep.printing && entry.printingId, keep.foil && entry.foil, keep.categories && entry.categories.join("+")].join("|"))
    .sort();

const KEEPS: Record<ExportFormat, Parameters<typeof contents>[1]> = {
  text: { maybe: true },
  arena: { printing: true },
  mtgo: {},
  moxfield: { printing: true, foil: true, maybe: true },
  archidekt: { printing: true, foil: true, categories: true, maybe: true },
  csv: { printing: true, foil: true, categories: true, maybe: true },
  forge: {},
  decklab: { printing: true, foil: true, categories: true, maybe: true },
};

for (const format of Object.keys(EXPORT_FORMATS) as ExportFormat[]) {
  test(`${format} export imports back to the same deck`, async () => {
    // MTGO files can't tell a commander from a sideboard card.
    const deck = format === "mtgo" ? { ...sample(), entries: sample().entries.filter((entry) => entry.board !== "side") } : sample();
    const back = await buildDeck(importDecklist(exportDeck(deck, lookup, format)), fixtureStore());
    assert.deepEqual(contents(back.deck, KEEPS[format]), contents(deck, KEEPS[format]));
    assert.deepEqual(back.deck.unresolved, []);
    assert.equal(back.guessedCommander, null);
    if (KEEPS[format].categories) assert.deepEqual(back.deck.categories.find((category) => category.name === "Bench"), deck.categories.find((category) => category.name === "Bench"));
  });
}

test("sixty-card decks survive MTGO, and lines without a card are exported too", async () => {
  let deck = addCard(addCard(createDeck({ format: "modern" }), card("Mountain"), { qty: 60 }), card("Murder"), { qty: 4, board: "side" });
  deck = { ...deck, unresolved: [{ id: "u", raw: "2 Mystery", qty: 2, query: "Mystery", board: "side", categories: [], reason: "unknown", suggestions: [] }] };
  const back = await buildDeck(importDecklist(exportDeck(deck, lookup, "mtgo")), fixtureStore());
  assert.deepEqual(contents(back.deck, {}), contents(deck, {}));
  assert.deepEqual(back.deck.unresolved.map((line) => [line.qty, line.query, line.board]), [[2, "Mystery", "side"]]);
  for (const format of Object.keys(EXPORT_FORMATS) as ExportFormat[]) assert.match(exportDeck(deck, lookup, format), /Mystery/, format);
});

test("a whole library in one file", () => {
  const decks = [sample(), createDeck({ name: "Empty" })];
  const back = importDecklist(exportLibrary(decks));
  assert.equal(back.detected, "DeckLab library");
  assert.deepEqual(back.decks, decks);
});

test("Forge gets the names it knows", () => {
  const text = exportDeck(sample(), lookup, "forge");
  assert.match(text, /\[Commander\]\n1 Krenko, Mob Boss\n\[Main\]/);
  assert.match(text, /^1 Bala Ged Recovery$/m);
  assert.match(text, /^1 Fire \/\/ Ice$/m);
});
