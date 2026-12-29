import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseAction, resolvedStep } from "../../src/game/bot.ts";
import { countPhrase, effectivePT, hasKeyword, settle } from "../../src/game/text.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, must, put, table } from "./helpers.ts";

test("the highest instant or sorcery value includes X and countered spells, then expires", () => {
  const state = table();
  const source = put(state, 0, card({ name: "Conjurer", type: "Creature", pt: "2/2", text: "At the beginning of combat on your turn, if you've cast an instant or sorcery spell this turn, create an X/X blue and red Elemental creature token with flying and haste, where X is the greatest mana value among instant and sorcery spells you've cast this turn." }));
  must(state, 0, { type: "nextPhase" });
  assert.deepEqual(state.players[0].battlefield, [source.id]);
  for (const data of [C.fireball, C.bolt, C.wurm]) {
    const spell = put(state, 0, data, "hand");
    state.players[0].mana = { W: 0, U: 0, B: 0, R: 1, G: 2, C: 5 };
    must(state, 0, { type: "cast", card: spell.id, x: data === C.fireball ? 4 : 0 });
    must(state, 0, { type: "counterItem", item: state.stack[0].id });
  }
  assert.equal(countPhrase(state, 0, "spells you've cast this turn"), 3);
  must(state, 0, { type: "setPhase", phase: "main2" });
  must(state, 0, { type: "setPhase", phase: "combat" });
  const token = state.cards[state.players[0].battlefield[1]];
  assert.deepEqual(effectivePT(state, token), { power: 5, toughness: 5 });
  assert.ok(hasKeyword(state, token, "haste") && hasKeyword(state, token, "flying"));
  must(state, 0, { type: "endTurn" });
  assert.equal(countPhrase(state, 0, "spells you've cast this turn"), 0);
});

test("the entry trigger uses the entering creature's own toughness, even in a batch", () => {
  const state = table();
  put(state, 0, card({ name: "Healer", type: "Creature", pt: "1/1", text: "Whenever another creature you control enters, you gain life equal to that creature's toughness.\nAs long as you have at least 7 life more than your starting life total, creatures you control get +2/+2." }));
  const group = [C.centaur, C.spider].map((data) => put(state, 0, data, "hand"));
  const other = put(state, 1, C.bear, "hand");
  must(state, 1, { type: "move", cards: [other.id], to: "battlefield" });
  assert.equal(state.players[0].life, 20);
  must(state, 0, { type: "move", cards: group.map((c) => c.id), to: "battlefield" });
  assert.equal(state.players[0].life, 27);
  assert.equal(effectivePT(state, group[0])?.power, 5);
  assert.equal(effectivePT(state, other)?.power, 2);
  must(state, 0, { type: "life", seat: 0, delta: -1 });
  assert.equal(effectivePT(state, group[0])?.power, 3);
});

test("public entry, death and attack history survives leaving play and clears on the next turn", () => {
  const state = table();
  const elf = put(state, 0, C.elf, "hand");
  const check = (condition: string) => settle(viewFor(state, 1), "if " + condition + ", draw a card.", { seat: 0, triggered: true });
  must(state, 0, { type: "move", cards: [elf.id], to: "battlefield" });
  assert.equal(check("another elf entered the battlefield under your control this turn"), "draw a card.");
  assert.equal(check("another human entered the battlefield under your control this turn"), null);
  must(state, 0, { type: "move", cards: [elf.id], to: "graveyard" });
  assert.equal(check("a creature died this turn"), "draw a card.");
  assert.equal(check("a permanent left the battlefield under your control this turn"), "draw a card.");
  assert.equal(check("you attacked this turn"), null);
  const bear = put(state, 0, C.bear);
  must(state, 0, { type: "nextPhase" });
  must(state, 0, { type: "declareAttackers", attacks: [{ card: bear.id, target: { kind: "seat", seat: 1 } }] });
  assert.equal(check("you attacked this turn"), "draw a card.");
  must(state, 0, { type: "endTurn" });
  assert.equal(check("you attacked this turn"), null);
  assert.equal(check("a creature died this turn"), null);
});

test("a bot checks distinct powers after the counter, and humans choose their own target", () => {
  for (const kind of ["bot", "human"] as const) {
    const state = table("duel", { kinds: [kind, "bot"] });
    const mentor = put(state, 0, card({ name: "Teacher", type: "Creature", pt: "2/4", cost: "{5}", text: "Coven — At the beginning of combat on your turn, put a +1/+1 counter on up to one target creature you control. Then if you control three or more creatures with different powers, draw a card." }));
    put(state, 0, C.elf);
    put(state, 0, C.bear);
    const before = state.players[0].hand.length;
    must(state, 0, { type: "nextPhase" });
    assert.deepEqual(mentor.counters, {});
    assert.equal(state.players[0].hand.length, before);
    if (kind === "human") continue;
    const action = chooseAction(viewFor(state, 0), 0, () => 0)!;
    assert.equal(action.type, "activate");
    must(state, 0, action);
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    must(state, 0, resolvedStep(viewFor(state, 0), 0)!);
    assert.equal(mentor.counters["+1/+1"], 1);
    must(state, 0, resolvedStep(viewFor(state, 0), 0)!);
    assert.equal(state.players[0].hand.length, before + 1);
  }
});
