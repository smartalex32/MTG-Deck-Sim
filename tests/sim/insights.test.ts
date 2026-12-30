import { test } from "node:test";
import assert from "node:assert/strict";
import type { GameResult } from "../../src/game/simulate.ts";
import { compile } from "../../src/sim/compile.ts";
import { Game } from "../../src/sim/game.ts";
import { play } from "../../src/sim/play.ts";
import { summarize } from "../../src/sim/insights.ts";

const forest = compile("Name:Grove\nTypes:Basic Land Forest\nManaCost:no cost");
const body = compile("Name:Wolf\nTypes:Creature Wolf\nManaCost:G\nPT:2/2");
const deck = {
  name: "Test",
  main: [],
  commanders: [],
  identity: 16,
  commander: true,
};

test("match insight thresholds distinguish unavailable colors, empty hands and held spells", () => {
  const g = new Game([deck, deck], new Map(), 0),
    [p] = g.players;
  g.enter(g.card(forest, p, "Battlefield"));
  p.Hand.push(
    g.card(body, p, "Hand"),
    g.card(compile("Name:Spark\nManaCost:R\nTypes:Instant"), p, "Hand"),
    g.card(compile("Name:Answer\nManaCost:G\nTypes:Instant"), p, "Hand"),
  );
  for (let i = 1; i <= 6; i++) {
    g.turn = p.stats.t = i;
    if (i === 5) p.Hand = [];
    p.observations.main(g, p);
    p.observations.end(g, p);
    p.stats.hand.push(p.Hand.length);
  }
  const stats = summarize(g, "limit turns").perSeat[0];
  assert.deepEqual(stats.problems, [
    "short",
    "color",
    "empty",
    "slow",
    "stuck",
  ]);
  assert.equal(stats.emptyTurn, 5);
  assert.deepEqual(stats.stuckCards, ["Wolf"]);
  assert.equal(stats.held.Answer, 4);
  assert.equal(stats.missedLandDrops, 5);
  assert.equal(stats.idleTurns, 3);
  assert.equal(stats.unspentMana, 1);
});
test("flood excludes tokens, removal counts opposing permanents and losses retain their cause", () => {
  const g = new Game([deck, deck], new Map(), 0),
    [p, o] = g.players;
  const bodyCard = g.card(body, o, "Battlefield");
  g.enter(bodyCard);
  const removal = g.card(
    compile(
      "Name:Wipe\nManaCost:0\nTypes:Sorcery\nA:SP$ DestroyAll | ValidCards$ Creature",
    ),
    p,
    "Hand",
  );
  p.Hand.push(removal);
  assert.ok(g.play(removal));
  g.priority();
  for (let i = 0; i < 12; i++) g.enter(g.card(forest, p, "Battlefield"));
  p.stats.t = 6;
  p.observations.end(g, p);
  g.draw(o);
  g.state();
  const result = summarize(g, "completed");
  assert.equal(result.perSeat[0].flood, true);
  assert.equal(result.perSeat[0].removed, 1);
  assert.equal(result.perSeat[1].lostToRemoval, 1);
  assert.equal(result.perSeat[1].eliminatedBy, "library");
  assert.equal(result.perSeat[0].board.lands, 12);
  assert.equal(result.perSeat[0].landsByTurn4, null);
});
test("play exposes the table summary shape separately from compact benchmark records", () => {
  const list = {
    ...deck,
    main: [...Array(24).fill(forest), ...Array(36).fill(body)],
  };
  const { record, result } = play(
    [list, { ...deck, main: Array(60).fill(forest) }],
    new Map(),
    42,
  );
  const summary: GameResult = result;
  assert.deepEqual(summary.winners, [record.win]);
  assert.ok(summary.perSeat.some((p) => p.damageDealt >= 40));
  assert.equal(
    result.perSeat.find((p) => p.eliminatedBy)?.eliminatedBy,
    "life",
  );
  assert.deepEqual(Object.keys(record.s[0]).sort(), [
    "cast",
    "dmg",
    "hand",
    "keep",
    "land",
    "t",
  ]);
  assert.equal(result.perSeat[0].handSizes.length, record.s[0].hand.length);
});

test("idle turns use the active turn and missed drops use successful plays", () => {
  const g = new Game([deck, deck, deck, deck], new Map(), 42);
  const p = g.active;
  g.turn = 9;
  p.stats.t = 3;
  p.observations.end(g, p);
  const spell = g.card(
    compile("Name:Response\nManaCost:0\nTypes:Instant"),
    p,
    "Hand",
  );
  p.Hand.push(spell);
  g.turn = 10;
  assert.ok(g.play(spell));
  g.priority();
  g.turn = 13;
  p.stats.t = 4;
  g.expire("start");
  p.observations.end(g, p);
  g.turn = 17;
  p.stats.t = 5;
  g.expire("start");
  for (let i = 0; i < 2; i++) {
    const land = g.card(forest, p, "Hand");
    p.Hand.push(land);
    g.playLand(land);
  }
  p.observations.end(g, p);
  const stats = p.observations.finish(g, p);
  assert.equal(stats.castsByTurn3, 0);
  assert.equal(stats.cardsCast, 1);
  assert.equal(stats.missedLandDrops, 2);
  assert.equal(stats.idleTurns, 1);
});
