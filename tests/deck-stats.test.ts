import assert from "node:assert/strict";
import test from "node:test";
import { addCard, createDeck, updateCategory, type AddOptions } from "../src/deck/model.ts";
import { atLeast, exactly } from "../src/deck/odds.ts";
import { deckStats } from "../src/deck/stats.ts";
import type { Deck } from "../src/deck/types.ts";
import { card, fixtures } from "./cards-helpers.ts";

const lookup = (entry: { printingId: string }) => fixtures.find((item) => item.id === entry.printingId);
const build = (...items: [string, AddOptions?][]): Deck => items.reduce((deck, [name, options]) => addCard(deck, card(name), options), createDeck());
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

test("hypergeometric odds are exact", () => {
  near(exactly(1, 4, 2, 2), 4 / 6);
  near(atLeast(1, 60, 4, 7), 1 - (56 * 55 * 54 * 53 * 52 * 51 * 50) / (60 * 59 * 58 * 57 * 56 * 55 * 54));
  assert.equal(atLeast(0, 60, 4, 7), 1);
  assert.equal(atLeast(5, 60, 4, 60), 0);
  near(atLeast(4, 60, 4, 99), 1);
  assert.equal(atLeast(1, 0, 0, 7), 0);
});

test("curve, averages, types, colors and tokens", () => {
  const stats = deckStats(build(["Krenko, Mob Boss", { board: "commander" }], ["Mountain", { qty: 36 }], ["Command Tower"], ["Lightning Bolt"], ["Sol Ring"], ["Shivan Dragon"], ["Craterhoof Behemoth"], ["Bala Ged Recovery"], ["Counterspell", { board: "maybe" }]), lookup);
  assert.equal(stats.cards, 43);
  assert.equal(stats.lands, 37);
  assert.deepEqual(stats.curve.map((bucket) => [bucket.permanents, bucket.spells]), [[0, 0], [1, 1], [0, 0], [0, 1], [1, 0], [0, 0], [1, 0], [1, 0]]);
  assert.equal(stats.curve[1]!.byColor.R, 1);
  assert.equal(stats.curve[1]!.byColor.colorless, 1);
  near(stats.averageManaValue, (4 + 1 + 1 + 6 + 8 + 3) / 6);
  near(stats.averageWithLands, 23 / 43);
  const red = stats.colors.find((color) => color.color === "R")!;
  assert.deepEqual([red.pips, red.sources, red.landSources], [5, 37, 37]);
  near(red.byTurn[0]!.chance, atLeast(1, 42, 37, 8));
  assert.deepEqual(stats.colors.find((color) => color.color === "G")!.pips, 4);
  assert.deepEqual(stats.tokens.map((token) => [token.name, token.from]), [["Goblin", ["Krenko, Mob Boss"]]]);
  assert.equal(stats.types.find((type) => type.type === "Land")!.count, 37);
  near(stats.landOdds[2]!.byTurn[2]!.chance, atLeast(3, 42, 37, 10));
});

test("roles count player categories, show targets, and custom targets win", () => {
  let deck = build(["Sol Ring"], ["Grizzly Bears", { categories: ["Ramp"] }], ["Forest"]);
  assert.deepEqual(deckStats(deck, lookup).roles.find((role) => role.role === "Ramp"), { role: "Ramp", count: 2, target: 10 });
  deck = updateCategory(deck, "Ramp", { target: 12 });
  assert.equal(deckStats(deck, lookup).roles.find((role) => role.role === "Ramp")!.target, 12);
});

test("land suggestions are sensible", () => {
  const spells: [string, AddOptions][] = [["Shivan Dragon", { qty: 30 }], ["Murder", { qty: 33 }]];
  const suggested = deckStats(build(...spells), lookup).suggestedLands;
  assert.ok(suggested > 40 && suggested < 50, String(suggested));
  assert.ok(deckStats({ ...build(["Lightning Bolt", { qty: 40 }]), format: "modern" }, lookup).suggestedLands < 24);
});

test("prices follow the category and foil settings; parked cards leave the numbers", () => {
  const sol = card("Sol Ring").prices;
  const krenko = card("Krenko, Mob Boss").prices;
  let deck = build(["Sol Ring", { qty: 2, categories: ["Owned"] }], ["Krenko, Mob Boss", { foil: true }]);
  near(deckStats(deck, lookup).price.usd, 2 * sol.usd! + krenko.usdFoil!);
  deck = updateCategory(deck, "Owned", { inPrice: false });
  near(deckStats(deck, lookup).price.usd, krenko.usdFoil!);
  deck = updateCategory(deck, "Owned", { inDeck: false });
  assert.equal(deckStats(deck, lookup).cards, 1);
});

test("cards still loading are reported, an empty deck is all zeros", () => {
  assert.equal(deckStats(build(["Sol Ring"]), () => undefined).missing, 1);
  const empty = deckStats(createDeck(), lookup);
  assert.deepEqual([empty.cards, empty.averageManaValue, empty.suggestedLands, empty.goodOpeningHand], [0, 0, 0, 0]);
});

test("fetch lands count as sources; colors the deck does not use stay out", () => {
  const wilds = { ...card("Command Tower"), id: "wilds", oracleId: "wilds", producedMana: [], faces: [{ ...card("Command Tower").faces[0]!, oracleText: "{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle." }] };
  const foothills = { ...wilds, id: "fetch", oracleId: "fetch", faces: [{ ...wilds.faces[0]!, oracleText: "{T}, Pay 1 life, Sacrifice this land: Search your library for a Mountain or Forest card, put it onto the battlefield, then shuffle." }] };
  const deck = addCard(addCard(build(["Lightning Bolt"], ["Counterspell"], ["Command Tower"], ["Mountain"]), wilds), foothills);
  const stats = deckStats(deck, (entry) => [wilds, foothills].find((item) => item.id === entry.printingId) ?? lookup(entry));
  assert.deepEqual(stats.colors.map((item) => [item.color, item.landSources]), [["U", 2], ["R", 4]]);
});

test("only lands count for color odds, and Command Tower stays in the commander's colors", () => {
  const birds = { ...card("Grizzly Bears"), id: "birds", oracleId: "birds", producedMana: ["W", "U", "B", "R", "G"] as const };
  const deck = addCard(build(["Krenko, Mob Boss", { board: "commander" }], ["Command Tower"], ["Mountain"], ["Counterspell"]), birds);
  const stats = deckStats(deck, (entry) => (entry.printingId === "birds" ? birds : lookup(entry)));
  assert.deepEqual(stats.colors.map((item) => [item.color, item.sources, item.landSources]), [["U", 1, 0], ["R", 3, 2], ["G", 1, 0]]);
  assert.equal(stats.colors[0]!.byTurn[5]!.chance, 0);
});
