import assert from "node:assert/strict";
import { test } from "node:test";
import { resolvedStep } from "../../src/game/bot.ts";
import { parseEffects } from "../../src/game/effects.ts";
import { countPhrase, effectivePT, hasKeyword, restrictions, settle } from "../../src/game/text.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, must, put, table } from "./helpers.ts";

test("each entry uses X, but Ravenous only draws starting at five", () => {
  for (const x of [1, 4, 5, 7]) {
    const state = table("duel");
    const hydra = put(state, 0, card({ name: "Hungry", type: "Creature", cost: "{X}", pt: "0/0", text: "Ravenous" }), "hand");
    state.players[0].mana.C = x;
    const before = state.players[0].library.length;
    must(state, 0, { type: "cast", card: hydra.id, x });
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    assert.equal(hydra.counters["+1/+1"], x);
    assert.equal(state.players[0].library.length, before - Number(x >= 5));
    must(state, 0, { type: "move", cards: [hydra.id], to: "graveyard" });
    must(state, 0, { type: "move", cards: [hydra.id], to: "battlefield" });
    assert.deepEqual(hydra.counters, {});
  }
});

test("counted entries use the board before entry and the controller's command casts", () => {
  const state = table();
  put(state, 1, C.rhys, "command", { isCommander: true, commanderCasts: 8 });
  const commander = put(state, 0, card({ name: "Veteran", type: "Creature", cost: "{0}", pt: "1/1", text: "Vigor — This creature enters with two +1/+1 counters on it for each time you've cast your commander from the command zone this game.\nWhen this creature enters, create a 1/1 white Human creature token for each time you've cast a commander from the command zone this game." }), "command", { isCommander: true, commanderCasts: 1 });
  state.players[0].mana.C = 2;
  must(state, 0, { type: "cast", card: commander.id });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(commander.counters["+1/+1"], 4);
  assert.equal(state.players[0].battlefield.length, 3);
  const next = put(state, 0, card({ name: "Measure", type: "Creature", text: "This creature enters with X +1/+1 counters on it, where X is the greatest power among other creatures you control.", pt: "7/7" }), "hand");
  must(state, 0, { type: "move", cards: [next.id], to: "battlefield" });
  assert.equal(next.counters["+1/+1"], 5);
});

test("other creatures enter with bonuses only from active, matching sources", () => {
  const state = table();
  const lord = put(state, 0, card({ name: "Captain", type: "Creature — Elf", text: "Each other Elf you control enters with an additional +1/+1 counter on it for each Elf you already control." }));
  put(state, 1, C.elf);
  const next = put(state, 0, C.elf, "hand");
  must(state, 0, { type: "move", cards: [next.id], to: "battlefield" });
  assert.equal(next.counters["+1/+1"], 1);
  lord.phasedOut = true;
  const other = put(state, 0, C.elf, "hand");
  must(state, 0, { type: "move", cards: [other.id], to: "battlefield" });
  assert.deepEqual(other.counters, {});
});

test("counter filters qualify the right static ability, death and draw", () => {
  const state = table();
  put(state, 0, card({ name: "Path", type: "Enchantment", text: "Creatures you control with +1/+1 counters on them can't be blocked.\nEach creature you control with a +1/+1 counter on it has flying.\nWhenever a creature you control with a counter on it dies, draw a card." }));
  const elf = put(state, 0, C.elf, "battlefield", { counters: { "+1/+1": 1 } });
  const bear = put(state, 0, C.bear, "battlefield", { counters: { Vigilance: 1 } });
  const other = put(state, 1, C.elf, "battlefield", { counters: { "+1/+1": 1 } });
  assert.ok(hasKeyword(state, elf, "flying") && restrictions(state, elf).unblockable);
  assert.ok(!hasKeyword(state, bear, "flying") && !restrictions(state, other).unblockable);
  assert.equal(settle(state, "draw a card for each creature you control with a +1/+1 counter on it.", { seat: 0 }), "draw 1 cards.");
  const before = state.players[0].hand.length;
  must(state, 1, { type: "move", cards: [other.id], to: "graveyard" });
  must(state, 0, { type: "move", cards: [bear.id], to: "graveyard" });
  assert.equal(state.players[0].hand.length, before + 1);
});

