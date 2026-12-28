import assert from "node:assert/strict";
import test from "node:test";
import * as model from "../../src/deck/model.ts";
import type { CardLookup, Deck } from "../../src/deck/types.ts";
import type { CardData } from "../../src/cards/types.ts";
import { card, fixtureStore, fixtures } from "../cards/helpers.ts";
import { deckToText, replaceFromText } from "../../src/deck/text-edit.ts";

const alt = (name: string): CardData => ({ ...card(name), id: `alt-${name}`, set: "alt", finishes: ["nonfoil"] });
const lookup: CardLookup = (entry) => fixtures.find((item) => item.id === entry.printingId) ?? fixtures.find((item) => item.oracleId === entry.oracleId);
const show = (deck: Deck) => deck.entries.map((entry) => `${entry.qty} ${entry.name} ${entry.board}${entry.foil ? " foil" : ""}${entry.printingId.startsWith("alt") ? " alt" : ""}`);
const build = (...items: [string, model.AddOptions?][]) => items.reduce((deck, [name, options]) => model.addCard(deck, card(name), options), model.createDeck());
const idOf = (deck: Deck, name: string) => deck.entries.find((entry) => entry.name.startsWith(name))!.id;

test("adding merges the same printing and keeps the input untouched", () => {
  const one = build(["Forest", { qty: 3 }]);
  const two = model.addCard(one, card("Forest"), { qty: 2 });
  assert.deepEqual([show(one), show(two)], [["3 Forest main"], ["5 Forest main"]]);
  assert.deepEqual(show(model.addCard(two, alt("Forest"))), ["5 Forest main", "1 Forest main alt"]);
  assert.deepEqual(show(model.setQty(two, two.entries[0]!.id, 0)), []);
});

test("some copies can change printing, finish or board", () => {
  const deck = build(["Forest", { qty: 5 }]);
  const id = deck.entries[0]!.id;
  const split = model.setPrinting(deck, id, alt("Forest"), 2);
  assert.deepEqual(show(split), ["3 Forest main", "2 Forest main alt"]);
  assert.deepEqual(show(model.setPrinting(split, id, alt("Forest"))), ["5 Forest main alt"], "joins again");
  assert.deepEqual(show(model.setFoil(deck, id, true, 1)), ["4 Forest main", "1 Forest main foil"]);
  assert.deepEqual(show(model.setPrinting(model.setFoil(deck, id, true), id, alt("Forest"))), ["5 Forest main alt"], "drops a finish the printing lacks");
  assert.deepEqual(show(model.moveBoard(deck, id, "side", 2)), ["3 Forest main", "2 Forest side"]);
});

test("categories rename, join and disappear everywhere", () => {
  let deck = build(["Sol Ring", { categories: ["Ramp"] }], ["Murder", { categories: ["Kill", "ramp"] }]);
  assert.deepEqual(deck.categories.map((category) => category.name), ["Ramp", "Kill"]);
  deck = model.renameCategory(deck, "Kill", "Removal");
  assert.deepEqual(deck.entries[1]!.categories, ["Removal", "ramp"]);
  deck = model.renameCategory(deck, "Removal", "Ramp");
  assert.deepEqual([deck.categories.length, deck.entries[1]!.categories], [1, ["Ramp"]]);
  deck = model.updateCategory(deck, "ramp", { inDeck: false, target: 9 });
  assert.equal(model.deckSize(deck), 0);
  deck = model.removeCategory(deck, "Ramp");
  assert.deepEqual([model.deckSize(deck), deck.categories, deck.entries[0]!.categories], [2, [], []]);
});

test("commanders replace each other unless they pair up", () => {
  let deck = build(["Thrasios, Triton Hero"], ["Tymna the Weaver"], ["Krenko, Mob Boss"]);
  deck = model.setCommander(deck, idOf(deck, "Thrasios"), lookup);
  deck = model.setCommander(deck, idOf(deck, "Tymna"), lookup);
  assert.deepEqual(show(deck), ["1 Thrasios, Triton Hero commander foil", "1 Tymna the Weaver commander foil", "1 Krenko, Mob Boss main"]);
  deck = model.setCommander(deck, idOf(deck, "Krenko"), lookup);
  assert.deepEqual(show(deck), ["1 Thrasios, Triton Hero main foil", "1 Tymna the Weaver main foil", "1 Krenko, Mob Boss commander"]);
  deck = model.unsetCommander(deck, idOf(deck, "Krenko"));
  assert.ok(deck.entries.every((entry) => entry.board === "main"));
});

