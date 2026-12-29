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
const pod = { ...job, decks: [copy, copy, copy, copy] };
const four = { ...prepared, decks: [...prepared.decks, ...prepared.decks] };
const podSample = (seed: number) => play(four.decks, four.tokens, seed).result;

function fake(count: number, fail?: "load" | "crash" | "hang" | "slow", seats = 2) {
  const seeds: number[] = [];
  let active = 0;
  const pool = () => ({
    base: "unused",
    count,
    gameTimeout: fail === "hang" ? 10 : fail === "slow" ? 100 : 5000,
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
                      : { type: "ready", prepared: seats === 4 ? four : prepared, partial: ["Example"] },
                });
              else if (fail === "crash" && seeds.length > 1) worker.onerror();
              else if (fail !== "hang" && !(fail === "slow" && work.seed === job.seed))
                worker.onmessage({
                  data: { type: "played", result: seats === 4 ? podSample(work.seed) : sample(work.seed) },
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
test("only two or four Commander seats select the script pool", async () => {
  assert.ok(usesScripts(job));
  assert.ok(usesScripts(pod));
  for (const decks of [
    [copy], [copy, copy, copy], [copy, copy, copy, copy, copy],
    [copy, copy, copy, { ...copy, format: "modern" as const }],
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
  const expected = scriptSummary(seeds.map(sample), 2);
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
  const finished = scriptSummary([game], 2);
  const summary = scriptSummary([
    game,
    { ...game, reason: "stuck", winners: [] },
    { ...game, reason: "turn limit", winners: [] },
  ], 2);
  assert.equal(summary.games, 3);
  assert.equal(summary.unfinished, 2);
  assert.deepEqual(summary.decks, finished.decks);
  for (const { outcomes } of summary.decks) {
    assert.equal(outcomes!.won.games + outcomes!.lost.games, 1);
    assert.equal(outcomes!.won.metrics.unspentMana.count, 0);
  }
});

test("one and four workers preserve all four seats and the same ordered pod records", async () => {
  const seeds = Array.from({ length: pod.games }, (_, i) => gameSeed(pod.seed, i));
  const games = seeds.map(podSample);
  const expected = scriptSummary(games, 4);
  assert.equal(expected.decks.length, 4);
  assert.equal(expected.averageOwnTurns, games.reduce((n, g) => n + g.perSeat[0].ownTurns, 0) / games.length);
  for (const count of [1, 4]) {
    const f = fake(count, undefined, 4);
    const result = await simulate(pod, () => {}, new AbortController().signal, f.pool,
      async () => assert.fail("unexpected fallback"));
    assert.deepEqual(result.match, expected);
    assert.deepEqual(f.seeds, seeds);
    assert.equal(result.engine, "script");
    assert.equal(f.active(), 0);
  }
});

test("a timed-out pod game is unfinished and its replacement continues with the next seed", async () => {
  const f = fake(1, "slow", 4);
  const updates: Progress[] = [];
  const result = await simulate(pod, p => updates.push(p), new AbortController().signal, f.pool,
    async () => assert.fail("slow game caused fallback"));
  const seeds = Array.from({ length: pod.games }, (_, i) => gameSeed(pod.seed, i));
  assert.deepEqual(f.seeds, seeds);
  assert.equal(updates[0].match?.unfinished, 1);
  assert.equal(updates[0].match?.decks.length, 4);
  assert.deepEqual(result.match, scriptSummary(seeds.slice(1).map(podSample), 4, pod.games));
  assert.equal(result.match?.unfinished, 1);
  assert.equal(f.active(), 0);
});

test("missing scripts, worker crashes and absent commanders retry all four seats together", async () => {
  for (const failure of ["load", "crash", "missing"] as const) {
    const f = fake(1, failure === "missing" ? undefined : failure, 4);
    const sent = failure === "missing" ? { ...pod, decks: [copy, copy, copy, { ...copy, commanders: [] }] } : pod;
    const updates: Progress[] = [];
    const result = await simulate(sent, p => updates.push(p), new AbortController().signal, f.pool,
      async job => {
        assert.deepEqual(job, sent);
        assert.deepEqual(updates.at(-1), { done: 0, engine: "table", fallback: true });
        return { done: pod.games, match: aggregate(Array(pod.games).fill(podSample(3)), 4) };
      });
    assert.equal(result.engine, "table");
    assert.equal(result.match?.decks.length, 4);
    assert.equal(result.fallback, true);
    assert.equal(f.active(), 0);
  }
});

test("a pod stopped during fallback cannot save provisional script games", async () => {
  const f = fake(1, "crash", 4);
  const control = new AbortController();
  const result = await simulate(pod, p => { if (p.fallback) control.abort(); }, control.signal, f.pool,
    async () => assert.fail("fallback after Stop"));
  assert.deepEqual(result, { done: 0, engine: "table", fallback: true });
  assert.equal(f.active(), 0);
});

test("pod limits and draws contribute no loss observation at any seat", () => {
  const game = podSample(11);
  const result = scriptSummary([game, { ...game, reason: "draw", winners: [] },
    { ...game, reason: "turn limit", winners: [] }], 4);
  assert.equal(result.unfinished, 1);
  assert.equal(result.draws, 1);
  for (const { outcomes } of result.decks) {
    assert.equal(outcomes!.won.games + outcomes!.lost.games, 1);
    assert.equal(outcomes!.lost.metrics.unspentMana.count, 0);
    assert.equal(outcomes!.lost.problems.color + outcomes!.lost.problems.stuck, 0);
  }
});
