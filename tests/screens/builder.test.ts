import assert from "node:assert/strict";
import test from "node:test";
import type { CardData } from "../../src/cards/types.ts";
import { createDeck, addCard, addCategory } from "../../src/deck/model.ts";
import type { CardLookup } from "../../src/deck/types.ts";
import { addCopies, addToGroup, canPlace, categorizeByRole, misfit, moveCategory, ownTypes, placeEntries, removeCopy, sortPrintings, trimCopies, withCategory } from "../../src/screens/builder/edits.ts";
import { groupBoard, placeGroups, type Group } from "../../src/screens/builder/grouping.ts";
import { rankNames } from "../../src/screens/shared/import/useCardNames.ts";
import { buildQuery, NO_FILTERS, searchFix } from "../../src/screens/builder/search-query.ts";

function card(name: string, typeLine: string, extra: Partial<CardData> & { oracleText?: string } = {}): CardData {
  const { oracleText = "", ...rest } = extra;
  return {
    id: `${name}-1`, oracleId: name, name, layout: "normal", faces: [{ name, manaCost: "", typeLine, oracleText, image: "", imageSmall: "", art: "" }],
    cmc: 1, colors: [], colorIdentity: [], producedMana: [], keywords: [], legalities: {}, set: "tst", setName: "Test", collectorNumber: "1", releasedAt: "2026-01-01", rarity: "common",
    artist: "", finishes: ["nonfoil"], prices: { usd: 1, usdFoil: null, eur: null }, gameChanger: false, edhrecRank: null, tokens: [], ...rest,
  };
}
const elf = card("Elf", "Creature — Elf", { producedMana: ["G"], oracleText: "{T}: Add {G}." });
const bear = card("Bear", "Creature — Bear", { cmc: 2 });
const forest = card("Forest", "Basic Land — Forest", { cmc: 0 });
const sphere = card("Sphere", "Artifact", { cmc: 3 });
const legend = card("Chief", "Legendary Creature — Elf", { cmc: 3 });
const all = [elf, bear, forest, sphere, { ...bear, id: "Bear-2" }, legend];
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

test("a drop that would change nothing is not offered", () => {
  const deck = [bear, forest, legend].reduce((next, item) => addCard(next, item), createDeck());
  const [own, land, chief] = deck.entries.map((entry) => entry.id);
  assert.equal(canPlace(deck, [own], "main", "creature", lookup), false);
  assert.equal(canPlace(deck, [own], "main", null, lookup), false);
  assert.equal(canPlace(deck, [own, land], "main", "Creature", lookup), true);
  assert.equal(canPlace(deck, [own], "side", "Creature", lookup), true);
  assert.equal(canPlace(deck, [own], "commander", null, lookup), false, "a bear can't lead a deck");
  assert.equal(canPlace(deck, [chief], "commander", null, lookup), true);
});

test("a first own category takes a card out of its type group", () => {
  assert.deepEqual(withCategory(["Creature"], "Ramp"), ["Ramp"]);
  assert.deepEqual(withCategory(["Ramp"], "Creature"), ["Ramp", "Creature"]);
  assert.deepEqual(withCategory([], "Ramp"), ["Ramp"]);
});

