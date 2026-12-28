import assert from "node:assert/strict";
import test from "node:test";
import { estimateBracket } from "../../src/deck/bracket.ts";
import { captureGameDeck } from "../../src/deck/capture.ts";
import { checkDeck, copyLimit } from "../../src/deck/formats.ts";
import { addCard, createDeck, updateCategory, type AddOptions } from "../../src/deck/model.ts";
import type { Deck, FormatId } from "../../src/deck/types.ts";
import { card, fixtures } from "../cards/helpers.ts";

const lookup = (entry: { printingId: string }) => fixtures.find((item) => item.id === entry.printingId);
const build = (format: FormatId, ...items: [string, AddOptions?][]) => items.reduce((deck, [name, options]) => addCard(deck, card(name), options), createDeck({ format }));
const codes = (deck: Deck) => checkDeck(deck, lookup).map((issue) => issue.code).sort();
const KRENKO: [string, AddOptions] = ["Krenko, Mob Boss", { board: "commander" }];

test("a legal deck has no issues", () => {
  assert.deepEqual(codes(build("commander", KRENKO, ["Mountain", { qty: 99 }])), []);
  assert.deepEqual(codes(build("modern", ["Lightning Bolt", { qty: 4 }], ["Mountain", { qty: 56 }])), []);
  assert.deepEqual(codes(build("commander", KRENKO, ["Mountain", { qty: 99 }], ["Lurrus of the Dream-Den", { board: "side" }])), ["color-identity"], "a companion is no sideboard, but still has colors");
});

test("commander problems", () => {
  const deck = build("commander", KRENKO, ["Sol Ring", { qty: 2 }], ["Counterspell"], ["Mana Crypt"], ["Mountain", { qty: 96 }]);
  assert.deepEqual(codes(deck), ["banned", "color-identity", "copies", "size"]);
  assert.match(checkDeck(deck, lookup).find((issue) => issue.code === "size")!.message, /1 card too many: 101 of 100/);
  assert.deepEqual(codes(build("commander", ["Mountain", { qty: 100 }])), ["no-commander"]);
  assert.deepEqual(codes(build("commander", KRENKO, ["Thrasios, Triton Hero", { board: "commander" }], ["Mountain", { qty: 98 }])), ["bad-pair"]);
  assert.deepEqual(codes(build("commander", ["Grizzly Bears", { board: "commander" }], ["Forest", { qty: 99 }])), ["bad-commander"]);
});

test("sixty-card problems, and only unresolved lines are errors", () => {
  const deck: Deck = { ...build("vintage", ["Black Lotus", { qty: 2 }], ["Mountain", { qty: 50 }], ["Murder", { qty: 16, board: "side" }]), unresolved: [{ id: "u", raw: "x", qty: 1, query: "x", board: "main", categories: [], reason: "unknown", suggestions: [] }] };
  assert.deepEqual(codes(deck), ["copies", "restricted", "sideboard", "size", "unresolved"]);
  assert.deepEqual(checkDeck(deck, lookup).filter((issue) => issue.severity === "error").map((issue) => issue.code), ["unresolved"]);
  assert.deepEqual(codes(build("standard", ["Counterspell"], ["Island", { qty: 59 }])), ["not-legal"]);
});

test("cards that set their own copy limit", () => {
  assert.equal(copyLimit(card("Relentless Rats"), "commander"), Infinity);
  assert.equal(copyLimit(card("Nazgûl"), "commander"), 9);
  assert.equal(copyLimit(card("Wastes"), "commander"), Infinity);
  assert.equal(copyLimit(card("Sol Ring"), "commander"), 1);
});

test("cards kept outside the deck are not checked", () => {
  const deck = updateCategory(build("commander", KRENKO, ["Mountain", { qty: 99 }], ["Mana Crypt", { categories: ["Bench"] }], ["Counterspell", { board: "maybe" }]), "Bench", { inDeck: false });
  assert.deepEqual(codes(deck), []);
});

test("bracket estimate follows the published rules", () => {
  const bracket = (...names: string[]) => estimateBracket(build("commander", KRENKO, ...names.map((name): [string] => [name])), lookup);
  assert.equal(bracket("Sol Ring", "Time Warp").bracket, 2);
  assert.equal(bracket("Rhystic Study").bracket, 3);
  assert.equal(bracket("Rhystic Study", "Smothering Tithe", "Demonic Tutor", "Cyclonic Rift").bracket, 4);
  assert.equal(bracket("Chrome Mox").bracket, 4, "fast mana");
  assert.equal(bracket("Time Warp", "Temporal Manipulation").bracket, 4);
  assert.equal(bracket("Thassa's Oracle", "Demonic Consultation").bracket, 4);
  const denial = bracket("Armageddon");
  assert.deepEqual([denial.bracket, denial.name, denial.reasons], [5, "Unlimited", ["Mass land denial: Armageddon"]]);
  assert.doesNotMatch(bracket("Farewell", "Wrath of God").reasons.join(), /Mass land denial/);
});

test("capturing a deck for a game", () => {
  const deck = build("commander", KRENKO, ["Mountain", { qty: 98 }], ["Murder", { board: "side" }], ["Counterspell", { board: "maybe" }]);
  const copy = captureGameDeck(deck, lookup);
  assert.deepEqual([copy.commanders.length, copy.main[0]!.qty, copy.side[0]!.card.name], [1, 98, "Murder"]);
  assert.ok(copy.warnings.length > 0);
  assert.throws(() => captureGameDeck(deck, () => undefined), /loading/);
  assert.throws(() => captureGameDeck({ ...deck, unresolved: [{ id: "u", raw: "x", qty: 1, query: "x", board: "main", categories: [], reason: "unknown", suggestions: [] }] }, lookup), /unknown cards/);
  assert.throws(() => captureGameDeck(createDeck(), lookup), /no cards/);
});
