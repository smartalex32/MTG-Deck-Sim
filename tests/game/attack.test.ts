import assert from "node:assert/strict";
import { test } from "node:test";
import { activation, chooseAttacks, playBotStep } from "../../src/game/bot.ts";
import { commanderKey } from "../../src/game/combat.ts";
import { applyInPlace } from "../../src/game/engine.ts";
import { manaSources } from "../../src/game/mana.ts";
import { effectivePT, triggers } from "../../src/game/text.ts";
import type { GameState } from "../../src/game/types.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, must, put, table } from "./helpers.ts";

const bots = () => table("duel", { kinds: ["bot", "bot"], rules: { commanderDamage: 21 } });
const step = (state: GameState) => {
  const result = playBotStep(state, applyInPlace, () => 0.5);
  assert.ok(result);
  assert.equal(result.refused, 0);
  return result.action;
};

test("an open commander hit can win through a high life total and a planeswalker", () => {
  const state = bots();
  const lead = put(state, 0, C.drake, "battlefield", { isCommander: true });
  const walker = put(state, 1, C.walker, "battlefield", { counters: { Loyalty: 2 } });
  const foe = state.players[1];
  foe.life = 150;
  foe.commanderDamage["0:Other commander"] = 20;
  const attacks = () => chooseAttacks(viewFor(state, 0), 0, "normal");
  assert.deepEqual(attacks(), [{ card: lead.id, target: { kind: "card", id: walker.id } }]);
  foe.commanderDamage[commanderKey(state, lead)] = 19;
  assert.deepEqual(attacks(), [{ card: lead.id, target: { kind: "seat", seat: 1 } }]);
  state.rules.commanderDamage = 0;
  assert.equal(attacks()[0].target.kind, "card");
});

test("keep the only blocker back when an opposing commander can win on the return attack", () => {
  const state = bots();
  put(state, 0, C.drake);
  const rival = put(state, 1, C.bear, "battlefield", { isCommander: true });
  const attacks = () => chooseAttacks(viewFor(state, 0), 0, "normal");
  assert.equal(attacks().length, 1);
  state.players[0].commanderDamage[commanderKey(state, rival)] = 19;
  assert.deepEqual(attacks(), []);
});

test("a profitable attack comes before tapping to make creatures that must wait a turn", () => {
  for (const [keyword, token, blocked, defer] of [["", "", false, true], ["Vigilance", "", false, false], ["", " with haste", false, false], ["", "", true, false]] as const) {
    const state = bots();
    const text = `{T}: Create two 1/1 white Soldier creature tokens${token}.`;
    const maker = put(state, 0, card({ name: "Recruiter", type: "Creature", pt: "2/2", text: `${keyword}\n${text}` }));
    if (blocked) put(state, 1, C.wurm);
    const use = () => {
      const view = viewFor(state, 0);
      return activation(view, 0, manaSources(view, 0));
    };
    assert.equal(use() === null, defer);
    state.phase = "main2";
    assert.deepEqual(use(), { type: "activate", card: maker.id, text });
  }
});

test("an attack pump resolves before the first seat chooses blockers", () => {
  const state = bots();
  must(state, 0, { type: "endTurn" });
  const leader = put(state, 1, card({ name: "Leader", type: "Creature", pt: "2/2", text: "Whenever this creature attacks, other attacking creatures you control get +2/+2 until end of turn." }));
  const scout = put(state, 1, C.elf);
  const home = put(state, 1, C.bear);
  put(state, 0, C.bear);
  must(state, 1, { type: "declareAttackers", attacks: [leader, scout].map(({ id }) => ({ card: id, target: { kind: "seat", seat: 0 } })) });
  assert.equal(step(state).type, "activate");
  for (let i = 0; i < 10 && state.blocksDone.length === 0; i++) step(state);
  assert.deepEqual(state.blocksDone, [0]);
  assert.deepEqual([leader, scout, home].map((c) => effectivePT(state, c)?.power), [2, 3, 2]);
});

