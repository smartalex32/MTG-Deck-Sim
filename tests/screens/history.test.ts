import test from "node:test";
import assert from "node:assert/strict";
import { outcomeTotals } from "../../src/game/simulate.ts";
import { insights, overall, rateOf, reasons, takeaway, type Run } from "../../src/screens/test/history.ts";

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

test("a stopped run does not favor the matchup that was played most", () => {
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

test("the takeaway names the worst mana problem, weighted by games", () => {
  const mana = (...results: [games: number, manaScrew: number, colorScrew: number, flood: number][]) => ({
    matches: results.map(([games, manaScrew, colorScrew, flood]) => ({ opponents: [], result: { games, decks: [{ manaScrew, colorScrew, flood }] } })),
  }) as unknown as Run;
  assert.match(takeaway(mana([100, 0.4, 0.3, 0]))!, /^Short on lands in 40% of games/);
  assert.match(takeaway(mana([10, 0, 0, 0], [90, 0, 0, 0.3]))!, /^Drew too many lands in 27% of games/);
  assert.equal(takeaway(mana([100, 0.1, 0.1, 0.05])), null);
  assert.equal(takeaway(mana([10, 0.9, 0, 0])), null, "too few games to say");
  assert.equal(takeaway(mana()), null);
});

test("history without a breakdown still opens and has no invented data", () => {
  const old = JSON.parse(JSON.stringify(run([13, 20]))) as Run;
  assert.equal(overall(old).rate, 0.65);
  assert.equal(insights(old, { id: "a", name: "Mine" }).size, 0);
});

test("breakdowns combine games across matchups, keeping each metric's own sample size", () => {
  const mine = { id: "a", name: "Mine" };
  const matches = [10, 3].map((games) => {
    const won = outcomeTotals();
    const lost = outcomeTotals();
    lost.games = games;
    lost.problems.stuck = 1;
    lost.stuckCards.Mystery = 1;
    lost.metrics.handByTurn5 = { sum: games, count: games - 1 };
    const decks = [{ outcomes: { won, lost } }, { outcomes: { won: lost, lost: won } }];
    return { opponents: [mine], result: { games, decks } };
  });
  const data = insights(JSON.parse(JSON.stringify({ matches })), mine);
  const [own, opponent] = [...data.values()];
  assert.equal(own.lost.games, 13);
  assert.equal(own.lost.problems.stuck, 2);
  assert.equal(own.lost.stuckCards.Mystery, 2);
  assert.deepEqual(own.lost.metrics.handByTurn5, { sum: 13, count: 11 });
  assert.equal(opponent.won.games, 13);
  assert.equal(opponent.lost.games, 0);
});

test("only problems that go with losing are reasons", () => {
  const won = outcomeTotals(), lost = outcomeTotals();
  Object.assign(won, { games: 20 });
  Object.assign(lost, { games: 20 });
  Object.assign(won.problems, { empty: 8, short: 1 });
  Object.assign(lost.problems, { empty: 4, short: 6, color: 3 });
  assert.deepEqual(reasons(won, lost), { why: ["short", "color"], also: ["empty"] });
  won.games = 5; // too few wins to compare with
  assert.deepEqual(reasons(won, lost)?.why, ["short", "empty", "color"]);
  lost.games = 9;
  assert.equal(reasons(won, lost), null);
});

test("old browser history is a table result and comparisons require the same simulator", async t => {
  const { runsOf, comparableRuns, saveRuns } = await import("../../src/screens/test/history.ts");
  const old = {...run([11,20]), id:"old", mode:"duel" as const};
  let data = JSON.stringify({example:[old]});
  const previous = Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:()=>data,setItem:(_key:string,value:string)=>{data=value;}}});
  t.after(()=>{ if(previous) Object.defineProperty(globalThis,"localStorage",previous); else Reflect.deleteProperty(globalThis,"localStorage"); });
  const [loaded] = runsOf("example");
  assert.equal(loaded.engine,"table");
  const next = {...old,id:"new",engine:"script" as const, partial:["Example"]};
  assert.ok(!comparableRuns(loaded,next));
  assert.ok(comparableRuns(loaded,{...next,engine:"table"}));
  assert.ok(!comparableRuns(loaded,{...old,id:"pod",mode:"pod"}));
  assert.ok(saveRuns("example",[next,loaded]));
  assert.deepEqual(runsOf("example").map(r=>r.engine),["script","table"]);
  assert.deepEqual(runsOf("example")[0].partial,["Example"]);
});

test("a fallback opponent gets a separate saved result and a separate average", async () => {
  const {splitRuns} = await import("../../src/screens/test/history.ts");
  const both = run([7,10],[2,10],[0,0]);
  const [duel,table] = splitRuns({...both,id:"session",partial:["Example"],matches:both.matches.map((match,i)=>({...match,engine:i===0?"script":"table",fallback:i===1}))});
  assert.notEqual(duel.id,table.id);
  assert.equal(overall(duel).rate,0.7);
  assert.equal(overall(table).rate,0.2);
  assert.equal(table.matches[0].fallback,true);
  assert.ok(table.separate && duel.separate);
  assert.equal(table.partial,undefined);
});

test("only finished games contribute to the overall win rate", () => {
  const sample = run([4,10],[0,4]);
  const report = overall({...sample,matches:sample.matches.map(m=>({...m,result:{...m.result!,unfinished:4}}))});
  assert.equal(report.games,6);
  near(report.rate,4/6);
});

test("unversioned and older histories remain readable but cannot compare to a new release", async () => {
  const { SIMULATOR_VERSION, simulatorLabel, comparableRuns, evenRate } = await import("../../src/screens/test/history.ts");
  assert.equal(evenRate("pod"), 0.25);
  assert.equal(evenRate("duel"), 0.5);
  for (const engine of ["script","table"] as const) {
    const old = { ...run([3, 20]), engine, mode: "pod" as const, id: "old" };
    const current = { ...old, id: "now", simulatorVersion: SIMULATOR_VERSION };
    assert.ok(!comparableRuns(current, old));
    assert.ok(!comparableRuns(old, current));
    assert.ok(!comparableRuns(current, { ...old, simulatorVersion: SIMULATOR_VERSION + 1 }));
    assert.ok(comparableRuns(current, { ...current, id: "other", version: "different deck edit" }));
    assert.match(simulatorLabel(old), /older version/);
    assert.equal(simulatorLabel(current), engine === "script" ? "Simulator" : "Basic simulator");
  }
});

test("pod loss insights compare observed problem games to 25% and hide unreliable counts", async () => {
  const { podReasons } = await import("../../src/screens/test/history.ts");
  const won = outcomeTotals(), lost = outcomeTotals();
  won.games = 12;
  lost.games = 9;
  assert.equal(podReasons(won, lost), null);
  lost.games = 36;
  Object.assign(won.problems, { short: 1, slow: 3, empty: 4 });
  Object.assign(lost.problems, { short: 9, slow: 9, empty: 6, flood: 8, color: 12, stuck: 13 });
  assert.deepEqual(podReasons(won, lost), [
    { problem: "short", games: 10, wins: 1, winRate: 0.1, baselineWinRate: 0.25, shortfall: 0.15 },
  ]);
});
