// Abilities that watch for draws, life, discards, graveyards and damage, tried with a real black Commander deck.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { playBotStep } from "../../src/game/bot.ts";
import { applyInPlace } from "../../src/game/engine.ts";
import { castCost, manaChoices, manaSources } from "../../src/game/mana.ts";
import { createSession, parseSaved } from "../../src/game/session.ts";
import type { Action, GameState, PresetId, Seat, TargetRef } from "../../src/game/types.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, checkInvariants, deck, lands, must, put, refused, table } from "./helpers.ts";

const CARDS = (JSON.parse(readFileSync(new URL("./drain-deck.json", import.meta.url), "utf8")) as Parameters<typeof card>[0][]).map(card);
const real = (name: string) => CARDS.find((data) => data.name.startsWith(name)) ?? assert.fail(name);
const who = (seat: Seat): TargetRef => ({ kind: "seat", seat });
const at = (id: string): TargetRef => ({ kind: "card", id });
const life = (state: GameState) => state.players.map((p) => p.life);
const hands = (state: GameState) => state.players.map((p) => p.hand.length);

function setup(names: string[], preset: PresetId = "duel", options: Parameters<typeof table>[1] = {}): GameState {
  const state = table(preset, options);
  for (const name of names) put(state, 0, real(name));
  for (const player of state.players) player.life = 40;
  return state;
}
function resolve(state: GameState, name: string, targets: TargetRef[] = [], x = 0): boolean {
  must(state, 0, { type: "cast", card: put(state, 0, real(name), "hand").id, free: true, targets, x });
  must(state, 0, { type: "resolve", item: state.stack.at(-1)!.id });
  return state.resolved?.applied === true;
}
/** Uses an ability by its words, cost included. */
function use(state: GameState, name: string, words: string, targets: TargetRef[] = []): void {
  const id = state.players[0].battlefield.find((each) => state.defs[state.cards[each].defId].name.startsWith(name))!;
  const line = state.defs[state.cards[id].defId].faces[0].oracleText.split("\n").find((each) => each.includes(words))!;
  must(state, 0, { type: "activate", card: id, text: line, targets });
  must(state, 0, { type: "resolve", item: state.stack.at(-1)!.id });
}
const draw = (state: GameState, seat: Seat, count = 1) => must(state, seat, { type: "draw", count });
const answer = (state: GameState, more: Partial<Extract<Action, { type: "answerTrigger" }>> = {}, seat: Seat = 0) => must(state, seat, { type: "answerTrigger", id: state.waiting!.find((item) => item.seat === seat)!.id, ...more });

test("Sheoldred and friends answer every card drawn", () => {
  const state = setup(["Sheoldred", "Underworld Dreams", "Fate Unraveler", "Ob Nixilis", "Scrawling Crawler"]);
  draw(state, 0, 3);
  assert.deepEqual(life(state), [46, 40]);
  draw(state, 1, 2);
  assert.deepEqual(life(state), [46, 40 - 2 * (2 + 1 + 1 + 1 + 1)]);
  assert.equal(state.waiting, undefined);
  assert.equal(state.events, undefined);
});

test("opening hands and mulligans set nothing off", () => {
  const state = table("duel");
  state.status = "mulligan";
  put(state, 0, real("Sheoldred"));
  state.players[1].kept = false;
  must(state, 1, { type: "mulligan" });
  assert.deepEqual(life(state), [20, 20]);
});

test("life lost by one is gained by the other, and the loop ends when someone is out of life", () => {
  const state = setup(["Exquisite Blood"]);
  must(state, 0, { type: "life", seat: 1, delta: -3 });
  assert.deepEqual(life(state), [43, 37]);
  put(state, 0, real("Sanguine Bond"));
  must(state, 0, { type: "life", seat: 0, delta: 1 });
  assert.equal(state.players[1].life, 0);
  assert.equal(state.players[0].life, 43 + 1 + 37);
  assert.equal(state.waiting, undefined);
});

test("with several opponents the player aims once and the chain follows", () => {
  const state = setup(["Exquisite Blood", "Vito"], "ffa");
  must(state, 0, { type: "life", seat: 0, delta: 2 });
  assert.deepEqual(life(state), [42, 40, 40, 40]);
  assert.equal(state.waiting!.length, 1);
  assert.match(refused(state, 1, { type: "answerTrigger", id: state.waiting![0].id, targets: [who(2)] }), /chooses that/);
  answer(state, { targets: [who(2)] });
  assert.deepEqual(life(state).slice(1), [40, 0, 40]);
  assert.equal(state.waiting!.length, 1); // the last life gained can still hit someone else
  answer(state, { skip: true });
  assert.equal(state.waiting, undefined);
});