test("experience grows the permanent and scales a targeted ability without choosing for a human", () => {
  const state = table();
  const source = put(state, 0, card({ name: "Mentor", type: "Creature", pt: "1/1", text: "Whenever a creature you control with power 2 or less enters, you get an experience counter.\nThis creature gets +1/+1 for each experience counter you have.\nAt the beginning of combat on your turn, put X +1/+1 counters on another target creature you control, where X is the number of experience counters you have." }));
  const bear = put(state, 0, C.bear, "hand");
  const wurm = put(state, 0, C.wurm, "hand");
  must(state, 0, { type: "move", cards: [bear.id, wurm.id], to: "battlefield" });
  assert.equal(state.players[0].counters.Experience, 1);
  assert.equal(effectivePT(state, source)?.power, 2);
  must(state, 0, { type: "nextPhase" });
  assert.deepEqual(bear.counters, {});
  assert.deepEqual(wurm.counters, {});
});

test("stars count distinct card types, colors, life and only the specified graveyards", () => {
  const state = table();
  const star = put(state, 0, card({ name: "Star", type: "Creature", pt: "*/1+*", text: "This creature's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1." }));
  put(state, 0, C.bear, "graveyard");
  put(state, 1, C.bear, "graveyard");
  put(state, 1, C.pacifism, "graveyard");
  put(state, 0, C.rhys);
  put(state, 0, C.elf);
  assert.deepEqual(effectivePT(state, star), { power: 2, toughness: 3 });
  assert.equal(countPhrase(state, 0, "color among permanents you control"), 2);
  assert.equal(countPhrase(state, 0, "your life total"), 20);
  assert.equal(countPhrase(state, 0, "cards in your opponents' graveyards"), 2);
  assert.equal(countPhrase(state, 0, "cards in the chosen player's graveyard"), null);
});

test("a bot creates every distinct token in a list through valid actions", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  const spell = put(state, 0, card({ name: "Pack", type: "Sorcery", cost: "{0}", text: "Create a 1/1 green Wolf creature token, a 2/2 green Bear creature token, and a 3/3 green Beast creature token." }), "hand");
  must(state, 0, { type: "cast", card: spell.id });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  for (let i = 0; i < 3; i++) must(state, 0, resolvedStep(viewFor(state, 0), 0)!);
  assert.deepEqual(state.players[0].battlefield.map((id) => effectivePT(state, state.cards[id])?.power), [1, 2, 3]);
  assert.equal(parseEffects("create a 1/1 green wolf creature token and a mystery token.").modes[0].effects.length, 0);
});

test("command zone casts remain public when a commander is hidden", () => {
  const state = table();
  let commander = put(state, 0, C.rhys, "hand", { isCommander: true, commanderCasts: 2 });
  put(state, 0, C.drana, "command", { isCommander: true, commanderCasts: 1 });
  const phrase = "times you've cast a commander from the command zone this game";
  for (const to of ["library", "battlefield"] as const) {
    for (const viewer of [0, 1, null]) {
      const view = viewFor(state, viewer);
      assert.equal(countPhrase(view, 0, phrase), 3);
      if (viewer !== 0) assert.ok(!view.cards[commander.id] && !view.defs[commander.defId]);
    }
    if (to === "battlefield") must(state, 0, { type: "search", open: true });
    must(state, 0, { type: "move", cards: [commander.id], to });
    commander = Object.values(state.cards).find((c) => c.defId === commander.defId)!;
  }
  assert.equal(countPhrase(viewFor(state, 1), 0, phrase), 3);
});

test("a number of tokens equal to a known count keeps the printed stats and abilities", () => {
  const state = table("ffa");
  const text = "Create a number of 3/3 green Beast creature tokens with trample equal to the number of opponents you have.";
  const spell = put(state, 0, card({ name: "Herd", type: "Sorcery", cost: "{0}", text }), "hand");
  must(state, 0, { type: "cast", card: spell.id });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(state.players[0].battlefield.length, 3);
  for (const id of state.players[0].battlefield) {
    assert.ok(hasKeyword(state, state.cards[id], "trample"));
    assert.equal(effectivePT(state, state.cards[id])?.power, 3);
  }
  const unknown = "create a number of treasure tokens equal to the result.";
  assert.equal(settle(state, unknown, { seat: 0 }), unknown);
});
