// Cards that ask their player for something of their own: what enters, what resolves, and what is played from elsewhere.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { effectivePT, keywordsOf } from "../../src/game/text.ts";
import { faceOf } from "../../src/game/table.ts";
import { castCost, isPlayable, manaChoices, payment } from "../../src/game/mana.ts";
import { createSession, parseSaved } from "../../src/game/session.ts";
import type { Action, GameCard, GameState, Seat, TargetRef } from "../../src/game/types.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, checkInvariants, lands, must, put, refused, table } from "./helpers.ts";

const CARDS = (JSON.parse(readFileSync(new URL("./drain-deck.json", import.meta.url), "utf8")) as Parameters<typeof card>[0][]).map(card);
const real = (name: string) => CARDS.find((data) => data.name.startsWith(name)) ?? assert.fail(name);
const who = (seat: Seat): TargetRef => ({ kind: "seat", seat });
const at = (...cards: GameCard[]): TargetRef[] => cards.map(({ id }) => ({ kind: "card", id }));
const life = (state: GameState) => state.players.map((p) => p.life);
const named = (state: GameState, name: string) => Object.values(state.cards).find((each) => state.defs[each.defId]?.name.startsWith(name))!;

const top = (state: GameState, seat: Seat = 0) => must(state, seat, { type: "resolve", item: state.stack.at(-1)!.id });
function cast(state: GameState, name: string, more: Partial<Extract<Action, { type: "cast" }>> = {}): GameCard {
  const { id } = put(state, 0, real(name), "hand");
  must(state, 0, { type: "cast", card: id, free: true, ...more });
  top(state);
  return named(state, name);
}
const ask = (state: GameState, seat: Seat = 0) => state.waiting?.find((item) => item.seat === seat) ?? assert.fail("nothing asked");
const answer = (state: GameState, more: Partial<Extract<Action, { type: "answerTrigger" }>> = {}, seat: Seat = 0) => must(state, seat, { type: "answerTrigger", id: ask(state, seat).id, ...more });
const main = (state: GameState) => { state.phase = "main1"; return state; };

test("Chrome Mox gives the colors of the card exiled with it", () => {
  const state = main(table("duel"));
  const rats = put(state, 0, C.rats, "hand");
  const land = put(state, 0, C.swamp, "hand");
  const mox = cast(state, "Chrome Mox");
  assert.deepEqual(manaChoices(state, mox), []);
  assert.match(refused(state, 0, { type: "answerTrigger", id: ask(state).id, targets: at(land) }), /one of those/);
  answer(state, { targets: at(rats) });
  assert.equal(named(state, "Typhoid Rats").zone, "exile");
  assert.deepEqual(manaChoices(state, mox), ["B"]);
  const empty = main(table("duel"));
  assert.deepEqual(manaChoices(empty, cast(empty, "Chrome Mox")), []);
  assert.ok(!empty.waiting?.length || ask(empty).how === "imprint");
});

test("Mox Diamond and Lake of the Dead want something for staying", () => {
  const state = main(table("duel"));
  for (const id of [...state.players[0].hand]) if (state.defs[state.cards[id].defId].faces[0].typeLine.includes("Land")) must(state, 0, { type: "move", cards: [id], to: "exile" });
  cast(state, "Mox Diamond");
  assert.equal(named(state, "Mox Diamond").zone, "graveyard", "no land to discard");

  const two = main(table("duel"));
  const land = put(two, 0, C.swamp, "hand");
  const mox = cast(two, "Mox Diamond");
  assert.equal(mox.tapped, true);
  answer(two, { targets: at(land) });
  assert.equal(two.cards[mox.id].tapped, false);
  assert.equal(two.players[0].graveyard.length, 1);

  const three = main(table("duel"));
  const swamp = put(three, 0, C.swamp);
  must(three, 0, { type: "playLand", card: put(three, 0, real("Lake of the Dead"), "hand").id });
  answer(three, { targets: at(swamp) });
  assert.deepEqual([named(three, "Lake").zone, named(three, "Lake").tapped, three.players[0].graveyard.length], ["battlefield", false, 1]);
  put(three, 0, C.swamp);
  three.players[0].landsPlayed = 0;
  must(three, 0, { type: "move", cards: [named(three, "Lake").id], to: "hand" });
  must(three, 0, { type: "playLand", card: named(three, "Lake").id });
  answer(three, { skip: true });
  assert.equal(named(three, "Lake").zone, "graveyard");
});