test("Mindcrank mills as much as was lost, and Bloodchief Ascension drains for each card", () => {
  const state = setup(["Mindcrank"]);
  const size = state.players[1].library.length;
  must(state, 0, { type: "life", seat: 1, delta: -4 });
  assert.equal(state.players[1].graveyard.length, 4);
  put(state, 0, real("Bloodchief"), "battlefield", { counters: { Quest: 2 } });
  must(state, 0, { type: "mill", seat: 1, count: 1 });
  assert.deepEqual(life(state), [40, 36]);
  must(state, 0, { type: "setPhase", phase: "end" }); // they lost 2 or more this turn: the third counter
  must(state, 0, { type: "mill", seat: 1, count: 1 });
  assert.ok(state.players[1].life <= 0 || state.players[1].library.length === 0);
  assert.ok(state.players[1].library.length < size - 10);
  checkInvariants(state);
});

test("Bloodletter doubles losses on its controller's turn only, combat included", () => {
  const state = setup(["Bloodletter", "Exquisite Blood"]);
  must(state, 0, { type: "life", seat: 1, delta: -3 });
  assert.deepEqual(life(state), [46, 34]);
  must(state, 0, { type: "life", seat: 0, delta: -3 });
  assert.equal(state.players[0].life, 43);
  const bear = put(state, 0, C.bear);
  must(state, 0, { type: "declareAttackers", attacks: [{ card: bear.id, target: { kind: "seat", seat: 1 } }] });
  must(state, 0, { type: "combatDamage" });
  assert.deepEqual(life(state), [47, 30]);
  assert.ok(resolve(state, "Exsanguinate", [], 2)); // it does not switch other automation off
  assert.deepEqual(life(state), [47 + 4 + 4, 26]);
  must(state, 0, { type: "endTurn" });
  must(state, 0, { type: "life", seat: 1, delta: -1 });
  assert.equal(state.players[1].life, 25);
});

test("group draw reaches everyone", () => {
  const state = setup(["Temple Bell", "Mikokoro", "Howling Mine", "Seizan"], "ffa");
  lands(state, 0, C.swamp, 4);
  const before = hands(state);
  use(state, "Temple Bell", "Each player draws");
  use(state, "Mikokoro", "Each player draws");
  assert.deepEqual(hands(state), before.map((n) => n + 2));
  must(state, 0, { type: "endTurn" });
  assert.deepEqual([state.active, state.phase], [1, "main1"]);
  assert.equal(hands(state)[1], before[1] + 2 + 2 + 2); // Seizan, the regular draw and the Mine
  assert.equal(state.players[1].life, 38);
  assert.ok(resolve(state, "Sign in Blood", [who(3)]));
  assert.deepEqual([hands(state)[3], state.players[3].life], [before[3] + 4, 38]);
});

test("a tapped Howling Mine does nothing", () => {
  const state = setup(["Howling Mine"]);
  state.cards[state.players[0].battlefield[0]].tapped = true;
  const [, before] = hands(state);
  must(state, 0, { type: "endTurn" });
  assert.equal(hands(state)[1], before + 1);
});

test("Orcish Bowmasters ignore the regular draw, then ping and amass", () => {
  const state = setup(["Orcish Bowmasters"]);
  must(state, 0, { type: "endTurn" });
  assert.equal(state.waiting, undefined);
  draw(state, 1, 2);
  assert.equal(state.waiting![0].times, 2);
  answer(state, { targets: [who(1)] });
  const bear = put(state, 1, C.bear);
  answer(state, { targets: [at(bear.id)] });
  assert.deepEqual([state.players[1].life, bear.damage, state.waiting], [39, 1, undefined]);
  const army = state.players[0].battlefield.map((id) => state.cards[id]).find((each) => each.isToken)!;
  assert.deepEqual([state.defs[army.defId].name, army.counters], ["Orc Army", { "+1/+1": 2 }]);
});

