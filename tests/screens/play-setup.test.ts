import test from "node:test";
import assert from "node:assert/strict";
import { STARTER_DECKS } from "../../src/deck/starters.ts";
import { findDeck, kindOf, type DeckKind } from "../../src/screens/shared/decks.ts";
import { cardStore } from "../../src/cards/store.ts";
import { library } from "../../src/deck/library.ts";
import { createDeck } from "../../src/deck/model.ts";
import { card } from "../net/helpers.ts";
import { createTable, oddDeck, planOf, withDeck, withMode, type Setup } from "../../src/screens/play/setup.ts";

const of = (kind: DeckKind) => STARTER_DECKS.filter((deck) => kindOf(deck) === kind).map((deck) => deck.id);
const [commander, , otherCommander] = of("commander");
const [, sixty] = of("sixty");
const kindIn = (setup: Setup) => kindOf(findDeck(setup.deck)!);
const start: Setup = { against: "bots", preset: "ffa", seats: 4, deck: commander, others: [null, otherCommander] };

test("a mode brings a deck that fits it, for every seat", () => {
  const duel = withMode(start, "duel", 4);
  assert.equal(kindIn(duel), "sixty");
  const plan = planOf(duel);
  assert.equal(plan.preset, "duel");
  assert.deepEqual(plan.others.map((id) => kindOf(findDeck(id)!)), ["sixty"]);
});

test("going back to a mode brings back its decks", () => {
  const duel = withDeck(withMode(start, "duel", 4), sixty);
  const back = withMode(duel, "ffa", 4);
  assert.equal(back.deck, commander);
  assert.deepEqual(back.others, start.others);
  assert.equal(withMode(back, "duel", 4).deck, sixty);
});

test("team modes keep a 60-card deck that was chosen there", () => {
  assert.equal(kindIn(withMode(withMode(start, "duel", 4), "2hg", 4)), "commander");
  const team = withDeck(withMode(start, "2hg", 4), sixty);
  assert.equal(team.preset, "2hg");
  assert.equal(withMode(team, "3hg", 4).deck, sixty);
});

test("choosing a deck of the other kind changes the mode", () => {
  assert.equal(withDeck(start, sixty).preset, "duel");
  assert.equal(withDeck(withDeck(start, sixty), commander).preset, "ffa");
});

test("only a deck the mode is not made for is called out", () => {
  const deck = (id: string) => findDeck(id)!;
  assert.equal(oddDeck("duel", deck(commander)), "Commander deck");
  assert.equal(oddDeck("ffa", deck(sixty)), "60-card deck");
  assert.equal(oddDeck("ffa", deck(commander)), null);
  assert.equal(oddDeck("pinnacle", deck(sixty)), null);
});

test("a table that could not open is not left running", { skip: !navigator.locks }, async (t) => {
  const elf = card("Elf");
  cardStore.put([elf], { persist: false });
  const deck = library.save({ ...createDeck({ format: "casual" }), entries: Array.from({ length: 501 }, (_, i) => ({ id: `e${i}`, printingId: elf.id, oracleId: elf.oracleId, name: "Elf", qty: 1, board: "main" as const, categories: [], foil: false, note: "" })) });
  Object.assign(globalThis, { location: { search: "?net=local" } });
  t.after(() => { delete (globalThis as { location?: unknown }).location; });
  await assert.rejects(createTable({ preset: "duel", mine: findDeck(deck.id)!, others: [deck.id] }, new AbortController().signal), /too big/);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual((await navigator.locks.query()).held, []);
});
