import assert from "node:assert/strict";
import { test } from "node:test";
import { castCost, emptyPool, isPlayable, manaChoices, manaSources, parseCost, solve } from "../../src/game/mana.ts";
import type { CardData } from "../../src/cards/types.ts";
import { C, card, lands, must, put, table } from "./helpers.ts";

/** Names of what gets tapped, or null when it cannot be paid. */
function pay(cost: string, board: readonly (readonly [CardData, number])[], x = 0, pool = {}): string[] | null {
  const state = table("duel");
  for (const [data, count] of board) lands(state, 0, data, count);
  const result = solve(parseCost(cost, x), { ...emptyPool(), ...pool }, manaSources(state, 0));
  return result && result.taps.map((tap) => state.defs[state.cards[tap.card].defId].name).sort();
}

test("costs are read with hybrid, phyrexian, X and colorless symbols", () => {
  assert.deepEqual(parseCost("{X}{2}{W}{U/B}{2/R}{G/P}{C}", 3), { generic: 5, pips: [{ mask: 1 }, { mask: 6 }, { mask: 8, generic: 2 }, { mask: 16, life: 2 }, { mask: 32 }] });
});

test("payments use the least flexible sources", () => {
  const treasure = card({ name: "Treasure", type: "Token Artifact — Treasure", text: "{T}, Sacrifice this artifact: Add one mana of any color." });
  assert.deepEqual(pay("{1}{G}", [[C.forest, 2], [C.tower, 1]]), ["Forest", "Forest"]);
  assert.deepEqual(pay("{2}", [[C.forest, 1], [C.solRing, 1], [C.tower, 1]]), ["Sol Ring"]);
  assert.deepEqual(pay("{G}{U}", [[C.tower, 1], [C.forest, 1]]), ["Command Tower", "Forest"]);
  assert.deepEqual(pay("{U}{R}", [[C.shock, 1], [C.island, 1]]), ["Island", "Steam Vents"]);
  assert.deepEqual(pay("{R}", [[C.confluence, 1], [C.mountain, 1]]), ["Mountain"]);
  assert.deepEqual(pay("{1}", [[treasure, 1], [C.forest, 1]]), ["Forest"]);
  assert.deepEqual(pay("{C}", [[C.forest, 3], [C.solRing, 1]]), ["Sol Ring"]);
  assert.equal(pay("{C}", [[C.forest, 3]]), null);
  assert.equal(pay("{U}{U}", [[C.shock, 1], [C.mountain, 5]]), null);
  assert.deepEqual(pay("{G/P}{1}", [[C.island, 1]]), ["Island"]);
  assert.deepEqual(pay("{2/W}", [[C.forest, 2]]), ["Forest", "Forest"]);
  assert.deepEqual(pay("{X}{R}", [[C.mountain, 4]], 3), Array(4).fill("Mountain"));
  assert.deepEqual(pay("{1}{R}", [[C.mountain, 1]], 0, { G: 1 }), ["Mountain"]);
});

test("signets need mana from elsewhere", () => {
  assert.equal(pay("{U}", [[C.signet, 1]]), null);
  assert.deepEqual(pay("{U}{B}", [[C.signet, 1], [C.forest, 1]]), ["Dimir Signet", "Forest"]);
  assert.equal(pay("{W}{B}", [[C.signet, 1], [C.plains, 1]]), null);
  assert.deepEqual(pay("{3}", [[C.signet, 1], [C.forest, 2]]), ["Dimir Signet", "Forest", "Forest"]);
});

test("surplus floats, pain costs life, sick creatures cannot help", () => {
  const state = table("duel");
  const ring = put(state, 0, C.solRing);
  must(state, 0, { type: "cast", card: put(state, 0, C.greaves, "hand").id });
  assert.equal(ring.tapped, true);
  assert.equal(state.players[0].mana.C, 1);
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  put(state, 0, C.confluence);
  must(state, 0, { type: "cast", card: put(state, 0, C.bolt, "hand").id });
  assert.equal(state.players[0].life, 19);
  put(state, 0, C.elf, "battlefield", { sinceTurn: state.turn });
  assert.equal(manaSources(state, 0).length, 0);
  assert.deepEqual(manaChoices(state, put(state, 0, C.shock)), ["U", "R"]);
});

test("counting lands: Cradle and friends", () => {
  const state = table("duel");
  put(state, 0, card({ name: "Cradle", type: "Legendary Land", text: "{T}: Add {G} for each creature you control." }));
  assert.equal(manaSources(state, 0).length, 0);
  lands(state, 0, C.bear, 3);
  assert.equal(manaSources(state, 0)[0].options[0].units.length, 3);
});

test("the solver stays fast and exact with many sources", () => {
  const state = table("duel");
  for (const data of [C.plains, C.island, C.swamp, C.mountain, C.forest, C.shock, C.gate, C.tower, C.solRing, C.signet]) lands(state, 0, data, 4);
  const sources = manaSources(state, 0);
  const start = performance.now();
  for (let i = 0; i < 200; i++) assert.ok(solve(parseCost("{8}{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}"), emptyPool(), sources));
  assert.equal(solve(parseCost("{W}{W}{W}{W}{W}{W}{W}{W}{W}{W}"), emptyPool(), sources), null);
  assert.ok(performance.now() - start < 1500);
});

test("every payment covers its cost: random boards against brute force", () => {
  let seed = 3;
  const rnd = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
  const pool = [C.plains, C.island, C.mountain, C.shock, C.gate, C.tower, C.solRing];
  for (let round = 0; round < 400; round++) {
    const state = table("duel");
    const board = Array.from({ length: 1 + rnd(5) }, () => put(state, 0, pool[rnd(pool.length)], "battlefield", { tapped: false }));
    const cost = parseCost(`{${rnd(3)}}${["{W}", "{U}", "{R}", "{U/R}", "{C}"].filter(() => rnd(3) === 0).join("")}`);
    const sources = manaSources(state, 0);
    const units = board.flatMap((c) => sources.find((s) => s.card === c.id)!.options[0].units);
    // Exhaustive: give each unit to a symbol or to generic mana.
    const possible = (at: number, left: readonly number[]): boolean => {
      if (at === cost.pips.length) return left.length >= cost.generic;
      return left.some((unit, i) => (unit & cost.pips[at].mask) !== 0 && possible(at + 1, left.filter((_, j) => j !== i)));
    };
    assert.equal(solve(cost, emptyPool(), sources) !== null, possible(0, units), JSON.stringify(cost));
  }
});

test("playable highlighting follows timing, land drops, tax and mana", () => {
  const state = table("ffa");
  const land = put(state, 0, C.forest, "hand");
  const bear = put(state, 0, C.bear, "hand");
  const bolt = put(state, 0, C.bolt, "hand");
  assert.equal(isPlayable(state, 0, land.id), true);
  assert.equal(isPlayable(state, 0, bear.id), false);
  must(state, 0, { type: "playLand", card: land.id });
  lands(state, 0, C.mountain, 4);
  assert.equal(isPlayable(state, 0, put(state, 0, C.forest, "hand").id), false);
  assert.equal(isPlayable(state, 0, bear.id), true);
  const boss = state.cards[state.players[0].command[0]];
  assert.equal(isPlayable(state, 0, boss.id), true);
  boss.commanderCasts = 1;
  assert.equal(castCost(state, boss)?.generic, 4);
  assert.equal(isPlayable(state, 0, boss.id), false);
  must(state, 0, { type: "endTurn" });
  assert.deepEqual([isPlayable(state, 0, bear.id), isPlayable(state, 0, bolt.id)], [false, true]);
});
