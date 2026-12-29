import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../../src/sim/compile.ts";
import { play } from "../../src/sim/play.ts";
import { Game } from "../../src/sim/game.ts";
import { declare, damage } from "../../src/sim/combat.ts";
import {
  attack,
  block,
  land,
  mulligan,
  cycleAtEnd,
  modeValue,
  target,
} from "../../src/sim/ai.ts";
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

test("danger threshold saves life before a hit becomes lethal and retains a guard against tapped attackers", () => {
  const g = new Game([deck, deck], new Map(), 12);
  const [p, o] = g.players;
  const guard = g.card(scout, p, "Battlefield"),
    threat = g.card(
      compile("Name:Threat\nTypes:Creature\nPT:5/5"),
      o,
      "Battlefield",
    );
  g.enter(guard);
  g.enter(threat);
  p.life = 8;
  threat.attacking = p;
  assert.ok(block(g, p).has(threat));
  guard.blocking = undefined;
  threat.attacking = undefined;
  threat.tapped = true;
  assert.deepEqual(attack(g, p, o), []);
  p.life = 20;
  assert.deepEqual(attack(g, p, o), [guard]);
});
test("three blockers can take down one attacker without all dying", () => {
  const g = new Game([deck, deck], new Map(), 12),
    [p, o] = g.players;
  const a = g.card(
    compile("Name:Threat\nTypes:Creature\nPT:5/6"),
    o,
    "Battlefield",
  );
  g.enter(a);
  a.attacking = p;
  for (let i = 0; i < 3; i++) g.enter(g.card(scout, p, "Battlefield"));
  assert.ok(block(g, p).has(a));
  assert.equal(g.field.filter((c) => c.blocking === a).length, 3);
});
test("an attack assigned to a planeswalker reduces loyalty and deals no damage to its controller", () => {
  const g = new Game([deck, deck], new Map(), 12),
    [p, o] = g.players;
  const walker = g.card(
    compile("Name:Planner\nTypes:Planeswalker\nLoyalty:3"),
    o,
    "Battlefield",
  );
  const a = g.card(scout, p, "Battlefield");
  g.enter(walker);
  g.enter(a);
  declare(g, attack(g, p, o), o);
  damage(g, new Set());
  assert.equal(o.life, 20);
  assert.equal(walker.counters.LOYALTY, 1);
});
test("the opponent's end step cycles an uncastable card and keeps a playable spell", () => {
  const g = new Game([deck, deck], new Map(), 12),
    p = g.players[1];
  for (const n of [7, 1])
    p.Hand.push(
      g.card(
        compile(
          "Name:Option" +
            n +
            "\nTypes:Creature\nPT:2/2\nManaCost:" +
            n +
            "\nK:Cycling:1",
        ),
        p,
        "Hand",
      ),
    );
  p.pool.C = 2;
  cycleAtEnd(g, p);
  assert.equal(p.Graveyard.length, 1);
  assert.equal(p.Graveyard[0].def.mv, 7);
});
test("mode selection prefers removing an opposing threat over a bonus life point", () => {
  const g = new Game([deck, deck], new Map(), 12),
    [p, o] = g.players;
  const card = g.card(
    compile(
      "Name:Choice\nTypes:Instant\nManaCost:0\nA:SP$ Charm | Choices$ Bonus,Answer\nSVar:Bonus:DB$ GainLife | LifeAmount$ 1\nSVar:Answer:DB$ Destroy | ValidTgts$ Creature",
    ),
    p,
    "Hand",
  );
  const threat = g.card(scout, o, "Battlefield");
  g.enter(threat);
  p.Hand.push(card);
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);
  g.modeScore = (r, ctx) => modeValue(g, r, ctx);
  assert.ok(g.play(card));
  g.priority();
  assert.equal(p.life, 20);
  assert.ok(!g.field.includes(threat));
});

test("healthy seats decline even trades while danger justifies a block", () => {
  const g = new Game([deck, deck], new Map(), 1);
  const [p, o] = g.players;
  const a = g.card(scout, p, "Battlefield"),
    b = g.card(scout, o, "Battlefield");
  g.enter(a);
  g.enter(b);
  assert.deepEqual(attack(g, p, o), []);
  a.attacking = o;
  assert.equal(block(g, o).size, 0);
  o.life = 2;
  assert.ok(block(g, o).has(a));
});