test("Gemstone Caverns begins the game for whoever goes second", () => {
  const state = table("duel");
  const first = state.active;
  const second: Seat = first === 0 ? 1 : 0;
  for (const seat of [first, second]) put(state, seat, real("Gemstone Caverns"), "hand");
  const rats = put(state, second, C.rats, "hand");
  state.status = "mulligan";
  state.turn = 0;
  for (const player of state.players) player.kept = false;
  must(state, first, { type: "keep", bottom: [] });
  must(state, second, { type: "keep", bottom: [] });
  assert.equal(state.waiting?.length, 1);
  assert.equal(ask(state, second).how, "begin");
  answer(state, { targets: at(rats) }, second);
  const cavern = state.cards[state.players[second].battlefield[0]];
  assert.equal(cavern.counters.Luck, 1);
  assert.equal(manaChoices(state, cavern).length, 5);
  assert.equal(state.players[second].exile.length, 1);
});

test("Braids: everyone else matches the sacrifice or pays for it", () => {
  const state = main(table("ffa", { seats: 4 }));
  put(state, 0, real("Braids"));
  const rats = put(state, 0, C.rats);
  const bear = put(state, 1, C.bear);
  put(state, 2, C.forest);
  const before = life(state);
  const hand = state.players[0].hand.length;
  must(state, 0, { type: "endTurn" });
  assert.equal(state.phase, "end");
  assert.equal(ask(state).how, "offer");
  answer(state, { targets: at(rats) });
  // Seats 2 and 3 have no creature to give up.
  assert.equal(state.players[0].hand.length, hand + 2);
  answer(state, { targets: at(bear) }, 1);
  assert.deepEqual(life(state), [before[0], before[1], before[2] - 2, before[3] - 2]);
  must(state, 0, { type: "endTurn" });
  assert.equal(state.active, 1);
  assert.equal(state.waiting, undefined);
});

test("Agadeem's Awakening returns creatures of different mana values", () => {
  const state = main(table("duel"));
  const [rats, rats2, vampire, angel] = [C.rats, C.rats, C.vampire, C.angel].map((data) => put(state, 0, data, "graveyard"));
  cast(state, "Agadeem's Awakening", { x: 3, face: 0 });
  assert.match(refused(state, 0, { type: "answerTrigger", id: ask(state).id, targets: at(rats, rats2) }), /different mana value/);
  assert.match(refused(state, 0, { type: "answerTrigger", id: ask(state).id, targets: at(angel) }), /one of those/);
  answer(state, { targets: at(rats, vampire) });
  assert.equal(state.players[0].battlefield.length, 2);
  must(state, 0, { type: "playLand", card: put(state, 0, real("Agadeem's Awakening"), "hand").id });
  const land = state.cards[state.players[0].battlefield[2]];
  assert.equal(ask(state).how, "payLife");
  answer(state, { skip: true });
  assert.equal(land.tapped, true);
});

test("Yawgmoth's Will opens the graveyard for a turn", () => {
  const state = main(table("duel"));
  const rats = put(state, 0, C.rats, "graveyard");
  const swamp = put(state, 0, C.swamp, "graveyard");
  lands(state, 0, C.swamp, 3);
  assert.equal(isPlayable(state, 0, rats.id), false);
  cast(state, "Yawgmoth's Will");
  assert.equal(named(state, "Yawgmoth").zone, "exile");
  assert.ok(isPlayable(state, 0, rats.id) && isPlayable(state, 0, swamp.id));
  must(state, 0, { type: "playLand", card: swamp.id });
  must(state, 0, { type: "cast", card: rats.id });
  top(state);
  must(state, 0, { type: "move", cards: [named(state, "Typhoid").id], to: "graveyard" });
  assert.equal(named(state, "Typhoid").zone, "exile");
  must(state, 0, { type: "endTurn" });
  assert.equal(state.fromGrave, undefined);
});

