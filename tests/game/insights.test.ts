import assert from "node:assert/strict";
import { test } from "node:test";
import { aggregate, playGame } from "../../src/game/simulate.ts";
import { C, card, deck } from "./helpers.ts";

const lands = deck("All lands", [[C.forest, 60]]);
const eightTurns = { seed: 9, maxTurns: 16 };

test("land problems overlap with a slow start, and only completed own turns count", () => {
  const dry = deck("One land", [[C.forest, 1], [C.wurm, 59]]);
  const [short, flooded] = playGame([dry, lands], eightTurns).perSeat;
  assert.deepEqual(short.problems, ["short", "slow"]);
  assert.equal(short.missedLandDrops, 5);
  assert.equal(short.idleTurns, 5);
  assert.equal(short.unspentMana, null, "no mana was available");
  assert.deepEqual(flooded.problems, ["flood", "slow"]);
  assert.equal(flooded.missedLandDrops, 0);
  assert.equal(flooded.idleTurns, 0);
  assert.equal(flooded.unspentMana, 1);
  assert.equal(flooded.handSizes.length, 8);

  const [early] = playGame([dry, lands], { seed: 9, maxTurns: 4 }).perSeat;
  assert.equal(early.missedLandDrops, 2);
  assert.equal(early.castsByTurn3, null);
  assert.deepEqual(early.problems, []);
});

test("running out needs a second low hand, and reports the first empty turn", () => {
  const cheap = deck("Cheap", [[C.forest, 24], [C.elf, 36]]);
  const first = playGame([cheap, lands], { seed: 9, maxTurns: 6 }).perSeat[0];
  assert.deepEqual(first.handSizes, [4, 1, 0]);
  assert.equal(first.emptyTurn, null);
  const later = playGame([cheap, lands], eightTurns).perSeat[0];
  assert.equal(later.emptyTurn, 3);
  assert.deepEqual(later.problems, ["empty"]);
  assert.equal(later.damageByTurn5, 14);
  assert.equal(later.damageByTurn8, 20, "includes lethal before turn eight");
});

test("drawing two breaks an empty-hand streak even if both cards get played", () => {
  const free = card({ name: "Free", type: "Artifact", cost: "{0}" });
  const refill = card({ name: "Refill", type: "Sorcery", cost: "{0}", text: "Draw two cards." });
  const [own] = playGame([deck("Free", [[free, 59], [refill, 1]]), lands], { seed: 24, maxTurns: 4 }).perSeat;
  assert.deepEqual(own.handSizes, [0, 0]);
  assert.equal(own.emptyTurn, null);
});

test("one spell by turn three is slow in a duel but on time in Commander", () => {
  const threeDrops = deck("Three drops", [[C.forest, 24], [C.centaur, 36]]);
  const [duel] = playGame([threeDrops, lands], eightTurns).perSeat;
  const [commander] = playGame([threeDrops, lands], { ...eightTurns, preset: "ffa" }).perSeat;
  assert.equal(duel.castsByTurn3, 1);
  assert.equal(commander.castsByTurn3, 1);
  assert.deepEqual(duel.problems, ["slow"]);
  assert.deepEqual(commander.problems, []);
  assert.equal(duel.unspentMana, 0.25);
  assert.equal(duel.damageByTurn5, 9);
});

test("wrong colors, held instants and repeatedly unused cards are distinct", () => {
  const offColor = deck("No red", [[C.forest, 24], [C.goblin, 36]]);
  const counter = deck("Wait", [[C.island, 24], [C.counterspell, 36]]);
  const mystery = card({ name: "Mystery", cost: "{1}", type: "Sorcery", text: "Players trade hats." });
  const unknown = deck("Mystery", [[C.forest, 24], [mystery, 36]]);
  const [wrong] = playGame([offColor, lands], eightTurns).perSeat;
  assert.deepEqual(wrong.problems, ["color", "slow"]);
  assert.equal(wrong.payable[C.goblin.name], undefined);
  const [held] = playGame([counter, lands], eightTurns).perSeat;
  assert.ok(held.held.Counterspell > 0);
  assert.deepEqual(held.stuckCards, []);
  const [once] = playGame([unknown, lands], { seed: 9, maxTurns: 2 }).perSeat;
  assert.ok(once.payable.Mystery > 1, "multiple copies on one turn");
  assert.deepEqual(once.stuckCards, []);
  const [stuck] = playGame([unknown, lands], eightTurns).perSeat;
  assert.deepEqual(stuck.stuckCards, ["Mystery"]);
  assert.deepEqual(stuck.problems, ["slow", "stuck"]);
});

test("a second copy of a legend already in play is a deliberate hold", () => {
  const legends = deck("Legends", [[C.mountain, 24], [C.krenko, 36]]);
  const [own] = playGame([legends, lands], eightTurns).perSeat;
  assert.equal(own.cardsCast, 1);
  assert.ok(own.held[C.krenko.name] > 1);
  assert.deepEqual(own.stuckCards, []);
});

test("only decided games contribute to the win and loss breakdown", () => {
  const matchup = [deck("Attack", [[C.forest, 24], [C.centaur, 36]]), lands];
  const game = playGame(matchup, eightTurns);
  const unfinished = playGame(matchup, { seed: 9, maxTurns: 2 });
  const summary = aggregate([game, unfinished, { ...game, reason: "draw", winners: [] }], 2);
  const attack = summary.decks[0].outcomes!;
  const idle = summary.decks[1].outcomes!;
  assert.deepEqual([attack.won.games, attack.lost.games, idle.won.games, idle.lost.games], [1, 0, 0, 1]);
  assert.equal(idle.lost.problems.slow, 1);
  assert.equal(attack.won.metrics.damageByTurn5.sum, 9);
  assert.equal(attack.won.metrics.handByTurn8.count, 0);
  assert.equal(attack.won.metrics.emptyTurn.count, 0);
});