test("discards feed Waste Not, and Tergrid may take what was given up", () => {
  const state = setup(["Waste Not", "Tergrid"], "duel");
  const lost = [put(state, 1, C.bear, "hand"), put(state, 1, C.forest, "hand"), put(state, 1, C.bolt, "hand")];
  const [mine] = hands(state);
  must(state, 1, { type: "move", cards: lost.map(({ id }) => id), to: "graveyard" });
  assert.deepEqual([hands(state)[0], state.players[0].mana.B], [mine + 1, 2]);
  assert.ok(state.players[0].battlefield.some((id) => state.defs[state.cards[id].defId].name === "Zombie"));
  assert.equal(state.waiting!.length, 2); // the bear and the land, not the instant
  answer(state);
  assert.equal(lost[0].controller, 0);
  answer(state, { skip: true });
  assert.equal(lost[1].zone, "graveyard");
  const elf = put(state, 1, C.elf);
  must(state, 1, { type: "move", cards: [elf.id], to: "graveyard" });
  assert.equal(state.waiting, undefined); // died, not sacrificed
  const other = put(state, 1, C.elf);
  must(state, 1, { type: "move", cards: [other.id], to: "graveyard", sacrifice: true });
  answer(state);
  assert.equal(other.controller, 0);
  checkInvariants(state);
});

test("Dauthi Voidwalker exiles opponents' cards instead", () => {
  const state = setup(["Dauthi", "Bloodchief"]);
  must(state, 0, { type: "mill", seat: 1, count: 3 });
  assert.equal(state.players[1].graveyard.length, 0);
  assert.ok(state.players[1].exile.every((id) => state.cards[id].counters.Void === 1));
  must(state, 0, { type: "mill", count: 1 });
  assert.equal(state.players[0].graveyard.length, 1);
  checkInvariants(state);
});

test("everyone chooses their own discards and sacrifices", () => {
  const state = setup(["Geier Reach", "Rankle"], "ffa");
  lands(state, 0, C.swamp, 2);
  const before = hands(state);
  use(state, "Geier", "Each player draws");
  assert.deepEqual(state.waiting!.map((item) => [item.seat, item.kind, item.count]), [0, 1, 2, 3].map((seat) => [seat, "discard", 1]));
  assert.match(refused(state, 1, { type: "answerTrigger", id: state.waiting![1].id }), /Choose a card/);
  assert.match(refused(state, 1, { type: "answerTrigger", id: state.waiting![1].id, targets: [at(state.players[0].battlefield[0])] }), /your own/);
  for (const seat of [0, 1, 2, 3]) answer(state, { targets: [at(state.players[seat].hand[0])] }, seat);
  assert.deepEqual([hands(state), state.waiting], [before, undefined]);

  const rankle = state.cards[state.players[0].battlefield[1]];
  const elves = [put(state, 2, C.elf), put(state, 2, C.bear)];
  must(state, 0, { type: "declareAttackers", attacks: [{ card: rankle.id, target: { kind: "seat", seat: 1 } }] });
  must(state, 0, { type: "combatDamage" });
  answer(state, { modes: [1] });
  assert.deepEqual(life(state), [39, 36, 39, 39]);
  answer(state, { modes: [2] });
  assert.equal(rankle.zone, "graveyard"); // the only creature on that side
  answer(state, { targets: [at(elves[0].id)] }, 2);
  answer(state, { skip: true });
  assert.deepEqual([elves[0].zone, elves[1].zone, state.waiting], ["graveyard", "battlefield", undefined]);
});

test("Torment of Hailfire asks each time: life, a permanent or a card", () => {
  const state = setup([]);
  assert.ok(resolve(state, "Torment", [], 3));
  const elf = put(state, 1, C.elf);
  answer(state, {}, 1);
  answer(state, { targets: [at(elf.id)] }, 1);
  answer(state, { targets: [at(state.players[1].hand[0])] }, 1);
  assert.deepEqual([state.players[1].life, elf.zone, hands(state)[1], state.waiting], [37, "graveyard", 6, undefined]);
});

