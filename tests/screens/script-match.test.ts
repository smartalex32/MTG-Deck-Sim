import test from "node:test";
import assert from "node:assert/strict";
import type { GameDeckCopy } from "../../src/deck/types.ts";
import { aggregate, gameSeed } from "../../src/game/simulate.ts";
import { compile } from "../../src/sim/compile.ts";
import type { Work, Reply } from "../../src/sim/match.worker.ts";
import { play } from "../../src/sim/play.ts";
import {
  simulate,
  usesScripts,
  type Progress,
} from "../../src/screens/test/sim.ts";
import { scriptSummary } from "../../src/screens/test/scriptMatch.ts";

const land = compile("Name:Hill\nTypes:Basic Land Mountain\nManaCost:no cost");
const leader = compile(
  "Name:Guide\nTypes:Legendary Creature\nManaCost:R\nPT:8/8\nK:Flying\nK:Haste",
);
const creature = compile("Name:Hiker\nTypes:Creature\nManaCost:R\nPT:3/3");
const deck = {
  name: "Example",
  identity: 8,
  commander: true,
  main: [...Array(38).fill(land), ...Array(61).fill(creature)],
  commanders: [leader],
};
const prepared = {
  decks: [deck, { ...deck, commanders: [creature] }],
  tokens: new Map(),
};
const sample = (seed: number) =>
  play(prepared.decks, prepared.tokens, seed).result;
const copy = {
  format: "commander",
  commanders: [{}],
} as unknown as GameDeckCopy;
const job = {
  type: "match" as const,
  decks: [copy, copy],
  games: 12,
  seed: 31,
};
function fake(count: number, fail?: "load" | "crash" | "hang") {
  const seeds: number[] = [];
  let active = 0;
  const pool = () => ({
    base: "unused",
    count,
    gameTimeout: fail === "hang" ? 10 : 5000,
    create: () => {
      active++;
      let stopped = false;
      const worker = {
        onmessage: (_event: { data: Reply }) => {},
        onerror: () => {},
        terminate() {
          if (!stopped) active--;
          stopped = true;
        },
        postMessage(work: Work) {
          if (work.type === "game") seeds.push(work.seed);
          setTimeout(
            () => {
              if (stopped) return;
              if (work.type === "load")
                worker.onmessage({
                  data:
                    fail === "load"
                      ? { type: "failed" }
                      : { type: "ready", prepared, partial: ["Example"] },
                });
              else if (fail === "crash" && seeds.length > 1) worker.onerror();
              else if (fail !== "hang")
                worker.onmessage({
                  data: { type: "played", result: sample(work.seed) },
                });
            },
            work.type === "game" && work.seed === 31 ? 6 : 0,
          );
        },
      };
      return worker as unknown as Worker;
    },
  });
  return { pool, seeds, active: () => active };
}
test("only Commander duels select the script pool", async () => {
  assert.ok(usesScripts(job));
  for (const decks of [
    [copy, copy, copy, copy],
    [copy, { ...copy, format: "brawl" as const }],
    Array(2).fill({ ...copy, format: "modern" }),
  ]) {
    const other = { ...job, decks };
    assert.ok(!usesScripts(other));
    const result = await simulate(
      other,
      () => {},
      new AbortController().signal,
      () => assert.fail("started the script worker"),
      async () => ({ done: job.games }),
    );
    assert.equal(result.engine, "table");
    assert.equal(result.fallback, false);
  }
});
test("one or four workers give identical ordered summaries and no workers survive", async () => {
  const seeds = Array.from({ length: job.games }, (_, i) =>
    gameSeed(job.seed, i),
  );
  const expected = scriptSummary(seeds.map(sample));
  for (const count of [1, 4]) {
    const f = fake(count);
    const result = await simulate(
      job,
      () => {},
      new AbortController().signal,
      f.pool,
      async () => assert.fail("unexpected fallback"),
    );
    assert.deepEqual(result.match, expected);
    assert.equal(result.engine, "script");
    assert.deepEqual(result.partial, ["Example"]);
    assert.deepEqual(f.seeds, seeds);
    assert.equal(f.active(), 0);
  }
});
test("loading failure, absent commander, worker crash and stall restart the whole matchup once", async () => {
  for (const failure of ["load", "missing", "crash", "hang"] as const) {
    const f = fake(1, failure === "missing" ? undefined : failure);
    const updates: Progress[] = [];
    let count = 0;
    const next =
      failure === "missing"
        ? { ...job, decks: [copy, { ...copy, commanders: [] }] }
        : job;
    const result = await simulate(
      next,
      (p) => updates.push(p),
      new AbortController().signal,
      f.pool,
      async (sent, report) => {
        assert.deepEqual(sent, next);
        count++;
        const done = {
          done: job.games,
          match: aggregate(Array(job.games).fill(sample(77)), 2),
        };
        report(done);
        return done;
      },
    );
    assert.equal(result.engine, "table");
    assert.equal(result.fallback, true);
    assert.equal(result.match?.games, job.games);
    assert.equal(updates.at(-2)?.done, 0);
    assert.equal(updates.at(-2)?.match, undefined);
    if (failure === "crash") assert.equal(updates[0].engine, "script");
    assert.equal(count, 1);
    assert.equal(f.active(), 0);
  }
});
test("Stop terminates all workers and does not initiate a fallback", async () => {
  const f = fake(3),
    abort = new AbortController();
  const r = await simulate(
    job,
    () => abort.abort(),
    abort.signal,
    f.pool,
    async () => assert.fail("fallback"),
  );
  assert.equal(f.active(), 0);
  assert.equal(r.done, 1);
});
test("limits are excluded from wins, losses, intervals and insight samples", () => {
  const game = sample(2);
  assert.equal(game.reason, "win");
  const finished = scriptSummary([game]);
  const summary = scriptSummary([
    game,
    { ...game, reason: "stuck", winners: [] },
    { ...game, reason: "turn limit", winners: [] },
  ]);
  assert.equal(summary.games, 3);
  assert.equal(summary.unfinished, 2);
  assert.deepEqual(summary.decks, finished.decks);
  for (const { outcomes } of summary.decks) {
    assert.equal(outcomes!.won.games + outcomes!.lost.games, 1);
    assert.equal(outcomes!.won.metrics.unspentMana.count, 0);
  }
});