test("whole words rank above longer ones", () => {
  assert.deepEqual(rankNames(["Soliton", "Consol", "Sol Ring", "Sol Ring // Sol Ring", "Sol"], "sol"), ["Sol", "Sol Ring", "Soliton", "Consol"]);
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

test("categorize by role leaves existing categories alone", () => {
  let deck = createDeck({ format: "casual" });
  deck = addCard(deck, elf);
  deck = addCard(deck, forest);
  deck = addCard(deck, bear, { categories: ["Beaters"] });
  const result = categorizeByRole(deck, lookup);
  assert.equal(result.count, 2);
  assert.deepEqual(result.deck.entries.map((entry) => entry.categories), [["Ramp"], ["Land"], ["Beaters"]]);
});

const columnsOf = (names: readonly string[], heights: Record<string, number>, columns: number, before?: ReturnType<typeof placeGroups>) =>
  placeGroups(names.map((name): Group => ({ name, board: "main", byCategory: true, items: [], count: 0 })), columns, (group) => heights[group.name], before);
const at = (placement: ReturnType<typeof placeGroups>) => Object.fromEntries([...placement.at].map(([key, column]) => [key.slice(5), column]));

test("columns continue the shortest one", () => {
  assert.deepEqual(at(columnsOf(["a", "b", "c", "d"], { a: 300, b: 100, c: 100, d: 100 }, 2)), { a: 0, b: 1, c: 1, d: 1 });
});

test("groups keep their column while cards move, and start over when the layout itself changes", () => {
  const start = columnsOf(["a", "b", "c"], { a: 300, b: 100, c: 100 }, 2);
  const grown = columnsOf(["new", "a", "b", "c"], { new: 50, a: 100, b: 900, c: 100 }, 2, start);
  assert.deepEqual(at(grown), { a: 0, b: 1, c: 1, new: 0 });
  assert.deepEqual(at(columnsOf(["new", "a", "renamed", "c"], { new: 50, a: 900, renamed: 100, c: 100 }, 2, grown)).renamed, 1, "a new name keeps the place");
  assert.deepEqual(at(columnsOf(["a", "c"], { a: 900, c: 100 }, 2, start)), { a: 0, b: 1, c: 1 }, "an emptied group finds its place again");
  assert.deepEqual(at(columnsOf(["c", "a", "b"], { a: 300, b: 100, c: 100 }, 2, start)), { c: 0, a: 1, b: 0 });
  assert.equal(columnsOf(["a", "b", "c"], { a: 300, b: 100, c: 100 }, 3, start).at.get("main|c"), 2);
});

test("type groups become categories in the order they are shown, and new cards follow", () => {
  let deck = createDeck({ format: "casual" });
  for (const item of [forest, bear, sphere]) deck = addCard(deck, item);
  assert.equal(ownTypes(deck, "Ramp", lookup), deck);
  const names = (value: typeof deck) => groupBoard(value, "main", lookup, view).map((group) => group.name);
  const before = names(deck);
  deck = ownTypes(deck, "Land", lookup);
  assert.deepEqual(names(deck), before);
  assert.deepEqual(deck.categories.map((item) => item.name), ["Artifact", "Creature", "Land"]);
  deck = addCopies(deck, elf);
  assert.deepEqual(deck.entries.at(-1)!.categories, ["Creature"]);
  assert.deepEqual(categorizeByRole(deck, lookup).deck.entries.at(-1)!.categories, ["Ramp"], "a card filed under its type still gets a role");
  assert.deepEqual(names(placeEntries(deck, [deck.entries[2].id], "main", "Creature", lookup)), ["Creature", "Land"], "an empty type group goes away");
});

test("dropping a card on another type group leaves the order alone", () => {
  let deck = createDeck({ format: "casual" });
  for (const item of [forest, bear, sphere]) deck = addCard(deck, item);
  deck = placeEntries(deck, [deck.entries[2].id], "main", "Land", lookup);
  assert.deepEqual(deck.entries.map((entry) => entry.categories), [["Land"], ["Creature"], ["Land"]]);
  assert.deepEqual(groupBoard(deck, "main", lookup, view).map((group) => group.name), ["Creature", "Land"]);
  assert.deepEqual(addToGroup(createDeck({ format: "casual" }), sphere, "main", "Ramp", lookup).entries[0].categories, ["Ramp"]);
});

test("extra copies leave the sideboard first", () => {
  let deck = addCard(addCard(createDeck({ format: "casual" }), bear, { qty: 2, board: "side" }), all[4], { qty: 3 });
  deck = trimCopies(deck, deck.entries.map((entry) => entry.id), 4);
  assert.deepEqual(deck.entries.map((entry) => [entry.board, entry.qty]), [["side", 1], ["main", 3]]);
  assert.deepEqual(trimCopies(deck, deck.entries.map((entry) => entry.id), 1).entries.map((entry) => entry.board), ["main"]);
});

test("cards outside the commander's colors or the format are pointed out", () => {
  const deck = addCopies(createDeck(), legend);
  assert.equal(misfit(deck, { ...bear, colorIdentity: ["B"] }, lookup), "Off-color");
  assert.equal(misfit(deck, { ...bear, legalities: { commander: "banned" } }, lookup), "Banned");
  assert.equal(misfit(deck, { ...bear, legalities: { commander: "legal" } }, lookup), null);
  assert.equal(misfit(createDeck(), { ...bear, colorIdentity: ["B"] }, lookup), null, "no commander yet");
});

test("printings sort by price with unpriced ones last", () => {
  const list = [3, null, 1, null].map((usd, index) => ({ ...bear, id: String(index), prices: { ...bear.prices, usd } }));
  const ids = (by: "newest" | "cheap" | "dear") => sortPrintings(list, by, (item) => item.prices.usd).map((item) => item.id).join("");
  assert.deepEqual([ids("newest"), ids("cheap"), ids("dear")], ["0123", "2013", "0213"]);
});

test("search filters become one Scryfall query", () => {
  const context = { format: "commander", identity: ["G", "W"], pickCommander: false, currency: "usd" } as const;
  assert.equal(buildQuery({ ...NO_FILTERS, text: "elf or goblin" }, context), "(elf or goblin) f:commander id<=gw game:paper");
  assert.equal(buildQuery({ ...NO_FILTERS, fits: false, colors: ["G"], types: ["Creature", "Land"], manaValues: [7], maxPrice: "5" }, context), "c<=g -c:c (t:creature or t:land) mv>=7 usd<=5 game:paper");
  assert.equal(buildQuery(NO_FILTERS, { ...context, identity: [] }), "f:commander id<=c game:paper");
});

test("an open quote stays inside the player's text, and unreadable searches say what to change", () => {
  const context = { format: "commander", identity: null, pickCommander: false, currency: "usd" } as const;
  assert.equal(buildQuery({ ...NO_FILTERS, text: 'o:"draw a' }, context), 'o:"draw a" f:commander game:paper');
  assert.match(searchFix("(t:elf or t:goblin"), /Add \)/);
  assert.match(searchFix("t:elf)"), /Remove it/);
  assert.match(searchFix("???"), /plain card name/);
  assert.match(searchFix('o:"(draw" t:'), /plain card name/, "a quoted bracket is not the problem");
});