test("numbers come from the table: hands, counters, mana values and halves", () => {
  const state = setup(["Castle", "The One Ring", "Otherworld Atlas"]);
  lands(state, 0, C.swamp, 3);
  const [mine] = hands(state);
  use(state, "Castle", "Draw a card, then");
  assert.equal(state.players[0].life, 40 - (mine + 1));
  use(state, "The One Ring", "Put a burden counter");
  state.cards[state.players[0].battlefield[1]].tapped = false;
  use(state, "The One Ring", "Put a burden counter");
  assert.equal(hands(state)[0], mine + 1 + 1 + 2);
  const wurm = put(state, 1, C.wurm);
  const now = state.players[0].life;
  assert.ok(resolve(state, "Feed the Swarm", [at(wurm.id)]));
  assert.deepEqual([wurm.zone, state.players[0].life], ["graveyard", now - 6]);
  assert.ok(resolve(state, "Reanimate", [at(wurm.id)]));
  assert.deepEqual([wurm.controller, state.players[0].life], [0, now - 12]);
  const { length } = state.players[1].library;
  assert.ok(resolve(state, "Peer into", [who(1)]));
  assert.deepEqual([state.players[1].library.length, state.players[1].life], [Math.floor(length / 2), 20]);
  must(state, 0, { type: "endTurn" });
  const before = state.players[0].life;
  must(state, 1, { type: "endTurn" });
  assert.equal(state.players[0].life, before - 2); // two burden counters
});

test("whole hands: Dark Deal, Teferi's Puzzle Box and Memory Jar", () => {
  const state = setup(["Memory Jar"]);
  assert.ok(resolve(state, "Dark Deal"));
  assert.deepEqual(hands(state), [hands(state)[0], 6]);
  const kept = state.players[1].hand.map((id) => state.defs[state.cards[id].defId].name).sort();
  use(state, "Memory Jar", "Each player exiles");
  assert.deepEqual([hands(state), state.players[1].exile.length], [[7, 7], 6]);
  assert.equal(viewFor(state, 0).cards[state.players[1].exile[0]].defId, null);
  must(state, 0, { type: "setPhase", phase: "end" });
  assert.deepEqual(state.players[1].hand.map((id) => state.defs[state.cards[id].defId].name).sort(), kept);
  assert.equal(state.delayed, undefined);
  put(state, 0, real("Teferi's Puzzle Box"));
  must(state, 0, { type: "endTurn" });
  assert.equal(hands(state)[1], 7);
  checkInvariants(state);
});

test("Necropotence skips the draw, exiles discards and brings cards back at your end step", () => {
  const state = setup(["Necropotence"]);
  use(state, "Necropotence", "Pay 1 life");
  use(state, "Necropotence", "Pay 1 life");
  assert.deepEqual([state.players[0].life, state.players[0].exile.length], [38, 2]);
  const bear = put(state, 0, C.bear, "hand");
  must(state, 0, { type: "move", cards: [bear.id], to: "graveyard" });
  assert.equal(bear.zone, "exile");
  const [mine] = hands(state);
  must(state, 0, { type: "endTurn" }); // straight from the main phase: the end step still counts
  assert.equal(hands(state)[0], mine + 2);
  must(state, 1, { type: "endTurn" });
  assert.equal(hands(state)[0], mine + 2);
});

test("costs beyond mana are collected", () => {
  const state = setup(["Wishclaw", "Phyrexian Tower"]);
  lands(state, 0, C.swamp, 5);
  const elf = put(state, 0, C.elf);
  const bear = put(state, 0, C.bear);
  const wishclaw = state.cards[state.players[0].battlefield[0]];
  wishclaw.counters = { Wish: 1 };
  must(state, 0, { type: "activate", card: wishclaw.id, text: state.defs[wishclaw.defId].faces[0].oracleText.split("\n")[1] });
  assert.deepEqual(wishclaw.counters, {});
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  const tutor = put(state, 0, real("Diabolic Intent"), "hand");
  assert.match(refused(state, 0, { type: "cast", card: tutor.id }), /Choose the additional cost/);
  must(state, 0, { type: "cast", card: tutor.id, paymentCard: elf.id });
  assert.equal(elf.zone, "graveyard");
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  must(state, 0, { type: "tapForMana", card: state.players[0].battlefield[1], color: "B" });
  assert.deepEqual([bear.zone, state.players[0].mana.B], ["graveyard", 2]);
  assert.match(refused(state, 0, { type: "cast", card: put(state, 0, real("Diabolic Intent"), "hand").id }), /no creature to sacrifice/);
  must(state, 0, { type: "cast", card: put(state, 0, real("Toxic Deluge"), "hand").id, x: 4 });
  assert.equal(state.players[0].life, 36);
});