test("who can lead a deck", () => {
  const can = (name: string) => model.canBeCommander(card(name));
  for (const name of ["Krenko, Mob Boss", "Shorikai, Genesis Engine", "The Seriema", "Daretti, Scrap Savant", "Grist, the Hunger Tide", "Raised by Giants"]) assert.equal(can(name), true, name);
  for (const name of ["Jace Beleren", "The Eternity Elevator", "Grizzly Bears", "Elspeth, Sun's Champion", "Forest"]) assert.equal(can(name), false, name);
  assert.equal(model.canBeCommander(card("Jace Beleren"), "oathbreaker"), true);
});

test("who can lead together", () => {
  const pair = (a: string, b: string) => model.canPair(card(a), card(b)) && model.canPair(card(b), card(a));
  assert.equal(pair("Thrasios, Triton Hero", "Tymna the Weaver"), true);
  assert.equal(pair("Pir, Imaginative Rascal", "Toothy, Imaginary Friend"), true);
  assert.equal(pair("Pir, Imaginative Rascal", "Tymna the Weaver"), false);
  assert.equal(pair("Wilson, Refined Grizzly", "Raised by Giants"), true);
  assert.equal(pair("Krenko, Mob Boss", "Raised by Giants"), false);
  assert.equal(pair("The Tenth Doctor", "Rose Tyler"), true);
  assert.equal(pair("Cecily, Haunted Mage", "Tymna the Weaver"), false, "Friends forever only pairs with itself");
  assert.equal(model.canPair(card("Jace Beleren"), card("Impulse"), "oathbreaker"), true);
});

test("unresolved lines become cards with their quantity, board and categories", () => {
  const deck: Deck = { ...model.createDeck(), unresolved: [{ id: "u", raw: "3 Sol Rng", qty: 3, query: "Sol Rng", board: "side", categories: ["Ramp"], reason: "unknown", suggestions: [] }] };
  const fixed = model.resolveUnresolved(deck, "u", card("Sol Ring"));
  assert.deepEqual([show(fixed), fixed.unresolved, fixed.entries[0]!.categories], [["3 Sol Ring side"], [], ["Ramp"]]);
  assert.equal(model.dropUnresolved(deck, "u").unresolved.length, 0);
});

test("a copy of a deck is independent", () => {
  const deck = build(["Forest"]);
  const copy = model.duplicateDeck(deck);
  assert.notEqual(copy.id, deck.id);
  assert.equal(copy.name, "New deck copy");
});

test("editing as text keeps printings, categories and ids", async () => {
  const store = fixtureStore();
  store.put([alt("Forest"), ...fixtures]);
  let deck = build(["Krenko, Mob Boss", { categories: ["Ramp"], foil: true }], ["Forest", { qty: 4 }], ["Murder"], ["Island", { board: "side" }]);
  deck = model.setPrinting(deck, idOf(deck, "Forest"), alt("Forest"), 3);
  assert.deepEqual(show(await replaceFromText(deck, deckToText(deck), store)).sort(), show(deck).sort(), "no edit, no change");

  const text = deckToText(deck).replace("4 Forest", "2 Forest\n3 Lightning Bolt\n1 Nonsense Card").replace("1 Murder\n", "").replace("1 Island", "1 Island\n1 Krenko, Mob Boss");
  const next = await replaceFromText(deck, text, store);
  assert.deepEqual(show(next).sort(), ["1 Forest main", "1 Forest main alt", "1 Island side", "1 Krenko, Mob Boss main foil", "1 Krenko, Mob Boss side foil", "3 Lightning Bolt main"]);
  assert.deepEqual(next.entries.find((entry) => entry.name === "Krenko, Mob Boss")!.categories, ["Ramp"]);
  assert.equal(idOf(next, "Krenko"), idOf(deck, "Krenko"));
  assert.deepEqual(next.unresolved.map((line) => line.query), ["Nonsense Card"]);
  assert.deepEqual(show(await replaceFromText(build(["Krenko, Mob Boss"]), "Commander\n1 Krenko, Mob Boss", store)), ["1 Krenko, Mob Boss commander"]);
});
