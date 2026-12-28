import assert from "node:assert/strict";
import test from "node:test";
import type { CardData } from "../src/cards/types.ts";
import { createDeck, addCard, addCategory } from "../src/deck/model.ts";
import type { CardLookup } from "../src/deck/types.ts";
import { addCopies, categoriseByRole, moveCategory, placeEntries, removeCopy } from "../src/screens/builder/edits.ts";
import { groupBoard, layoutColumns } from "../src/screens/builder/grouping.ts";
import { buildQuery, NO_FILTERS } from "../src/screens/builder/search-query.ts";

function card(name: string, typeLine: string, extra: Partial<CardData> & { oracleText?: string } = {}): CardData {
  const { oracleText = "", ...rest } = extra;
  return {
    id: `${name}-1`, oracleId: name, name, layout: "normal", faces: [{ name, manaCost: "", typeLine, oracleText, image: "", imageSmall: "", art: "" }],
    cmc: 1, colors: [], colorIdentity: [], producedMana: [], keywords: [], legalities: {}, set: "tst", setName: "Test", collectorNumber: "1", releasedAt: "2026-01-01", rarity: "common",
    artist: "", finishes: ["nonfoil"], prices: { usd: 1, usdFoil: null, eur: null, tix: null }, gameChanger: false, edhrecRank: null, tokens: [], ...rest,
  };
}
const elf = card("Elf", "Creature — Elf", { producedMana: ["G"], oracleText: "{T}: Add {G}." });
const bear = card("Bear", "Creature — Bear", { cmc: 2 });
const forest = card("Forest", "Basic Land — Forest", { cmc: 0 });
const legend = card("Chief", "Legendary Creature — Elf", { cmc: 3 });
const all = [elf, bear, forest, legend, { ...bear, id: "Bear-2" }];
const lookup: CardLookup = (entry) => all.find((item) => item.id === entry.printingId);
const view = { group: "category", sort: "mana", down: false, currency: "usd" } as const;

test("adding a card again uses the printing already in the deck", () => {
  const deck = addCopies(addCard(createDeck({ format: "casual" }), all[4]), bear, { qty: 2 });
  assert.deepEqual(deck.entries.map((entry) => [entry.printingId, entry.qty]), [["Bear-2", 3]]);
  assert.equal(removeCopy(deck, "Bear").entries[0].qty, 2);
});

test("the first legend of an empty commander deck becomes the commander", () => {
  const deck = addCopies(addCopies(createDeck(), legend), bear);
  assert.deepEqual(deck.entries.map((entry) => entry.board), ["commander", "main"]);
});

test("dropping a card on a category makes it the primary one and keeps the rest", () => {
  let deck = addCard(createDeck({ format: "casual" }), bear, { categories: ["Beaters", "Fun"] });
  const id = deck.entries[0].id;
  deck = placeEntries(deck, [id], "main", "Ramp", lookup);
  assert.deepEqual(deck.entries[0].categories, ["Ramp", "Fun"]);
  deck = placeEntries(deck, [id], "maybe", null, lookup);
  assert.equal(deck.entries[0].board, "maybe");
  assert.deepEqual(deck.entries[0].categories, ["Ramp", "Fun"]);
});

test("dropping a card on its own type group clears its category", () => {
  const deck = addCard(createDeck({ format: "casual" }), bear, { categories: ["Beaters"] });
  assert.deepEqual(placeEntries(deck, [deck.entries[0].id], "main", "Creature", lookup).entries[0].categories, []);
});

test("category groups follow the player's order, then types, with lands last", () => {
  let deck = addCategory(createDeck({ format: "casual" }), "Ramp", { target: 10 });
  for (const item of [forest, bear]) deck = addCard(deck, item);
  deck = addCard(deck, elf, { categories: ["Beaters", "Ramp"] });
  const groups = groupBoard(deck, "main", lookup, view);
  assert.deepEqual(groups.map((group) => [group.name, group.count]), [["Ramp", 0], ["Beaters", 1], ["Creature", 1], ["Land", 1]]);
  assert.equal(groups[0].tagged, 1);
  assert.deepEqual(moveCategory(deck, "beaters", -1).categories.map((item) => item.name), ["Beaters", "Ramp"]);
  assert.equal(moveCategory(deck, "Ramp", -1), deck);
});

test("categorise by role leaves existing categories alone", () => {
  let deck = createDeck({ format: "casual" });
  deck = addCard(deck, elf);
  deck = addCard(deck, forest);
  deck = addCard(deck, bear, { categories: ["Beaters"] });
  const result = categoriseByRole(deck, lookup);
  assert.equal(result.count, 2);
  assert.deepEqual(result.deck.entries.map((entry) => entry.categories), [["Ramp"], ["Land"], ["Beaters"]]);
});

test("columns continue the shortest one", () => {
  const groups = [3, 1, 1, 1].map((count, index) => ({ name: String(index), board: "main" as const, items: [], count }));
  assert.deepEqual(layoutColumns(groups, 2, (group) => group.count * 100).map((column) => column.map((group) => group.name)), [["0"], ["1", "2", "3"]]);
});

test("search filters become one Scryfall query", () => {
  const context = { format: "commander", identity: ["G", "W"], pickCommander: false, currency: "usd" } as const;
  assert.equal(buildQuery({ ...NO_FILTERS, text: "elf or goblin" }, context), "(elf or goblin) f:commander id<=gw game:paper");
  assert.equal(buildQuery({ ...NO_FILTERS, fits: false, colors: ["G"], types: ["Creature", "Land"], manaValues: [7], maxPrice: "5" }, context), "c<=g -c:c (t:creature or t:land) mv>=7 usd<=5 game:paper");
  assert.equal(buildQuery(NO_FILTERS, { ...context, identity: [] }), "f:commander id<=c game:paper");
});