test("Urborg, Coffers, Crypt Ghast, Nykthos and Jet Medallion count", () => {
  const state = setup(["Urborg", "Cabal Coffers", "Nykthos", "Crypt Ghast"]);
  const [urborg, coffers, nykthos] = state.players[0].battlefield.map((id) => state.cards[id]);
  const plains = put(state, 0, C.plains);
  assert.ok(manaSources(state, 0).every((source) => source.options.some((option) => option.units.length >= 2)));
  must(state, 0, { type: "tapForMana", card: urborg.id, color: "B" });
  must(state, 0, { type: "tapForMana", card: plains.id, color: "W" });
  assert.deepEqual([state.players[0].mana.B, state.players[0].mana.W], [3, 1]);
  assert.ok(manaChoices(state, coffers).includes("B") && manaChoices(state, nykthos).includes("B"));
  const spell = put(state, 0, real("Exquisite Blood"), "hand");
  assert.equal(castCost(state, spell)!.generic, 4);
  put(state, 0, real("Jet Medallion"));
  assert.equal(castCost(state, spell)!.generic, 3);
});

test("people are asked first when the table says so, and one undo takes the chain back", () => {
  const session = createSession(setup(["Underworld Dreams"], "duel", { rules: { consent: "ask" } }));
  assert.ok(session.dispatch(1, { type: "draw", count: 1 }).ok);
  assert.deepEqual([session.state.players[1].life, session.state.requests.length], [40, 1]);
  assert.ok(session.dispatch(1, { type: "answer", request: session.state.requests[0].id, accept: true }).ok);
  assert.equal(session.state.players[1].life, 39);
  const own = createSession(setup(["Sheoldred"], "duel", { kinds: ["human", "bot"] }));
  assert.ok(own.dispatch(0, { type: "draw", count: 2 }).ok);
  assert.equal(own.state.players[0].life, 44);
  assert.ok(own.undo(0).ok);
  assert.equal(own.state.players[0].life, 40);
});

test("what waits survives saving, and is left alone without automatic steps", () => {
  const state = setup(["Vito"], "ffa");
  must(state, 0, { type: "life", seat: 0, delta: 1 });
  const again = parseSaved(JSON.stringify(state))!;
  answer(again, { targets: [who(1)] });
  assert.equal(again.players[1].life, 39);
  const manual = setup(["Sheoldred"], "duel", { rules: { autoSteps: false } });
  draw(manual, 0);
  assert.deepEqual([life(manual), manual.waiting!.length], [[40, 40], 1]);
});

test("bots settle their own questions, and games with this deck end", () => {
  const main = CARDS.filter((data) => !data.name.startsWith("Sheoldred")).map((data) => [data, data.name === "Swamp" ? 23 : 1] as const);
  const own = deck("Drain", main, [real("Sheoldred")]);
  for (let seed = 1; seed <= 6; seed++) {
    const state = table("ffa", { kinds: ["bot", "bot", "bot", "bot"], decks: [own, own, own, own], seed });
    let refusals = 0;
    let steps = 0;
    for (let n = seed; state.status !== "finished" && steps < 8000; steps++) {
      const step = playBotStep(state, applyInPlace, () => (n = (n * 16807) % 2147483647) / 2147483647);
      assert.ok(step, `stuck in turn ${state.turn}, ${state.phase}: ${JSON.stringify(state.waiting)}`);
      refusals += step.refused;
      if (steps % 50 === 0) checkInvariants(state);
    }
    assert.equal(state.status, "finished", `turn ${state.turn}`);
    assert.equal(refusals, 0);
  }
});

test("a bot checks the table can carry out a trigger before answering", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  put(state, 0, card({ name: "Drogskol Reaver", type: "Creature — Spirit", text: "Whenever you gain life, draw a card." }));
  put(state, 1, card({ name: "Rest in Peace", type: "Enchantment", text: "If a card or token would be put into a graveyard from anywhere, exile it instead." }));
  must(state, 0, { type: "life", seat: 0, delta: 1 });
  assert.equal(state.waiting?.[0].kind, "trigger");
  const done = playBotStep(state, applyInPlace, () => 0);
  assert.equal(done?.refused, 0);
  assert.equal(done?.action.type, "answerTrigger");
  assert.equal(state.waiting, undefined);
});