test("Opposition Agent searches in the opponent's place", () => {
  const state = main(table("duel"));
  put(state, 1, real("Opposition Agent"));
  put(state, 0, C.angel, "library");
  const land = put(state, 0, C.forest, "library");
  const spell = put(state, 0, C.growth, "hand");
  must(state, 0, { type: "cast", card: spell.id, free: true });
  top(state);
  if (!state.waiting) must(state, 0, { type: "search", open: true });
  assert.equal(state.searching, null);
  const item = ask(state, 1);
  assert.deepEqual([item.how, item.player, item.to], ["seek", 0, "exile"]);
  assert.match(refused(state, 0, { type: "search", open: true, of: 1 }), /may not/);
  must(state, 1, { type: "search", open: true, of: 0 });
  assert.ok(viewFor(state, 1).players[0].library!.includes(land.id));
  assert.equal(viewFor(state, 0).players[0].library, null);
  answer(state, { targets: at(land) }, 1);
  assert.equal(state.searching, null);
  const found = state.cards[state.players[0].exile[0]];
  assert.equal(found.faceDown, false);
  assert.equal(state.permits?.[0].seat, 1);
  must(state, 0, { type: "endTurn" });
  must(state, 1, { type: "playLand", card: found.id });
  assert.equal(state.players[1].battlefield.length, 2);
  assert.equal(state.permits, undefined);
});

test("Scheming Symmetry: both search and put a card on top", () => {
  const state = main(table("duel"));
  const picks = [put(state, 0, C.angel, "library"), put(state, 1, C.wurm, "library")];
  cast(state, "Scheming Symmetry", { targets: [who(0), who(1)] });
  for (const seat of [0, 1]) {
    must(state, seat, { type: "search", open: true });
    answer(state, { targets: at(picks[seat]) }, seat);
  }
  assert.deepEqual([0, 1].map((seat) => state.defs[state.cards[state.players[seat].library[0]].defId].name), ["Serra Angel", "Colossal Dreadmaw"]);
  assert.equal(viewFor(state, 0).players[0].library, null);
});

test("Sudden Spoiling makes blanks of creatures, and nobody can respond", () => {
  const state = main(table("duel"));
  const angel = put(state, 1, C.angel);
  put(state, 1, C.anthem);
  const { id } = put(state, 0, real("Sudden Spoiling"), "hand");
  must(state, 0, { type: "cast", card: id, free: true, targets: [who(1)] });
  assert.match(refused(state, 1, { type: "cast", card: put(state, 1, C.bolt, "hand").id, free: true, targets: [who(0)] }), /split second/);
  top(state);
  assert.deepEqual([effectivePT(state, angel)?.power, effectivePT(state, angel)?.toughness], [1, 3]);
  assert.equal(keywordsOf(state, angel).size, 0);
  must(state, 0, { type: "endTurn" });
  assert.equal(effectivePT(state, state.cards[angel.id])?.power, 5);
  assert.ok(keywordsOf(state, state.cards[angel.id]).has("flying"));
});

test("Beseech the Mirror casts what it finds, when bargained and cheap enough", () => {
  for (const [bargained, data, free] of [[true, C.vampire, true], [true, C.angel, false], [false, C.vampire, false]] as const) {
    const state = main(table("duel"));
    const mox = put(state, 0, C.solRing);
    const wanted = put(state, 0, data, "library");
    cast(state, "Beseech the Mirror", bargained ? { bargain: mox.id } : {});
    assert.equal(state.players[0].battlefield.length, bargained ? 0 : 1);
    must(state, 0, { type: "search", open: true });
    answer(state, { targets: at(wanted) });
    const found = Object.values(state.cards).find((each) => each.defId === wanted.defId && (free ? each.zone === "exile" : each.zone === "hand"))!;
    assert.ok(found, `${data.name} ${bargained}`);
    if (!free) { assert.equal(state.waiting, undefined); continue; }
    assert.notEqual(viewFor(state, 1).cards[found.id].defId, wanted.defId);
    assert.equal(viewFor(state, 0).cards[found.id].defId, wanted.defId);
    must(state, 0, { type: "cast", card: found.id });
    assert.equal(state.waiting, undefined);
    top(state);
    assert.equal(state.players[0].battlefield.length, 1);
  }
  const state = main(table("duel"));
  const bear = put(state, 0, C.bear);
  assert.match(refused(state, 0, { type: "cast", card: put(state, 0, real("Beseech"), "hand").id, free: true, bargain: bear.id }), /sacrificed/);
});

