import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseAction, resolvedStep } from "../../src/game/bot.ts";
import { parseEffects } from "../../src/game/effects.ts";
import { landRules, permitted } from "../../src/game/table.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, must, put, refused, table } from "./helpers.ts";

const scout = card({ name: "Scout", type: "Creature — Elf", pt: "2/2", text: "At the beginning of combat on your turn, each Elf creature you control explores." });

test("a bot explores in order with its own view, revealing just the current card", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  const first = put(state, 0, scout);
  const second = put(state, 0, C.elf);
  const other = put(state, 0, C.bear);
  const land = put(state, 0, C.island, "library");
  put(state, 0, card({ name: "Top secret", type: "Creature", cost: "{1}", pt: "2/2" }), "library");
  const library = state.players[0].library;
  library.unshift(...library.splice(-2));
  must(state, 0, { type: "nextPhase" });
  const activate = chooseAction(viewFor(state, 0), 0, () => 0)!;
  assert.equal(activate.type, "activate");
  must(state, 0, activate);
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  const step = () => must(state, 0, resolvedStep(viewFor(state, 0), 0)!);
  step();
  assert.ok(!viewFor(state, 1).cards[land.id]);
  step();
  assert.ok(viewFor(state, 1).cards[land.id]);
  assert.ok(!JSON.stringify(viewFor(state, 1)).includes("Top secret"));
  step();
  step();
  assert.equal(land.zone, "hand");
  assert.ok(!viewFor(state, 1).cards[land.id]);
  step();
  assert.ok(!JSON.stringify(viewFor(state, null)).includes("Top secret"));
  step();
  step();
  step();
  assert.deepEqual(first.counters, {});
  assert.equal(second.counters["+1/+1"], 1);
  assert.deepEqual(other.counters, {});
  assert.equal(resolvedStep(viewFor(state, 0), 0), null);
});

test("a human keeps explore choices, including which creature goes first", () => {
  const state = table();
  const elf = put(state, 0, scout);
  put(state, 0, C.elf);
  const before = [...state.players[0].library];
  must(state, 0, { type: "nextPhase" });
  assert.deepEqual(state.players[0].library, before);
  assert.equal(viewFor(state, 0).players[0].library, null);
  assert.deepEqual(elf.counters, {});
  assert.equal(parseEffects("each elf creature you control explores twice.").modes[0].effects.length, 0);
});

test("playing from exile fires once for a cast or a land, never for an unrelated move", () => {
  const state = table();
  const source = put(state, 0, card({ name: "Castaway", type: "Creature", text: "At the beginning of your end step, exile the top card of your library. Until the end of your next turn, you may play that card.\nWhenever you play a card from exile, create a Treasure token." }));
  const land = put(state, 0, C.island, "library");
  const library = state.players[0].library;
  library.unshift(library.pop()!);
  must(state, 0, { type: "setPhase", phase: "end" });
  assert.deepEqual(permitted(state, 0), [land.id]);
  assert.deepEqual(permitted(state, 1), []);
  assert.deepEqual(state.players[0].battlefield, [source.id]);
  must(state, 0, { type: "endTurn" });
  must(state, 1, { type: "endTurn" });
  assert.deepEqual(permitted(state, 0), [land.id]);
  must(state, 0, { type: "playLand", card: land.id });
  assert.equal(state.players[0].battlefield.length, 3);
  assert.deepEqual(permitted(state, 0), []);
  const spell = put(state, 0, C.bear, "exile");
  must(state, 0, { type: "cast", card: spell.id, free: true });
  assert.equal(state.players[0].battlefield.length, 4);
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(state.players[0].battlefield.length, 5);
});

test("exile permissions expire on the actual next turn even with extra turns and extra land plays", () => {
  const state = table();
  const castaway = put(state, 0, card({ name: "Foresight", type: "Sorcery", cost: "{0}", text: "Exile the top two cards of your library. Until the end of your next turn, you may play those cards." }), "hand");
  must(state, 0, { type: "cast", card: castaway.id });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(permitted(state, 0).length, 2);
  must(state, 0, { type: "extraLand" });
  assert.equal(landRules(state, 0).drops, 2);
  assert.equal(landRules(state, 1).drops, 1);
  state.extraTurns = [0];
  must(state, 0, { type: "endTurn" });
  assert.equal(permitted(state, 0).length, 2);
  assert.equal(landRules(state, 0).drops, 1);
  must(state, 0, { type: "endTurn" });
  assert.deepEqual(permitted(state, 0), []);
  assert.ok(refused(state, 0, { type: "exileTop", count: -1, untilNextTurn: true }));
  assert.equal(parseEffects("exile the top card of your library. you may cast it without paying its mana cost.").modes[0].effects.length, 0);
});

test("reveal selections take only matching cards, even when none qualify", () => {
  for (const [text, lands, other] of [
    ["You may put a creature or land card from among them into your hand. Put the rest into your graveyard.", 1, C.growth],
    ["Put all land cards revealed this way into your hand and the rest into your graveyard.", 2, C.bear],
    ["You may put an artifact card from among them into your hand. Put the rest into your graveyard.", 0, C.bear],
  ] as const) {
    const state = table("duel", { kinds: ["bot", "bot"] });
    const spell = put(state, 0, card({ name: "Dig", type: "Sorcery", cost: "{0}", text: "Reveal the top three cards of your library. " + text }), "hand");
    const top = [C.forest, other, C.plains].map((c) => put(state, 0, c, "library"));
    const library = state.players[0].library;
    library.unshift(...library.splice(-3));
    must(state, 0, { type: "cast", card: spell.id });
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    for (let i = 0; i < 3; i++) {
      must(state, 0, resolvedStep(viewFor(state, 0), 0)!);
      if (i < 2) assert.ok(top.every((c) => !!viewFor(state, 1).cards[c.id] === (i === 1)));
    }
    assert.equal(top.filter((c) => c.zone === "hand").length, lands);
    assert.equal(top[1].zone, "graveyard");
    assert.equal(top.filter((c) => c.zone === "graveyard").length, 3 - lands);
  }
  assert.deepEqual(parseEffects("reveal the top three cards of your library. put one into your hand and exile the rest.").modes[0].effects, []);
});

test("playing from exile differs from a land moving from exile onto the battlefield", () => {
  const state = table();
  const watcher = (event: string) => put(state, 0, card({ name: "Watcher " + event.length, type: "Creature", pt: "1/1", text: "Whenever " + event + ", put a +1/+1 counter on this creature." }));
  const played = watcher("you play a card from exile");
  const entered = watcher("you cast a spell from exile or a land you control enters from exile");
  const counts = () => [played, entered].map((c) => c.counters["+1/+1"] ?? 0);
  const land = put(state, 0, C.forest, "exile");
  must(state, 0, { type: "move", cards: [land.id], to: "battlefield" });
  assert.deepEqual(counts(), [0, 1]);
  const other = put(state, 0, C.plains, "hand");
  must(state, 0, { type: "playLand", card: other.id });
  assert.deepEqual(counts(), [0, 1]);
  const spell = put(state, 0, C.bear, "exile");
  must(state, 0, { type: "cast", card: spell.id, free: true });
  assert.deepEqual(counts(), [1, 2]);
});
