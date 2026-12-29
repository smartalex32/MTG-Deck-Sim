import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../../src/sim/compile.ts";
import { play } from "../../src/sim/play.ts";
import { Game } from "../../src/sim/game.ts";
import { attack, block, land, mulligan } from "../../src/sim/ai.ts";
const forest = compile("Name:Green\nTypes:Basic Land Forest\nManaCost:no cost");
const scout = compile(
  "Name:Runner\nTypes:Creature Scout\nManaCost:G\nPT:2/2\nK:Haste",
);
const deck = {
  name: "invented",
  commander: false,
  identity: 0,
  commanders: [],
  main: [...Array(24).fill(forest), ...Array(36).fill(scout)],
};
test("a reproducible game to lethal uses only the supplied scripts", () => {
  const run = () => play([deck, deck], new Map(), 42).record;
  const record = run();
  assert.deepEqual(record, run());
  assert.equal(record.status, "completed");
  assert.ok(record.s.every((s) => s.cast.length && s.land.length));
});
test("London mulligan redraws a flooded hand, then tucks a card", () => {
  const g = new Game([deck, deck], new Map(), 1);
  const p = g.players[0];
  p.Library.sort((a, b) => Number(a.is("Land")) - Number(b.is("Land")));
  mulligan(g, p);
  assert.ok(p.stats.keep < 7);
  assert.equal(p.Hand.length + p.Library.length, 60);
  assert.equal(land(g, p)?.def, forest);
});
test("attackers avoid a losing block and defenders block to survive", () => {
  const g = new Game([deck, deck], new Map(), 1);
  const [p, o] = g.players;
  const c = g.card(scout, p, "Battlefield"),
    b = g.card(compile("Name:Guard\nTypes:Creature\nPT:4/5"), o, "Battlefield");
  g.enter(c);
  g.enter(b);
  assert.deepEqual(attack(g, p, o), []);
  b.attacking = p;
  p.life = 4;
  assert.ok(block(g, p).has(b));
});

test("the seed stride balances starting seats independently of deck size", () => {
  const starts = Array.from(
    { length: 100 },
    (_, i) => new Game([deck, deck], new Map(), 1 + i * 7919).active.id,
  );
  assert.equal(starts.filter((id) => id === 0).length, 50);
});

test("stress invariants distinguish a physical card from a fresh object, token or stack item", () => {
  const g = new Game([deck, deck], new Map(), 6);
  g.enableChecks();
  const p = g.players[0],
    old = p.Library.find((c) => c.creature)!,
    card = g.move(old, "Hand")!;
  assert.notEqual(card.id, old.id);
  assert.equal(card.physical, old.physical);
  g.check!();
  p.Hand.push(card);
  assert.throws(() => g.check!(), /duplicate/);
  p.Hand.pop();
  p.Hand.pop();
  assert.throws(() => g.check!(), /lost/);
  p.Hand.push(card);
  p.pool.G = -1;
  assert.throws(() => g.check!(), /invalid mana/);
  p.pool.G = 1;
  assert.ok(g.play(card));
  g.check!();
  g.priority();
  const token = g.card(scout, p, "Battlefield");
  token.token = true;
  g.enter(token);
  g.check!();
  g.die([token]);
  g.check!();
});