test("Beseech: what was not cast goes to hand", () => {
  const state = main(table("duel"));
  const wanted = put(state, 0, C.vampire, "library");
  cast(state, "Beseech the Mirror", { bargain: put(state, 0, C.solRing).id });
  must(state, 0, { type: "search", open: true });
  answer(state, { targets: at(wanted) });
  answer(state, { skip: true });
  assert.equal(named(state, "Vampire Nighthawk") && state.players[0].hand.some((id) => state.cards[id].defId === wanted.defId), true);
  assert.equal(state.permits, undefined);
});

test("Dauthi Voidwalker plays a card with a void counter", () => {
  const state = main(table("duel"));
  const walker = put(state, 0, real("Dauthi Voidwalker"));
  walker.sinceTurn = -1;
  const mine = put(state, 1, C.angel, "graveyard");
  must(state, 1, { type: "move", cards: [mine.id], to: "hand" });
  must(state, 1, { type: "move", cards: [state.players[1].hand.at(-1)!], to: "graveyard" });
  const angel = state.cards[state.players[1].exile[0]];
  assert.equal(angel.counters.Void, 1);
  const line = faceOf(state, walker).oracleText.split("\n").find((each) => each.startsWith("{T}"))!;
  must(state, 0, { type: "activate", card: walker.id, text: line });
  top(state);
  answer(state, { targets: at(angel) });
  assert.ok(isPlayable(viewFor(state, 0), 0, angel.id), "without any mana");
  assert.ok(payment(state.players[0], castCost(viewFor(state, 0), viewFor(state, 0).cards[angel.id])!, []));
  must(state, 0, { type: "cast", card: angel.id });
  top(state);
  assert.equal(named(state, "Serra Angel").controller, 0);
  assert.equal(named(state, "Serra Angel").owner, 1);
});

test("Enduring Tenacity returns as an enchantment only", () => {
  const state = main(table("duel"));
  const cat = put(state, 0, real("Enduring Tenacity"));
  must(state, 0, { type: "move", cards: [cat.id], to: "graveyard" });
  const back = named(state, "Enduring Tenacity");
  assert.equal(back.zone, "battlefield");
  assert.match(faceOf(state, back).typeLine, /Enchantment/);
  assert.equal(effectivePT(state, back), null);
  must(state, 0, { type: "life", seat: 0, delta: 2 });
  must(state, 0, { type: "move", cards: [back.id], to: "graveyard" });
  assert.equal(named(state, "Enduring Tenacity").zone, "graveyard");
});

test("Imp's Mischief turns a spell on someone else", () => {
  const state = main(table("duel"));
  const before = life(state);
  must(state, 1, { type: "cast", card: put(state, 1, C.bolt, "hand").id, free: true, targets: [who(0)] });
  const bolt = state.stack[0];
  must(state, 0, { type: "cast", card: put(state, 0, real("Imp's Mischief"), "hand").id, free: true, targets: [{ kind: "stack", id: bolt.id }] });
  top(state);
  assert.equal(state.players[0].life, before[0] - 1);
  assert.match(refused(state, 1, { type: "resolve", item: bolt.id }), /./);
  answer(state, { targets: [who(1)] });
  assert.deepEqual(state.stack[0].targets, [who(1)]);
  must(state, 0, { type: "respond", item: bolt.id, response: "ok" });
  top(state, 1);
  assert.deepEqual(life(state), [before[0] - 1, before[1] - 3]);
});

test("Takenuma costs less with legends, mills and returns a creature", () => {
  const state = main(table("duel"));
  put(state, 0, C.drana);
  lands(state, 0, C.swamp, 3);
  const rats = put(state, 0, C.rats, "graveyard");
  const taken = put(state, 0, real("Takenuma"), "hand");
  const line = state.defs[taken.defId].faces[0].oracleText.split("\n").find((each) => each.startsWith("Channel"))!;
  must(state, 0, { type: "activate", card: taken.id, text: line });
  assert.equal(named(state, "Takenuma").zone, "graveyard");
  top(state);
  assert.equal(state.players[0].graveyard.length, 5);
  assert.equal(ask(state).how, "regrow");
  answer(state, { targets: at(rats) });
  assert.equal(named(state, "Typhoid Rats").zone, "hand");
});

