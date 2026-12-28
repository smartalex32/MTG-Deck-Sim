import test from "node:test";
import assert from "node:assert/strict";
import { overall, rateOf, type Run } from "../src/screens/test/history.ts";

const run = (...results: [wins: number, games: number][]) => ({
  matches: results.map(([wins, games], index) => ({ opponents: [{ id: `${index}`, name: "" }], result: games ? { games, decks: [{ wins }] } : null })),
}) as unknown as Run;
const near = (actual: number, expected: number, by = 0.001) => assert.ok(Math.abs(actual - expected) < by, `${actual} is not ${expected}`);

test("one matchup has its own rate and range", () => {
  const one = overall(run([13, 20]));
  const own = rateOf(13, 20);
  near(one.rate, own.rate);
  near(one.low, own.low);
  near(one.high, own.high);
});

test("a stopped run does not favour the matchup that was played most", () => {
  const full = overall(run([335, 500], [140, 500]));
  const stopped = overall(run([345, 500], [19, 61], [0, 0]));
  near(full.rate, 0.475);
  near(stopped.rate, 0.5, 0.002);
  assert.ok(stopped.low < full.high, "the same deck is not a real difference");
  assert.ok(stopped.high - stopped.low > full.high - full.low, "fewer games, wider range");
});

test("sweeps and empty runs stay finite", () => {
  const sweep = overall(run([20, 20], [20, 20]));
  assert.equal(sweep.rate, 1);
  assert.ok(sweep.low > 0.8 && sweep.low < 1);
  assert.equal(overall(run()).games, 0);
});