test("annihilator asks only the defender and leaves the choice of sacrifices to them", () => {
  const state = table("duel", { kinds: ["bot", "human"] });
  const source = put(state, 0, card({ name: "Invader", type: "Creature", pt: "4/4", text: "Flying, annihilator 2" }));
  const hidden = put(state, 1, card({ name: "Private card", type: "Creature" }), "hand");
  for (let i = 0; i < 3; i++) put(state, 1, C.forest);
  must(state, 0, { type: "declareAttackers", attacks: [{ card: source.id, target: { kind: "seat", seat: 1 } }] });
  assert.equal(step(state).type, "activate");
  assert.equal(step(state).type, "resolve");
  assert.equal(step(state).type, "demand");
  const [ask] = state.waiting!;
  assert.deepEqual([ask.seat, ask.kind, ask.count], [1, "sacrifice", 2]);
  assert.equal(state.players[1].battlefield.length, 3);
  for (const seat of [0, null]) {
    const view = viewFor(state, seat);
    assert.equal(view.cards[hidden.id], undefined);
    assert.ok(!JSON.stringify(view).includes("Private card"));
  }
  must(state, 1, { type: "answerTrigger", id: ask.id, targets: state.players[1].battlefield.slice(1).map((id) => ({ kind: "card", id })) });
  assert.equal(state.players[1].battlefield.length, 1);
});

test("conditional or variable attack keywords stay manual", () => {
  const state = bots();
  const source = put(state, 0, card({ name: "Variable", type: "Creature", pt: "2/2", text: "Annihilator X\nAs long as you control an artifact, this creature has annihilator 2." }));
  must(state, 0, { type: "declareAttackers", attacks: [{ card: source.id, target: { kind: "seat", seat: 1 } }] });
  assert.deepEqual(triggers(state, "attack"), []);
});

test("mana tokens keep their ability, but only bots automatically spend them and only as needed", () => {
  for (const kind of ["human", "bot"] as const) for (const join of [" with", ". They have"]) {
    const state = table("duel", { kinds: [kind, "human"], rules: { autoSteps: true } });
    const spell = put(state, 0, card({ name: "Hatch", type: "Sorcery", cost: "{0}", text: `Create two 1/1 colorless Drone creature tokens${join} "Sacrifice this token: Add {C}."` }), "hand");
    must(state, 0, { type: "cast", card: spell.id });
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    if (kind === "bot") assert.equal(step(state).type, "createToken");
    const me = state.players[0];
    const [a, b] = me.battlefield.map((id) => state.cards[id]);
    assert.equal(state.defs[a.defId].faces[0].oracleText, "Sacrifice this token: Add {C}.");
    a.tapped = true;
    assert.equal(manaSources(viewFor(state, 0), 0).length, kind === "bot" ? 2 : 0);
    if (kind === "human") continue;
    const land = put(state, 0, C.forest);
    const sink = put(state, 0, card({ name: "Sink", type: "Artifact", cost: "{1}{C}" }), "hand");
    must(state, 0, { type: "cast", card: sink.id });
    assert.equal(land.tapped, true);
    assert.equal(me.battlefield.filter((id) => id === a.id || id === b.id).length, 1);
  }
});

test("optional tokens and tokens with an additional cost stay manual for people", () => {
  for (const text of [
    'You may create a 0/1 colorless Drone creature token. It has "Sacrifice this token: Add {C}."',
    'Create a 0/1 colorless Drone creature token with "Pay 1 life, Sacrifice this token: Add {C}."',
  ]) {
    const state = table();
    const spell = put(state, 0, card({ name: "Offer", type: "Sorcery", text, cost: "{0}" }), "hand");
    must(state, 0, { type: "cast", card: spell.id });
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    assert.equal(state.players[0].battlefield.length, 0);
    assert.ok(!state.resolved?.applied);
  }
});