test("The One Ring protects until your next turn", () => {
  const state = main(table("duel"));
  cast(state, "The One Ring");
  assert.equal(state.players[0].counters.Protection, 1);
  must(state, 0, { type: "endTurn" });
  assert.match(refused(state, 1, { type: "cast", card: put(state, 1, C.bolt, "hand").id, free: true, targets: [who(0)] }), /protection/);
  const goblin = put(state, 1, C.hasty);
  must(state, 1, { type: "setPhase", phase: "combat" });
  must(state, 1, { type: "declareAttackers", attacks: [{ card: goblin.id, target: { kind: "seat", seat: 0 } }] });
  must(state, 1, { type: "combatDamage" });
  assert.equal(state.players[0].life, 20);
  put(state, 1, real("Fate Unraveler"));
  must(state, 0, { type: "draw", count: 1 });
  assert.deepEqual([state.players[0].life, state.waiting], [20, undefined], "damage does nothing, and nothing is asked");
  must(state, 1, { type: "endTurn" });
  assert.equal(state.players[0].counters.Protection, undefined);
  const put2 = main(table("duel"));
  must(put2, 0, { type: "move", cards: [put(put2, 0, real("The One Ring"), "hand").id], to: "battlefield" });
  assert.equal(put2.players[0].counters.Protection, undefined, "not cast");
});

test("Urza's Saga gains its abilities chapter by chapter", () => {
  const state = main(table("duel"));
  lands(state, 0, C.swamp, 2);
  must(state, 0, { type: "playLand", card: put(state, 0, real("Urza's Saga"), "hand").id });
  const saga = named(state, "Urza's Saga");
  assert.equal(saga.counters.Lore, 1);
  assert.deepEqual(manaChoices(state, saga), ["C"]);
  must(state, 0, { type: "counters", card: saga.id, name: "Lore", delta: 1 });
  const line = faceOf(state, saga).oracleText.split("\n").find((each) => each.startsWith("{2}, {T}"))!;
  must(state, 0, { type: "activate", card: saga.id, text: line });
  top(state);
  const token = state.players[0].battlefield.map((id) => state.cards[id]).find((each) => each.isToken)!;
  assert.deepEqual([effectivePT(state, token)?.power, effectivePT(state, token)?.toughness], [1, 1]);
  put(state, 0, C.solRing);
  assert.equal(effectivePT(state, token)?.power, 2);
});

test("Vito gives lifelink for a turn", () => {
  const state = main(table("duel"));
  const vito = put(state, 0, real("Vito"));
  const bear = put(state, 0, C.bear);
  lands(state, 0, C.swamp, 5);
  const line = faceOf(state, vito).oracleText.split("\n").find((each) => each.startsWith("{3}"))!;
  must(state, 0, { type: "activate", card: vito.id, text: line });
  top(state);
  assert.ok(keywordsOf(state, bear).has("lifelink"));
  must(state, 0, { type: "endTurn" });
  assert.ok(!keywordsOf(state, state.cards[bear.id]).has("lifelink"));
});

test("questions survive saving and one undo; without automatic steps nothing is asked", () => {
  const session = createSession(main(table("duel")));
  const { state } = session;
  put(state, 0, C.swamp);
  const lake = put(state, 0, real("Lake of the Dead"), "hand");
  assert.ok(session.dispatch(0, { type: "playLand", card: lake.id }).ok);
  const saved = parseSaved(JSON.stringify(session.state))!;
  answer(saved, { targets: at(saved.cards[saved.players[0].battlefield[0]]) });
  assert.equal(named(saved, "Lake").tapped, false);
  assert.ok(session.undo(0).ok);
  assert.deepEqual([session.state.waiting, named(session.state, "Lake").zone], [undefined, "hand"]);
  const off = main(table("duel", { rules: { autoSteps: false } }));
  put(off, 0, C.swamp);
  must(off, 0, { type: "playLand", card: put(off, 0, real("Lake of the Dead"), "hand").id });
  assert.deepEqual([off.waiting, named(off, "Lake").tapped], [undefined, false]);
  checkInvariants(off);
});
