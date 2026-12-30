import { test } from "node:test";
import assert from "node:assert/strict";
import { compile, filter } from "../../src/sim/compile.ts";
import { Game } from "../../src/sim/game.ts";
import { matches } from "../../src/sim/model.ts";
import { lossInsights, summarize } from "../../src/sim/insights.ts";
import { play } from "../../src/sim/play.ts";
import { declare, damage, endCombat } from "../../src/sim/combat.ts";
import {
  castBeforeUntap,
  tricks,
  mulligan,
  main,
  land as chooseLand,
  exploreDiscard,
  declineDraw,
  block,
  chooseDefender,
  target,
  vote,
  attack,
} from "../../src/sim/ai.ts";

const land = compile("Name:Field\nTypes:Basic Land Plains\nManaCost:no cost");
const bear = compile("Name:Bear\nTypes:Creature Bear\nPT:2/2\nManaCost:1 G");
const deck = {
  name: "Pod",
  main: [],
  commanders: [],
  commander: true,
  identity: 17,
};
function pod() {
  const g = new Game(Array(4).fill(deck), new Map(), 0);
  const [a, b, c, d] = g.players;
  const add = (p = a, def = bear) => {
    const card = g.card(def, p, "Battlefield");
    g.enter(card);
    card.sick = false;
    return card;
  };
  return { g, a, b, c, d, add };
}
function effect(text: string) {
  const r = compile("Name:Action\nTypes:Sorcery\nManaCost:0\nA:SP$ " + text)
    .rules[0];
  assert.ok(!r.blocked, text);
  return r;
}
test("London gives one free redraw in pods and counts actual mulligans", () => {
  const { g, a } = pod();
  a.deck = { ...deck, main: [...Array(8).fill(land), ...Array(12).fill(bear)] };
  a.Library = a.deck.main.map((d) => g.card(d, a, "Library"));
  g.shuffle = (cards) => {
    cards.reverse();
    cards.push(...cards.splice(0, 3));
  };
  mulligan(g, a);
  assert.equal(a.stats.keep, 7);
  assert.equal(summarize(g, "completed").perSeat[0].mulligans, 1);
});
test("first player draws, own turns stop on exit and remaining seats skip departures", () => {
  const decks = [7, 8, 9, 10].map((n) => ({
    ...deck,
    main: Array(n).fill(land),
  }));
  const { result, record } = play(decks, new Map(), 0, undefined, true);
  assert.equal(result.baselineWinRate, 0.25);
  assert.deepEqual(result.winners, [3]);
  assert.deepEqual(
    result.perSeat.map((x) => x.ownTurns),
    [1, 2, 3, 2],
  );
  assert.deepEqual(
    record.s.map((s) => s.hand.length),
    [0, 1, 2, 2],
  );
  assert.deepEqual(
    result.perSeat.map((x) => x.board.lands),
    [0, 1, 2, 2],
  );
  assert.equal(result.turns, 8);
});
test("departures end gain-control effects, exile foreign entries and clear owned objects and abilities", () => {
  const { g, a, b, c, d, add } = pod();
  const stolen = add(a),
    owned = add(b),
    host = add(c);
  const steal = effect("GainControl | ValidTgts$ Creature");
  for (const [target, me] of [
    [stolen, c],
    [stolen, b],
    [owned, d],
  ] as const)
    g.effect({ host, me, target }, steal);
  const foreign = add(d);
  foreign.base = foreign.ctrl = b;
  const ability = { me: b, host, rule: effect("GainLife | LifeAmount$ 5") };
  g.pending.push(ability);
  g.delayed.push(ability);
  g.stack.push(ability, { me: d, host: owned, spell: true });
  g.monarch = g.initiative = b;
  b.life = 0;
  g.priority();
  assert.equal(stolen.ctrl, c);
  assert.deepEqual(g.field, [stolen, host]);
  assert.equal(d.Exile[0].physical, foreign.physical);
  assert.equal(g.stack.length + g.delayed.length + g.pending.length, 0);
  assert.equal(g.monarch, a);
  assert.equal(g.initiative, a);
  assert.equal(a.rooms, 1);
  c.life = 0;
  g.priority();
  assert.equal(stolen.ctrl, a);
  assert.ok(stolen.sick);
});
test("commander damage uses physical identity across changes of controller and separate victims", () => {
  const { g, a, b, c, d, add } = pod();
  const first = add(a),
    second = add(b);
  first.commander = second.commander = true;
  g.hit(first, c, 11, true);
  g.hit(second, c, 10, true);
  g.hit(first, d, 10, true);
  g.state();
  assert.ok(!c.lost && !d.lost);
  first.ctrl = b;
  g.hit(first, c, 10, true);
  g.state();
  assert.equal(c.observations.eliminatedBy, "commander damage");
  assert.ok(!d.lost);
});
test("state checks remove simultaneous losers together and allow a draw", () => {
  const { g, a, b, c, d, add } = pod();
  g.monarch = g.initiative = a;
  a.life = b.life = 0;
  g.priority();
  assert.equal(g.monarch, c);
  assert.equal(g.initiative, c);
  g.draw(c);
  g.hit(add(d), d, 40);
  g.priority();
  assert.equal(summarize(g, "completed").reason, "draw");
  assert.equal(c.observations.eliminatedBy, "library");
});
test("APNAP places triggers in turn order and resolves in reverse, skipping an eliminated seat", () => {
  const { g, a, b, c, d, add } = pod();
  g.active = c;
  d.life = 0;
  const order: number[] = [];
  g.respond = (item) => {
    order.push(item.me.id);
    return false;
  };
  for (const me of [a, c, b, d])
    g.pending.push({
      host: add(me),
      me,
      rule: effect("GainLife | LifeAmount$ 1"),
    });
  g.priority();
  assert.deepEqual(order, [1, 0, 2]);
});

test("split attacks use their own defending player, attack triggers, blockers and Myriad copies", () => {
  const { g, a, b, c, d, add } = pod();
  const one = add(
    a,
    compile(
      "Name:Scout\nTypes:Creature\nPT:2/2\nK:Myriad\nT:Mode$ Attacks | ValidCard$ Card.Self | Execute$ Hit\nSVar:Hit:DB$ LoseLife | Defined$ TriggeredDefendingPlayer | LifeAmount$ 2",
    ),
  );
  const two = add(a),
    three = add(a);
  const walker = add(c, compile("Name:Guard\nTypes:Planeswalker\nLoyalty:5"));
  walker.counters.LOYALTY = 5;
  two.walker = walker;
  const guard = add(b, compile("Name:Wall\nTypes:Creature\nPT:3/4"));
  declare(g, [one, two, three], b, new Map([[three, d]]));
  assert.equal(b.life, 38);
  assert.equal(a.attackersDeclared, 3);
  assert.deepEqual(
    g.field.filter((x) => x.token).map((x) => x.attacking?.id),
    [2, 3],
  );
  const blocked = new Set([b, c, d].flatMap((p) => [...block(g, p)]));
  assert.equal(guard.blocking, one);
  damage(g, blocked);
  assert.equal(walker.counters.LOYALTY, 3);
  assert.deepEqual([b.life, c.life, d.life], [38, 38, 36]);
  assert.deepEqual(
    a.stats.dmg.map((x) => x[2]),
    [3, 2, 3],
  );
  endCombat(g);
  assert.ok(!g.field.some((x) => x.token));
});
test("multiple goads avoid both sources until their own turns", () => {
  const { g, a, b, c, d, add } = pod();
  const attack = add(a);
  for (const me of [b, c])
    g.effect(
      { me, host: add(me), target: attack },
      effect("Goad | ValidTgts$ Creature"),
    );
  declare(g, [attack], b);
  assert.equal(attack.attacking, d);
  endCombat(g);
  g.active = b;
  g.expire("start");
  assert.equal(attack.goadedBy, c);
  g.active = c;
  g.expire("start");
  assert.equal(attack.goadedBy, undefined);
});
test("each opponent excludes departed players, targeted opponents respect hexproof, all-player damage is simultaneous", () => {
  const { g, a, b, c, d, add } = pod();
  const ctx = { host: add(a), me: a };
  b.life = 0;
  g.priority();
  c.hexproof = true;
  assert.deepEqual(
    g.legal(
      ctx,
      effect("LoseLife | ValidTgts$ Player.Opponent | LifeAmount$ 2"),
    ),
    [d],
  );
  g.effect(ctx, effect("LoseLife | Defined$ Opponent | LifeAmount$ 3"));
  g.effect(ctx, effect("DamageAll | ValidPlayers$ Opponent | NumDmg$ 2"));
  assert.deepEqual(
    g.players.map((p) => p.life),
    [40, 0, 35, 35],
  );
  g.effect(ctx, effect("DamageAll | ValidPlayers$ Player | NumDmg$ 50"));
  g.priority();
  assert.equal(summarize(g, "completed").reason, "draw");
});
test("an exiled spell is on the stack before sacrificing its jailer", () => {
  const { g, a, b, add } = pod();
  const jailer = add(a);
  const spell = g.card(
    compile(
      "Name:Escape\nTypes:Creature\nPT:1/1\nManaCost:0\nA:SP$ PermanentCreature | Cost$ 0 Sac<1/Creature>",
    ),
    b,
    "Exile",
  );
  spell.permission = g.expiry({ host: jailer, me: a }, "UntilHostLeavesPlay");
  spell.playUntil = Infinity;
  b.Exile.push(spell);
  jailer.exiled.push(spell);
  assert.ok(g.play(spell));
  assert.equal(g.field.length, 0);
  g.priority();
  assert.equal(g.field[0].ctrl, a);
  assert.equal(g.field[0].owner, b);
});
test("a lethal hit cannot give the departed defender a new token", () => {
  const { g, a, b, add } = pod();
  g.tokens.set("bear", bear);
  const host = add(a);
  b.life = 0;
  g.priority();
  g.effect(
    { host, me: a, event: { victim: b } },
    effect("Token | TokenOwner$ TriggeredTarget | TokenScript$ bear"),
  );
  assert.equal(g.field.length, 1);
});

test("threat selection sees the board, the crown, lethal burn and competing planeswalkers", () => {
  const { g, a, b, c, d, add } = pod();
  g.monarch = c;
  assert.equal(chooseDefender(g, a), c);
  g.monarch = undefined;
  const small = add(b);
  const large = add(
    d,
    compile("Name:Colossus\nTypes:Creature\nPT:12/12\nManaCost:9"),
  );
  assert.equal(chooseDefender(g, a), d);
  const ctx = { host: add(), me: a };
  assert.equal(
    target(g, [small, large], effect("Destroy | ValidTgts$ Creature"), ctx),
    large,
  );
  c.life = 2;
  assert.equal(
    target(
      g,
      [small, b, c, d],
      effect("DealDamage | NumDmg$ 3 | ValidTgts$ Any"),
      ctx,
    ),
    c,
  );
  c.life = 40;
  const walker = add(c, compile("Name:Guard\nTypes:Planeswalker\nLoyalty:5"));
  walker.counters.LOYALTY = 5;
  assert.equal(chooseDefender(g, a), c);
  assert.equal(attack(g, a, c)[0].walker, walker);
});
test("a third seat can require holding back a blocker", () => {
  const { g, a, b, c, add } = pod();
  a.life = 5;
  add(a);
  add(c, compile("Name:Giant\nTypes:Creature\nPT:5/5"));
  assert.deepEqual(attack(g, a, b), []);
});
test("non-targeted player choices, tied votes and named voting hints resolve in voter order", () => {
  const { g, a, b, c, d, add } = pod();
  const host = add(a),
    ctx = { me: a, host };
  g.choose = (options, r, scope) => target(g, options, r, scope);
  d.hexproof = true;
  d.Hand.push(g.card(bear, d, "Hand"));
  g.effect(
    ctx,
    effect(
      "ChoosePlayer | Choices$ Opponent | AILogic$ MostCardsInHand | SubAbility$ Hurt\nSVar:Hurt:DB$ LoseLife | LifeAmount$ 2 | Defined$ ChosenPlayer",
    ),
  );
  assert.equal(d.life, 38);
  const order: number[] = [];
  g.vote = (p, options) => {
    order.push(p.id);
    return options[p.id % 2];
  };
  g.effect(
    { host, me: c },
    effect(
      "Vote | Defined$ Player | Choices$ One,Two | VoteTiedAbility$ Tie\nSVar:One:DB$ GainLife | LifeAmount$ 1\nSVar:Two:DB$ GainLife | LifeAmount$ 2\nSVar:Tie:DB$ GainLife | LifeAmount$ 5",
    ),
  );
  assert.deepEqual(order, [2, 3, 0, 1]);
  assert.equal(c.life, 45);
  const victim = add(b);
  g.vote = (p, opts, r, first) => vote(g, p, opts, r, first);
  g.effect(
    ctx,
    effect(
      "Vote | Defined$ Player | VoteCard$ Creature.OppCtrl | AILogic$ Judgment | VoteSubAbility$ Out\nSVar:Out:DB$ ChangeZone | Defined$ Remembered | Origin$ Battlefield | Destination$ Exile",
    ),
  );
  assert.equal(b.Exile[0].physical, victim.physical);
});

test("player-targeted sweepers spare other boards and every searcher uses their own library", () => {
  const { g, a, b, c, d, add } = pod();
  const host = add(a);
  add(b);
  add(c);
  add(d);
  g.effect(
    { host, me: a, target: c },
    effect("DestroyAll | ValidTgts$ Player.Opponent | ValidCards$ Creature"),
  );
  assert.deepEqual(
    g.field.map((x) => x.ctrl.id),
    [0, 1, 3],
  );
  for (const p of g.players) p.Library.push(g.card(land, p, "Library"));
  g.effect(
    { host, me: a },
    effect(
      "ChangeZone | Origin$ Library | Destination$ Hand | ChangeType$ Land | Defined$ Player",
    ),
  );
  for (const p of g.players) {
    assert.equal(p.Hand.length, 1);
    assert.equal(p.Hand[0].owner, p);
  }
});

test("flip is one-way and copying a spell cannot recursively retarget the copy effect", () => {
  const { g, a, add } = pod();
  const host = add(
    a,
    compile(
      "Name:Front\nTypes:Creature\nPT:2/2\nAlternateMode:Flip\nALTERNATE\nName:Back\nTypes:Enchantment",
    ),
  );
  const ctx = { host, me: a };
  const flip = effect("SetState | Mode$ Flip | Defined$ Self");
  g.effect(ctx, flip);
  g.effect(ctx, flip);
  assert.equal(host.def.name, "Back");
  assert.ok(!host.creature);
  const copy = g.card(
    compile(
      "Name:Copy\nTypes:Instant\nManaCost:0\nA:SP$ CopySpellAbility | ValidTgts$ Spell",
    ),
    a,
    "Stack",
  );
  const draw = g.card(
    compile("Name:Draw\nTypes:Instant\nManaCost:0\nA:SP$ Draw"),
    a,
    "Stack",
  );
  assert.equal(target(g, [copy, draw], copy.rules[0], ctx), draw);
  assert.equal(target(g, [copy], copy.rules[0], ctx), undefined);
});

test("each opponent chooses independently using temporary remembered players", () => {
  const { g, a, b, c, d, add } = pod();
  const host = add(a);
  const ctx = { host, me: a, rememberedPlayers: [a] };
  g.effect(
    ctx,
    effect(
      "GenericChoice | Defined$ Opponent | Choices$ Lose | TempRemember$ True\nSVar:Lose:DB$ LoseLife | LifeAmount$ 1 | Defined$ Remembered",
    ),
  );
  assert.deepEqual([a.life, b.life, c.life, d.life], [40, 39, 39, 39]);
  assert.deepEqual(ctx.rememberedPlayers, [a]);
  const chosen = [add(b), add(c), add(b), add(d)];
  assert.deepEqual(
    g
      .recipients({ host, me: a, remembered: chosen }, "RememberedController")
      .map((x) => x.id),
    [1, 2, 3],
  );
});

test("goad prefers a free attack and expires at the departed seat's next turn", () => {
  const { g, a, b, c, d, add } = pod();
  const attacker = add(a),
    host = add(b);
  add(
    c,
    compile(
      "Name:Toll\nTypes:Enchantment\nS:Mode$ CantAttackUnless | ValidCard$ Creature | Target$ You | Cost$ 2",
    ),
  );
  g.effect(
    { host, me: b, target: attacker },
    effect("Goad | ValidTgts$ Creature"),
  );
  declare(g, [attacker], c);
  assert.equal(attacker.attacking, d);
  endCombat(g);
  b.life = 0;
  g.priority();
  assert.equal(attacker.goadedBy, b);
  g.active = b;
  g.expire("skipped");
  assert.equal(attacker.goadedBy, undefined);
  assert.equal(b.stats.t, 0);
});

test("the caster gets priority first, then the active player after resolution", () => {
  const { g, b, c, d, add } = pod();
  const rule = effect("GainLife | LifeAmount$ 1");
  g.active = c;
  g.stack.push({ me: b, host: add(b), rule }, { me: d, host: add(d), rule });
  const order: number[] = [];
  g.respond = (_item, priority) => {
    order.push(priority!.id);
    return false;
  };
  g.priority();
  assert.deepEqual(order, [3, 2]);
});

test("loss insights compare decided games with the seat count and retain early exits", () => {
  const { g, a, b, c, d } = pod();
  a.stats.t = 3;
  a.observations.end(g, a);
  a.life = b.life = c.life = 0;
  g.priority();
  d.stats.t = 14;
  const result = summarize(g, "completed");
  assert.equal(result.perSeat[0].ownTurns, 3);
  assert.equal(result.perSeat[0].castsByTurn3, 0);
  assert.equal(result.perSeat[0].landsByTurn4, null);
  assert.deepEqual(
    lossInsights(
      [
        result,
        summarize(g, "limit work"),
        { ...result, winners: [], reason: "draw" },
      ],
      0,
    ),
    [
      {
        problem: "slow",
        games: 1,
        wins: 0,
        winRate: 0,
        baselineWinRate: 0.25,
        shortfall: 0.25,
      },
    ],
  );
  const duel = new Game([deck, deck], new Map(), 0);
  duel.active.stats.t = 3;
  duel.active.observations.end(duel, duel.active);
  duel.active.life = 0;
  duel.state();
  assert.equal(
    lossInsights([summarize(duel, "completed")], 0)[0].shortfall,
    0.5,
  );
});

test("survivors see departures leave play without a death or an ability for the lost player", () => {
  const { g, a, b, c, add } = pod();
  const front = compile(
    "Name:Courier\nTypes:Creature\nPT:2/2\nT:Mode$ ChangesZone | Origin$ Battlefield | Destination$ Any | ValidCard$ Card.Self | Execute$ Gain\nSVar:Gain:DB$ GainLife | LifeAmount$ 1",
  );
  const stolen = add(b, front);
  stolen.base = stolen.ctrl = c;
  add(b, front);
  add(
    a,
    compile(
      "Name:Witness\nTypes:Enchantment\nT:Mode$ ChangesZone | Origin$ Battlefield | Destination$ Any | ValidCard$ Creature | Execute$ Gain\nT:Mode$ ChangesZone | Origin$ Battlefield | Destination$ Graveyard | ValidCard$ Creature | Execute$ Death\nSVar:Gain:DB$ GainLife | LifeAmount$ 1\nSVar:Death:DB$ GainLife | LifeAmount$ 10",
    ),
  );
  b.life = 0;
  g.priority();
  assert.deepEqual([a.life, b.life, c.life], [42, 0, 41]);
});

test("Forge's Player.Opponent damage alias never hits its caster in duels or pods", () => {
  const damageOpponents = effect(
    "DamageAll | ValidPlayers$ Player.Opponent | NumDmg$ 1",
  );
  for (const seats of [2, 4]) {
    const g = new Game(Array(seats).fill(deck), new Map(), 1);
    const me = g.active;
    g.effect({ me, host: g.card(bear, me, "Stack") }, damageOpponents);
    assert.equal(me.life, 40);
    for (const opponent of g.opponents(me)) assert.equal(opponent.life, 39);
  }
});

test("Explore keeps affordable spells with a full hand but digs for missing lands", () => {
  const { g, a, add } = pod();
  const top = g.card(bear, a, "Library");
  a.Hand = Array.from({ length: 6 }, () => g.card(bear, a, "Hand"));
  add(a, land);
  add(a, land);
  assert.equal(exploreDiscard(g, a, top), true);
  add(a, land).tapped = true;
  assert.equal(exploreDiscard(g, a, top), false);
  const expensive = compile("Name:Costly\nTypes:Creature\nPT:5/5\nManaCost:5");
  assert.equal(exploreDiscard(g, a, g.card(expensive, a, "Library")), true);
});

test("optional draws near decking can be declined without suppressing mandatory draws", () => {
  const { g, a, add } = pod();
  const host = add(
    a,
    compile(
      "Name:Choice\nTypes:Enchantment\nT:Mode$ Phase | Phase$ Upkeep | OptionalDecider$ You | Execute$ Draw\nSVar:Draw:DB$ Draw | NumCards$ 2",
    ),
  );
  g.declineOptionalDraw = (ctx, r) => declineDraw(g, ctx, r);
  a.Library = Array.from({ length: 5 }, () => g.card(bear, a, "Library"));
  const rule = host.rules[0].run!;
  assert.equal(g.aim({ host, me: a, trigger: host.rules[0], rule }), false);
  assert.equal(g.aim({ host, me: a, rule }), true);
  g.effect({ host, me: a }, rule);
  assert.equal(a.Hand.length, 2);
});

test("granted entry triggers still see their own host enter during a token wave", () => {
  const { g, a, add } = pod();
  add(
    a,
    compile(
      "Name:Reward\nTypes:Enchantment\nS:Mode$ Continuous | Affected$ Creature.YouCtrl | AddTrigger$ Observe\nSVar:Observe:Mode$ ChangesZone | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Gain\nSVar:Gain:DB$ GainLife | LifeAmount$ 1",
    ),
  );
  for (let i = 0; i < 4; i++) {
    const token = g.card(bear, a, "Battlefield");
    token.token = true;
    g.enter(token);
  }
  g.priority();
  assert.equal(a.life, 44);
});

test("a controller restriction applies only to its own alternatives in counts and layers", () => {
  const { g, a, b, add } = pod();
  const friendly = add(a),
    enemy = add(b);
  const relic = add(b, compile("Name:Relic\nTypes:Artifact"));
  const host = add(
    a,
    compile(
      "Name:Banner\nTypes:Enchantment\nS:Mode$ Continuous | Affected$ Creature.YouCtrl,Artifact | AddPower$ 2",
    ),
  );
  g.priority();
  assert.deepEqual([friendly.power, enemy.power, relic.power], [4, 2, 2]);
  g.effect(
    { me: a, host },
    effect(
      "GainLife | LifeAmount$ N\nSVar:N:Count$Valid Creature.YouCtrl,Artifact",
    ),
  );
  assert.equal(a.life, 42);
  g.effect(
    { me: a, host },
    effect("GainLife | LifeAmount$ N\nSVar:N:Count$Valid Creature.YouCtrl"),
  );
  assert.equal(a.life, 43);
});

test("copies ignore nonland entries but retain independent landfall triggers", () => {
  const { g, a, b, add } = pod();
  const observer = compile(
    "Name:Watcher\nTypes:Creature\nPT:1/1\nT:Mode$ ChangesZone | ValidCard$ Land.YouCtrl | Destination$ Battlefield | Execute$ Gain\nSVar:Gain:DB$ GainLife | LifeAmount$ 1",
  );
  for (const p of [a, a, b]) {
    const token = g.card(observer, p, "Battlefield");
    token.token = true;
    g.enter(token);
  }
  add(a);
  assert.equal(g.pending.length, 0);
  add(a, land);
  g.priority();
  assert.deepEqual([a.life, b.life], [42, 40]);
});

test("temporary control ends on departure and phased-out objects leave with their owner", () => {
  const { g, a, b, c, d, add } = pod();
  const stolen = add(b),
    phased = add(c),
    host = add(c);
  g.effect(
    { host: add(a), me: a, target: stolen },
    effect("GainControl | ValidTgts$ Creature"),
  );
  g.effect(
    { host, me: c, target: stolen },
    effect("GainControl | ValidTgts$ Creature | LoseControl$ EOT"),
  );
  g.effect(
    { host, me: c, target: phased },
    effect("Phases | ValidTgts$ Creature"),
  );
  g.priority();
  assert.equal(stolen.ctrl, c);
  assert.ok(g.phasedOut.includes(phased));
  c.poison = 10;
  g.priority();
  assert.equal(c.observations.eliminatedBy, "poison");
  assert.equal(stolen.ctrl, a);
  assert.deepEqual(g.phasedOut, []);
  g.active = d;
  g.expire("cleanup");
  assert.equal(stolen.ctrl, a);
});

test("a chosen opponent and multiple targeted opponents stay distinct", () => {
  const { g, a, b, c, d, add } = pod();
  const host = add(a);
  add(b);
  add(c);
  add(c);
  add(d);
  g.effect(
    { host, me: a },
    effect("ChoosePlayer | Choices$ Opponent | AILogic$ Curse"),
  );
  assert.equal(host.chosenPlayer, c);
  g.effect(
    { host, me: a, targets: [b, d] },
    effect(
      "DamageAll | ValidTgts$ Opponent | TargetMax$ 2 | ValidCards$ Creature | NumDmg$ 2",
    ),
  );
  g.priority();
  assert.deepEqual(
    g.field.map((x) => x.ctrl.id),
    [0, 2, 2],
  );
  c.life = 0;
  g.priority();
  assert.deepEqual(g.recipients({ host, me: a }, "ChosenPlayer"), []);
});

test("the next upkeep, end step and untap durations expire at a skipped seat", () => {
  const { g, a, b, c, add } = pod();
  const survivor = add(a);
  for (const me of [b, c])
    for (const duration of [
      "UntilYourNextEndStep",
      "UntilYourNextUpkeep",
      "UntilTheEndOfYourNextUntap",
    ])
      survivor.buffs.push({
        power: 1,
        toughness: 0,
        keys: [],
        expires: g.expiry({ host: add(me), me }, duration),
      });
  b.life = 0;
  g.priority();
  assert.equal(survivor.power, 8);
  g.active = b;
  g.expire("skipped");
  g.state();
  assert.equal(survivor.power, 5);
});

test("a separate library search and a token are granted to each living opponent", () => {
  const { g, a, b, c, d, add } = pod();
  const host = add(a);
  g.tokens.set("bear", bear);
  for (const p of [b, c, d]) p.Library.push(g.card(land, p, "Library"));
  c.life = 0;
  g.priority();
  g.effect(
    { host, me: a },
    effect(
      "ChangeZone | DefinedPlayer$ Opponent | Origin$ Library | Destination$ Hand | ChangeType$ Land",
    ),
  );
  g.effect(
    { host, me: a },
    effect("Token | TokenOwner$ Opponent | TokenScript$ bear"),
  );
  assert.deepEqual(
    g.players.map((p) => p.Hand.length),
    [0, 1, 0, 1],
  );
  assert.deepEqual(
    g.field
      .filter((x) => x.token)
      .map((x) => x.owner.id)
      .sort(),
    [1, 3],
  );
});
test("an eliminated hit player cannot inherit a permanent or queue command-zone triggers", () => {
  const { g, a, b, add } = pod();
  const host = add(a);
  const trigger = compile(
    "Name:Watcher\nTypes:Creature\nPT:1/1\nT:Mode$ Phase | Phase$ Draw | TriggerZones$ Command | Execute$ Draw\nSVar:Draw:DB$ Draw | NumCards$ 1",
  ).rules[0];
  g.effects.push({
    host,
    me: b,
    r: trigger,
    expires: g.expiry({ host, me: b }, "Permanent"),
  });
  b.life = 0;
  g.priority();
  g.emit("Phase", { player: a, phase: "Draw" });
  assert.equal(g.pending.length, 0);
  g.effect(
    { host, me: a, event: { victim: b } },
    effect("GainControl | Defined$ Self | NewController$ TriggeredTarget"),
  );
  g.state();
  assert.equal(host.ctrl, a);
});
test("ThisTargetedPlayer uses this mode's target, never an unrelated parent's target", () => {
  const { g, a, b, c, add } = pod();
  g.tokens.set("bear", bear);
  const host = add(a);
  const ctx = { host, me: a, target: b, parent: [c] };
  g.effect(
    ctx,
    effect(
      "Token | ValidTgts$ Player | TokenOwner$ ThisTargetedPlayer | TokenScript$ bear",
    ),
  );
  g.effect(
    ctx,
    effect("Token | TokenOwner$ ThisTargetedPlayer | TokenScript$ bear"),
  );
  assert.deepEqual(
    g.field.filter((x) => x.token).map((x) => x.owner.id),
    [1],
  );
});
test("attack declarations count matching attackers and retain only their own defenders", () => {
  const { g, a, b, c, d, add } = pod();
  const host = add(
    a,
    compile(
      "Name:Banner\nManaCost:0\nTypes:Artifact\nT:Mode$ AttackersDeclared | AttackingPlayer$ You | ValidAttackers$ Creature.Bear | Execute$ Count\nSVar:Count:DB$ LoseLife | Defined$ TriggeredAttackedTarget | LifeAmount$ X\nSVar:X:TriggerObjectsAttackers$Amount",
    ),
  );
  assert.deepEqual(host.def.missing, []);
  const first = add(a),
    second = add(a),
    other = add(a, compile("Name:Bird\nTypes:Creature Bird\nPT:1/1"));
  declare(
    g,
    [first, second, other],
    b,
    new Map([
      [second, c],
      [other, d],
    ]),
  );
  assert.deepEqual([b.life, c.life, d.life], [38, 38, 40]);
});
test("a single-faced copy cannot transform into a different physical card", () => {
  const { g, a, b, add } = pod();
  const copy = add(a),
    original = copy.def;
  const target = add(
    b,
    compile(
      "Name:Day\nManaCost:1\nTypes:Creature\nPT:1/1\nAlternateMode:DoubleFaced\nALTERNATE\nName:Night\nManaCost:no cost\nTypes:Creature\nPT:4/4",
    ),
  );
  assert.ok(target.def.transform);
  g.effect(
    { host: copy, me: a, target },
    effect("Clone | ValidTgts$ Creature"),
  );
  assert.equal(copy.def, target.def);
  g.effect(
    { host: copy, me: a },
    effect("SetState | Defined$ Self | Mode$ Transform"),
  );
  assert.equal(copy.def, target.def);
  assert.equal(g.move(copy, "Graveyard")?.def, original);
});
test("the attack forecast includes guaranteed bonuses once and ignores targeted tricks", () => {
  const { g, a, b, add } = pod();
  const scout = add(
    a,
    compile(
      "Name:Scout\nTypes:Creature\nManaCost:2\nPT:2/2\nT:Mode$ Attacks | ValidCard$ Card.Self | Execute$ Boost\nSVar:Boost:DB$ Pump | Defined$ Self | NumAtt$ +2 | NumDef$ +2",
    ),
  );
  add(b, compile("Name:Wall\nManaCost:3\nTypes:Creature\nPT:3/3"));
  assert.deepEqual(attack(g, a, b), [scout]);
  assert.equal(scout.power, 2);
  declare(g, [scout], b);
  assert.equal(scout.power, 4);
  endCombat(g);
  const other = add(
    a,
    compile(
      "Name:Other\nTypes:Creature\nManaCost:2\nPT:2/2\nT:Mode$ Attacks | ValidCard$ Card.Self | Execute$ Boost\nSVar:Boost:DB$ Pump | ValidTgts$ Creature | NumAtt$ +2 | NumDef$ +2",
    ),
  );
  assert.ok(!attack(g, a, b).includes(other));
});
test("mandatory attackers ignore an unfavourable trade and combat-effect hints break a safe stall", () => {
  const { g, a, b, add } = pod();
  const compelled = add(
    a,
    compile(
      "Name:Forced\nTypes:Creature\nManaCost:1\nPT:1/1\nSVar:MustAttack:True",
    ),
  );
  add(b, compile("Name:Guard\nTypes:Creature\nManaCost:3\nPT:3/4"));
  assert.deepEqual(attack(g, a, b), [compelled]);
  const effect = add(
    a,
    compile(
      "Name:Combat\nTypes:Creature\nManaCost:3\nPT:1/4\nSVar:HasCombatEffect:TRUE",
    ),
  );
  add(b, compile("Name:Guard\nTypes:Creature\nManaCost:1\nPT:0/3"));
  assert.ok(attack(g, a, b).includes(effect));
});
test("a temporary copy lasts through other seats' turns and expires at the departed caster's skipped turn", () => {
  const { g, a, b, c, d, add } = pod();
  const victim = add(a),
    target = add(
      d,
      compile("Name:Large\nTypes:Creature Giant\nManaCost:4\nPT:4/4"),
    );
  g.effect(
    { host: add(b), me: b, target: victim },
    effect(
      "Clone | Choices$ Giant | ValidTgts$ Creature | Duration$ UntilYourNextTurn",
    ),
  );
  b.life = 0;
  g.state();
  g.active = c;
  g.expire("cleanup");
  assert.equal(victim.def, target.def);
  g.active = b;
  g.expire("skipped");
  g.state();
  assert.equal(victim.def, bear);
});

test("printed and granted melee each count distinct attacked players, excluding walkers", () => {
  const { g, a, b, c, d, add } = pod();
  const leader = add(
    a,
    compile(
      "Name:Captain\nManaCost:3\nTypes:Creature\nPT:3/3\nK:Melee\nS:Mode$ Continuous | Affected$ Creature.Other+YouCtrl | AddKeyword$ Melee",
    ),
  );
  const scout = add(
    a,
    compile("Name:Scout\nManaCost:2\nTypes:Creature\nPT:2/2\nK:Melee"),
  );
  const bear = add(),
    guard = add();
  const walker = add(d, compile("Name:Walker\nTypes:Planeswalker\nLoyalty:4"));
  g.priority();
  assert.deepEqual(leader.def.missing, []);
  guard.walker = walker;
  declare(g, [leader, scout, bear, guard], b, new Map([[scout, c]]));
  assert.deepEqual(
    [leader.power, scout.power, bear.power, guard.power],
    [5, 6, 4, 4],
  );
  assert.equal(scout.toughness, 6);
  endCombat(g);
  g.expire("cleanup");
  assert.equal(scout.power, 2);
});

test("the pod casts a matching permanent before combat for a battlefield BuffedBy hint", () => {
  const { g, a, add } = pod();
  const host = add(
    a,
    compile(
      "Name:Champion\nTypes:Creature\nPT:2/2\nSVar:BuffedBy:Creature.cmcGE3\nT:Mode$ SpellCast | ValidCard$ Creature.cmcGE3 | ValidActivatingPlayer$ You | Execute$ Grow\nSVar:Grow:DB$ PutCounter | CounterType$ P1P1",
    ),
  );
  for (let i = 0; i < 5; i++) add(a, land);
  const small = g.card(
    compile("Name:Small\nTypes:Creature\nManaCost:2\nPT:2/2"),
    a,
    "Hand",
  );
  const large = g.card(
    compile("Name:Large\nTypes:Creature\nManaCost:3\nPT:3/3"),
    a,
    "Hand",
  );
  a.Hand.push(small, large);
  main(g, a, true);
  assert.deepEqual(a.Hand, [small]);
  assert.equal(host.power, 3);
});

test("the pod plays creatures before combat with haste support or a smaller evolve creature", () => {
  for (const ability of [
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Creature.YouCtrl | AddKeyword$ Haste",
    "Types:Creature\nPT:1/1\nK:Evolve",
  ]) {
    const { g, a, b, add } = pod();
    const host = add(a, compile("Name:Support\n" + ability));
    add(a, land);
    a.Hand.push(
      g.card(
        compile("Name:Ally\nTypes:Creature\nManaCost:1\nPT:2/2"),
        a,
        "Hand",
      ),
    );
    main(g, a, true);
    assert.equal(a.Hand.length, 0);
    if (host.creature) assert.equal(host.power, 2);
    else assert.equal(attack(g, a, b)[0]?.def.name, "Ally");
  }
});

test("a lone pod attacker forecasts only group blocks the defender would make", () => {
  const { g, a, b, add } = pod();
  const attacker = add(
    a,
    compile("Name:Scout\nManaCost:3\nTypes:Creature\nPT:3/3"),
  );
  const left = add(b),
    right = add(b);
  assert.deepEqual(attack(g, a, b), [attacker]);
  assert.equal(left.blocking, undefined);
  assert.equal(right.blocking, undefined);
  attacker.attacking = b;
  assert.equal(block(g, b).size, 0);
  attacker.attacking = undefined;
  b.life = 5;
  assert.deepEqual(attack(g, a, b), []);
  attacker.attacking = b;
  assert.ok(block(g, b).has(attacker));
});

test("pods keep a last spare land for discard only with enough mana and few spells", () => {
  const { g, a, add } = pod();
  add(
    a,
    compile(
      "Name:Outlet\nTypes:Creature\nPT:1/1\nA:AB$ Draw | Cost$ T Discard<1/Card>",
    ),
  );
  for (let i = 0; i < 5; i++) add(a, land);
  const spare = g.card(land, a, "Hand");
  a.Hand.push(spare);
  assert.equal(chooseLand(g, a), spare);
  add(a, land);
  assert.equal(chooseLand(g, a), undefined);
  a.Hand.push(
    g.card(
      compile("Name:Giant\nTypes:Creature\nManaCost:7\nPT:7/7"),
      a,
      "Hand",
    ),
  );
  assert.equal(chooseLand(g, a), spare);
  a.Hand.pop();
  for (let i = 0; i < 3; i++) a.Hand.push(g.card(bear, a, "Hand"));
  assert.equal(chooseLand(g, a), spare);
});

test("pods save cycling and spell lands when the other mana needs are covered", () => {
  const { g, a, add } = pod();
  const cycling = g.card(
    compile("Name:Steppe\nTypes:Land\nManaCost:no cost\nK:Cycling:W"),
    a,
    "Hand",
  );
  const modal = g.card(
    compile(
      "Name:Spell\nAlternateMode:Modal\nTypes:Creature\nManaCost:2\nPT:2/2\nALTERNATE\nName:Coast\nManaCost:no cost\nTypes:Land",
    ),
    a,
    "Hand",
  );
  a.Hand.push(cycling, modal);
  for (let i = 0; i < 4; i++) add(a, land);
  assert.equal(chooseLand(g, a), cycling);
  add(a, land);
  assert.equal(chooseLand(g, a), undefined);
  a.Hand.shift();
  assert.equal(chooseLand(g, a), modal);
  add(a, land);
  assert.equal(chooseLand(g, a), undefined);
});

test("the 100173 attack can pass a pair of valuable blockers at high life", () => {
  // Log turn 25. Isolate the 5/5 vs 3/4 and 4/5 from the rest of the board.
  const { g, a, b, add } = pod();
  const attacker = add(
    a,
    compile("Name:Avenger\nManaCost:7\nTypes:Creature\nPT:5/5"),
  );
  add(b, compile("Name:Leader\nManaCost:4\nTypes:Creature\nPT:3/4"));
  add(
    b,
    compile("Name:Diviner\nManaCost:5\nTypes:Creature\nPT:4/5\nK:Flying"),
  );
  assert.deepEqual(attack(g, a, b), [attacker]);
  declare(g, [attacker], b);
  assert.equal(block(g, b).size, 0);
});

test("an unused haste equipment makes a creature worth casting in main one", () => {
  const { g, a, add } = pod();
  add(
    a,
    compile(
      "Name:Boots\nTypes:Artifact Equipment\nS:Mode$ Continuous | Affected$ Creature.EquippedBy | AddKeyword$ Haste",
    ),
  );
  add(a, land);
  a.Hand.push(
    g.card(
      compile("Name:Recruit\nTypes:Creature\nManaCost:1\nPT:2/1"),
      a,
      "Hand",
    ),
  );
  main(g, a, true);
  assert.equal(a.Hand.length, 0);
});

test("a walker can add different numbers of counters by recipient color before combat", () => {
  const { g, a, b, add } = pod();
  const walker = add(
    a,
    compile(
      "Name:Artist\nTypes:Planeswalker\nManaCost:W U B R G\nLoyalty:5\nA:AB$ PutCounter | Cost$ SubCounter<3/LOYALTY> | Planeswalker$ True | Defined$ Targeted | CounterType$ P1P1 | CounterNumPerDefined$ X | ValidTgts$ Creature | TargetMin$ 0 | TargetMax$ 2\nSVar:X:Count$CardNumColors",
    ),
  );
  const first = add();
  const second = add(
    a,
    compile("Name:Drake\nManaCost:W U R\nTypes:Creature\nPT:2/2"),
  );
  const enemy = add(b);
  assert.deepEqual(walker.def.missing, []);
  main(g, a, true);
  assert.deepEqual([first.power, second.power, enemy.power], [3, 5, 2]);
  assert.equal(walker.counters.LOYALTY, 2);
});

test("an unblocked attacker spends mana on repeatable firebreathing", () => {
  const body = compile(
    "Name:Dragon\nTypes:Creature Dragon\nPT:6/6\nManaCost:4 W W\n" +
      "A:AB$ Pump | Cost$ W | Defined$ Self | NumAtt$ +1",
  );
  const { g, a, b, add } = pod();
  const stopped = add(a, body);
  const through = add(a, body);
  for (let i = 0; i < 3; i++) add(a, land);
  declare(g, [stopped, through], b);
  tricks(g, a, new Set([stopped]));
  assert.equal(stopped.power, 6);
  assert.equal(through.power, 9);
});

test("a high-curve deck keeps a guard against the worst third-seat swing", () => {
  for (const high of [true, false]) {
    const { g, a, b, c, d, add } = pod();
    const giant = compile(
      "Name:Giant\nTypes:Creature Giant\nPT:6/6\nManaCost:4",
    );
    a.deck = { ...deck, main: high ? [giant] : [giant, bear] };
    a.Library = Array(10).fill(g.card(land, a, "Library"));
    const guard = add(a, compile("Name:Guard\nTypes:Creature Giant\nPT:2/7"));
    add(c, giant);
    add(d, giant);
    assert.equal(attack(g, a, b).includes(guard), !high);
  }
});
test("a lone attacker avoids a lethal single block even when trading up", () => {
  const { g, a, b, add } = pod();
  add(a);
  add(b, compile("Name:Prince\nTypes:Creature Human\nPT:4/2\nManaCost:4"));
  assert.equal(attack(g, a, b).length, 0);
});

test("hold flash bodies and instant draw for the last end step before untap", () => {
  const { g, a, b, c, d, add } = pod();
  const body = compile(
    "Name:Sprite\nTypes:Creature Faerie\nPT:1/1\nManaCost:W\nK:Flash",
  );
  const draw = compile(
    "Name:Peek\nTypes:Instant\nManaCost:W\nA:SP$ Draw | NumCards$ 1",
  );
  a.Hand = [draw, body].map((def) => g.card(def, a, "Hand"));
  a.Library = Array.from({ length: 6 }, () => g.card(land, a, "Library"));
  add(a, land);
  add(a, land);
  g.active = a;
  main(g, a, false);
  assert.equal(a.stats.cast.length, 0);
  g.active = b;
  castBeforeUntap(g);
  assert.equal(a.stats.cast.length, 0);
  g.active = c;
  d.lost = true;
  castBeforeUntap(g);
  assert.deepEqual(
    a.stats.cast.map((x) => x[1]),
    ["Peek", "Sprite"],
  );
  assert.equal(a.Hand[0].def, land);
});

test("the pod default profile still redraws a landless four-card keep", () => {
  const { g, a } = pod();
  a.deck = { ...deck, main: [...Array(9).fill(land), ...Array(12).fill(bear)] };
  a.Library = a.deck.main.map((d) => g.card(d, a, "Library"));
  g.shuffle = () => {};
  mulligan(g, a);
  assert.equal(a.stats.keep, 3);
  assert.equal(a.mulligans, 5);
});
test("wait for mana to kick a zero-cost mana rock", () => {
  const { g, a, add } = pod();
  const rock = compile(
    "Name:Chalice\nTypes:Artifact\nManaCost:0\nK:Multikicker:2",
  );
  a.Hand.push(g.card(rock, a, "Hand"));
  add(a, land);
  main(g, a, true);
  assert.equal(a.Hand.length, 1);
  add(a, land);
  main(g, a, true);
  assert.equal(a.Hand.length, 0);
});

test("pod land choice checks untapped curve plays, then one-drop colors", () => {
  const { g, a } = pod();
  const tapland = compile(
    "Name:Lagoon\nTypes:Land Island Plains\nManaCost:no cost\n" +
      "R:Event$ Moved | ValidCard$ Card.Self | Destination$ Battlefield | ReplaceWith$ ETBTapped\n" +
      "SVar:ETBTapped:DB$ Tap | Defined$ Self | ETB$ True",
  );
  const forest = compile(
    "Name:Woods\nTypes:Basic Land Forest\nManaCost:no cost",
  );
  const one = compile("Name:Scout\nTypes:Creature Scout\nPT:1/1\nManaCost:W");
  a.Hand = [tapland, forest, land, one].map((d) => g.card(d, a, "Hand"));
  assert.equal(chooseLand(g, a)?.def, land);
  a.Hand.pop();
  assert.equal(chooseLand(g, a)?.def, tapland);
});
test("pod land scoring prefers a new basic type and values utility lands", () => {
  const { g, a, add } = pod();
  add(a, land);
  const forest = compile(
    "Name:Woods\nTypes:Basic Land Forest\nManaCost:no cost",
  );
  const passage = compile(
    "Name:Passage\nTypes:Land\nManaCost:no cost\n" +
      "A:AB$ Mana | Cost$ T | Produced$ C\nA:AB$ Draw | Cost$ 4 T | NumCards$ 1",
  );
  a.Hand = [land, forest].map((d) => g.card(d, a, "Hand"));
  assert.equal(chooseLand(g, a)?.def, forest);
  a.Hand.push(g.card(passage, a, "Hand"));
  assert.equal(chooseLand(g, a)?.def, passage);
});

test("a last-card dig and a flash creature with an enter trigger can be cast now", () => {
  const { g, a, add } = pod();
  const dig = compile(
    "Name:Search\nTypes:Instant\nManaCost:W\nA:SP$ Dig | DigNum$ 1 | ChangeNum$ 1 | DestinationZone$ Hand",
  );
  const body = compile(
    "Name:Healer\nTypes:Creature Spirit\nPT:1/1\nManaCost:W\nK:Flash\n" +
      "T:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Heal\n" +
      "SVar:Heal:DB$ GainLife | Defined$ You | LifeAmount$ 1",
  );
  g.active = a;
  a.Hand = [body, dig].map((def) => g.card(def, a, "Hand"));
  a.Library = Array.from({ length: 6 }, () => g.card(land, a, "Library"));
  add(a, land);
  add(a, land);
  main(g, a, false);
  assert.deepEqual(
    a.stats.cast.map((x) => x[1]),
    ["Healer", "Search"],
  );
});

test("defensive guards can still attack with vigilance or when another guard suffices", () => {
  const { g, a, b, c, add } = pod();
  a.deck = { ...deck, name: "Control" };
  a.Library = Array.from({ length: 8 }, () => g.card(land, a, "Library"));
  const vigilant = add(
    a,
    compile("Name:Keeper\nTypes:Creature Scout\nPT:2/7\nK:Vigilance"),
  );
  const regular = add();
  add(c, compile("Name:Threat\nTypes:Creature Giant\nPT:6/6"));
  assert.deepEqual(attack(g, a, b), [vigilant, regular]);
});

test("expiring control cannot return a foreign permanent to a departed player", () => {
  const { g, a, b, c, add } = pod();
  const foreign = add(c);
  foreign.base = foreign.ctrl = b;
  g.effect(
    { host: add(a), me: a, target: foreign },
    effect("GainControl | ValidTgts$ Creature | LoseControl$ EOT"),
  );
  b.life = 0;
  g.priority();
  assert.equal(foreign.ctrl, a);
  assert.ok(g.field.includes(foreign));
  g.expire("cleanup");
  g.priority();
  assert.ok(!g.field.includes(foreign));
  assert.equal(c.Exile[0].physical, foreign.physical);
  assert.equal(c.Graveyard.length, 0);
});

test("the defensive forecast does not reserve a chump at high life", () => {
  const { g, a, b, c, add } = pod();
  a.deck = { ...deck, name: "Control" };
  a.Library = Array.from({ length: 8 }, () => g.card(land, a, "Library"));
  const guard = add();
  add(c, compile("Name:Threat\nTypes:Creature Giant\nPT:6/6"));
  assert.deepEqual(attack(g, a, b), [guard]);
  a.life = 6;
  assert.deepEqual(attack(g, a, b), []);
});

test("Forge preflights mandatory graveyard exile even with a zero target minimum", () => {
  for (const optional of [false, true]) {
    const { g, a } = pod();
    const def = compile(`Name:Archivist
Types:Creature
PT:3/3
ManaCost:0
T:Mode$ ChangesZone | ValidCard$ Card.Self | Destination$ Battlefield | Execute$ Cache${optional ? " | OptionalDecider$ You" : ""}
SVar:Cache:DB$ ChangeZone | Origin$ Graveyard | Destination$ Exile | ValidTgts$ Card.YouOwn | TargetMin$ 0 | TargetMax$ 1`);
    a.Hand.push(g.card(def, a, "Hand"));
    a.Graveyard.push(g.card(bear, a, "Graveyard"));
    main(g, a, false);
    assert.equal(g.field.length, Number(optional));
    g.cardUse = "all";
    main(g, a, false);
    assert.equal(g.field.length, 1);
  }
});

test("a declaration checks the Aura controller, even on somebody else's attackers", () => {
  const { g, a, b, c, add } = pod();
  const observer = add(
    a,
    compile(`Name:Patron
ManaCost:0
Types:Creature
PT:2/3
T:Mode$ AttackersDeclared | ValidAttackers$ Creature.EnchantedBy Aura.YouCtrl | Execute$ Reward
SVar:Reward:DB$ GainLife | LifeAmount$ 1`),
  );
  assert.deepEqual(observer.def.missing, []);
  const aura = compile(
    "Name:Blessing\nTypes:Enchantment Aura\nK:Enchant:Creature",
  );
  const first = add(b),
    second = add(b);
  add(b, aura).attached = first;
  g.active = b;
  declare(g, [first], c);
  assert.equal(a.life, 40);
  endCombat(g);
  first.tapped = false;
  add(a, aura).attached = first;
  add(a, aura).attached = second;
  declare(g, [first, second], c);
  assert.equal(a.life, 41);
});

test("declarations group attackers by defender before testing group size and token destination", () => {
  const { g, a, b, c, add } = pod();
  g.tokens.set("scout", bear);
  const source = add(
    a,
    compile(`Name:Scouts
Types:Enchantment
ManaCost:0
T:Mode$ AttackersDeclaredOneTarget | AttackedTarget$ Player | ValidAttackers$ Creature.YouCtrl | ValidAttackersAmount$ GE2 | Execute$ Squad
SVar:Squad:DB$ Token | TokenScript$ scout | TokenAttacking$ TriggeredAttackedTarget | TokenOwner$ TriggeredAttackingPlayer`),
  );
  assert.deepEqual(source.def.missing, []);
  const attackers = [add(), add(), add()];
  declare(
    g,
    attackers,
    b,
    new Map([
      [attackers[1], c],
      [attackers[2], c],
    ]),
  );
  assert.deepEqual(
    g.field.filter((x) => x.token).map((x) => x.attacking?.id),
    [c.id],
  );
});

test("a higher-life opponent rewards the attacker and chooses a friendly creature without targeting", () => {
  const { g, a, b, c, d, add } = pod();
  const source = add(
    a,
    compile(`Name:Patron
Types:Enchantment
ManaCost:0
T:Mode$ AttackersDeclaredOneTarget | AttackedTarget$ Opponent.lifeGTX | Execute$ Reward
SVar:X:PlayerCountOpponents$LowestLifeTotal
SVar:Reward:DB$ Draw | Defined$ AttackingPlayer | ConditionCheckSVar$ PlayerCountDefinedTriggeredAttackedTarget$HasPropertylifeGTX | SubAbility$ Grow
SVar:Grow:DB$ PutCounter | Choices$ Creature.YouCtrl | CounterType$ P1P1 | CounterNum$ 2 | ConditionCheckSVar$ PlayerCountDefinedTriggeredAttackedTarget$HasPropertylifeGTX`),
  );
  assert.deepEqual(source.def.missing, []);
  const creature = add(
    a,
    compile("Name:Guard\nTypes:Creature\nK:Shroud\nPT:1/1"),
  );
  g.active = b;
  d.life = 30;
  b.Library.push(g.card(land, b, "Library"));
  const attackers = [add(b), add(b), add(b), add(b)];
  declare(
    g,
    attackers,
    c,
    new Map([
      [attackers[2], d],
      [attackers[3], a],
    ]),
  );
  assert.equal(creature.counters.P1P1, 2);
  assert.equal(b.Hand.length, 1);
  assert.equal(a.Hand.length, 0);
  assert.equal(b.failedDraw, false);
  g.emit("AttackersDeclaredOneTarget", {
    player: b,
    changed: [attackers[0]],
    defenders: [c],
  });
  assert.equal(g.pending.length, 1);
  c.life = 29;
  g.priority();
  assert.equal(creature.counters.P1P1, 2);
  assert.equal(b.failedDraw, false);
});

test("radiation mills at precombat main, losing life and counters only for nonlands", () => {
  const { g, a, b, add } = pod();
  const host = add();
  b.Library.push(g.card(land, b, "Library"), g.card(bear, b, "Library"));
  g.effect(
    { host, me: a, target: b },
    effect("Radiation | Defined$ Targeted | Num$ 2"),
  );
  assert.equal(b.rad, 2);
  g.active = b;
  g.emit("Phase", { player: b, phase: "Main1" });
  assert.equal(b.Library.length, 2);
  g.priority();
  assert.deepEqual([b.rad, b.life, b.Graveyard.length], [1, 39, 2]);
  add(
    b,
    compile(
      "Name:Resilience\nTypes:Enchantment\nS:Mode$ GainLifeRadiation | ValidPlayer$ You",
    ),
  );
  b.Library.push(g.card(bear, b, "Library"));
  g.emit("Phase", { player: b, phase: "Main1" });
  g.priority();
  assert.deepEqual([b.rad, b.life], [0, 40]);
});

test("one mill instruction counts nonlands across players and selects distinct recipients", () => {
  const { g, a, b, c, add } = pod();
  const host = add(
    a,
    compile(`Name:Witness
ManaCost:0
Types:Creature
PT:1/1
T:Mode$ MilledAll | ValidPlayer$ Player | ValidCard$ Card.nonLand | Execute$ Grow
SVar:Grow:DB$ PutCounter | CounterNum$ 1 | CounterType$ P1P1 | TargetMin$ 0 | TargetMax$ TriggerCount$Amount | ValidTgts$ Creature`),
  );
  assert.deepEqual(host.def.missing, []);
  const other = add(),
    spare = add();
  for (const p of [a, b, c])
    p.Library.push(g.card(p === a ? land : bear, p, "Library"));
  g.effect({ host, me: a }, effect("Mill | Defined$ Player | NumCards$ 1"));
  assert.equal(g.pending.length, 1);
  g.priority();
  assert.deepEqual([host.power, other.power, spare.power], [2, 3, 2]);
  a.Library.push(g.card(land, a, "Library"));
  g.effect({ host, me: a }, effect("Mill | Defined$ You | NumCards$ 1"));
  assert.equal(g.pending.length, 0);
});

test("proliferation picks players once and increments all their existing counter types", () => {
  const { g, a, b, c, add } = pod();
  a.rad = b.rad = c.rad = 1;
  b.poison = 3;
  a.energy = b.energy = 2;
  g.effect({ host: add(), me: a }, effect("Proliferate"));
  assert.deepEqual(
    [a.rad, a.energy, b.rad, b.energy, b.poison, c.rad],
    [2, 3, 2, 3, 4, 1],
  );
});

test("corrupted effects count living opponents and grant access to each exiled card", () => {
  const { g, a, b, c, d, add } = pod();
  a.poison = b.poison = 3;
  c.poison = 2;
  d.poison = 4;
  for (const p of g.players) p.Library.push(g.card(bear, p, "Library"));
  const host = add(
    a,
    compile(`Name:Infiltrator
ManaCost:0
Types:Creature
PT:2/5
T:Mode$ Phase | Phase$ End of Turn | ValidPlayer$ You | Execute$ Take
SVar:Take:DB$ Dig | DigNum$ 1 | ChangeNum$ All | Defined$ Opponent.IsCorrupted | DestinationZone$ Exile | RememberChanged$ True | SubAbility$ Grant
SVar:Grant:DB$ Effect | RememberObjects$ Remembered | StaticAbilities$ Play | Duration$ Permanent | ForgetOnMoved$ Exile | SubAbility$ Count
SVar:Play:Mode$ Continuous | MayPlay$ True | MayPlayIgnoreColor$ True | Affected$ Card.IsRemembered | AffectedZone$ Exile
SVar:Count:DB$ GainLife | LifeAmount$ X
SVar:X:PlayerCountOpponents$HasPropertyIsCorrupted`),
  );
  assert.deepEqual(host.def.missing, []);
  g.emit("Phase", { player: a, phase: "End of Turn" });
  g.priority();
  assert.equal(a.life, 42);
  assert.deepEqual(
    g.players.map((p) => p.Exile.length),
    [0, 1, 0, 1],
  );
  assert.deepEqual(
    g.available(a).map((x) => x.owner.id),
    [b.id, d.id],
  );
  assert.ok(g.available(a).every((x) => x.ignoreColorOnly));
});

test("miracle offers only the first draw and cannot follow it out of hand", () => {
  const { g, a } = pod();
  const def = compile(`Name:Fortune
Types:Sorcery
ManaCost:6 W
K:Miracle:0
A:SP$ GainLife | LifeAmount$ 3`);
  assert.deepEqual(def.missing, []);
  a.Library.push(g.card(def, a, "Library"), g.card(def, a, "Library"));
  g.draw(a, 2);
  assert.equal(g.pending.length, 1);
  g.move(a.Hand[0], "Graveyard");
  g.priority();
  assert.equal(a.life, 40);
  a.drawsThisTurn = 0;
  a.Library.push(g.card(def, a, "Library"));
  g.draw(a);
  g.priority();
  assert.equal(a.life, 43);
  assert.equal(a.Hand.length, 1);
});

test("a miracle grant discounts generic mana but retains colored pips and ownership", () => {
  const { g, a, b, add } = pod();
  const grant = add(
    a,
    compile(`Name:Seer
Types:Creature
ManaCost:0
PT:1/2
S:Mode$ Continuous | Affected$ Card.Enchantment+YouOwn | AffectedZone$ Hand | AddKeyword$ Miracle:ManaCost:4`),
  );
  assert.deepEqual(grant.def.missing, []);
  const charm = compile("Name:Charm\nTypes:Enchantment\nManaCost:4 W");
  add(b, land);
  for (const p of [b, a]) {
    p.Library.push(g.card(charm, p, "Library"));
    g.draw(p);
    assert.equal(g.pending.length, 0);
  }
  const plains = add(a, land);
  a.drawsThisTurn = 0;
  a.Library.push(g.card(charm, a, "Library"));
  g.draw(a);
  assert.equal(g.pending.length, 1);
  g.priority();
  assert.ok(plains.tapped);
  assert.ok(g.field.some((c) => c.def === charm));
});

test("duel declarations preserve the legacy trigger set while pods check each attack group", () => {
  for (const seats of [2, 4]) {
    const g = new Game(Array(seats).fill(deck), new Map(), 0);
    const [a, b] = g.players;
    const source = g.card(
      compile(`Name:Herald
Types:Creature
ManaCost:0
PT:1/1
T:Mode$ AttackersDeclared | ValidAttackers$ Creature | ValidAttackersAmount$ GE2 | Execute$ Group
SVar:Group:DB$ GainLife | LifeAmount$ 1
T:Mode$ AttackersDeclaredOneTarget | AttackedTarget$ Player | Execute$ Individual
SVar:Individual:DB$ GainLife | LifeAmount$ 2`),
      a,
      "Battlefield",
    );
    g.enter(source);
    source.sick = false;
    declare(g, [source], b);
    assert.equal(a.life, seats === 2 ? 41 : 42);
  }
});

test("layer scans have a separate work allowance without adding actions", () => {
  const { g, a, add } = pod();
  const host = add(
    a,
    compile(`Name:Anthem
Types:Enchantment
ManaCost:1
S:Mode$ Continuous | Affected$ Creature.YouCtrl | AddPower$ 1`),
  );
  g.field = Array(1000).fill(host);
  const actions = g.actions;
  g.state();
  assert.throws(() => {
    for (let i = 0; i < 16; i++) g.state();
  }, /work/);
  assert.equal(g.actions, actions + 17);
});

test("an end step can steal a freshly milled creature but not a discard or yesterday's mill", () => {
  const { g, a, b, add } = pod();
  const host = add(
    a,
    compile(`Name:Salvager
Types:Creature
PT:3/6
ManaCost:2 U
T:Mode$ Phase | Phase$ End of Turn | ValidPlayer$ You | Execute$ Raise
SVar:Raise:DB$ ChangeZone | ValidTgts$ Creature.OppOwn+ThisTurnEnteredFrom_Library | Origin$ Graveyard | Destination$ Battlefield | GainControl$ True`),
  );
  b.Library = [g.card(bear, b, "Library"), g.card(bear, b, "Library")];
  g.move(b.Library.at(-1)!, "Graveyard");
  g.expire("cleanup");
  b.Hand.push(g.card(bear, b, "Hand"));
  g.discard(b.Hand[0]);
  const fresh = g.move(b.Library.at(-1)!, "Graveyard");
  assert.deepEqual(g.legal({ host, me: a }, host.rules[0].run!), [fresh]);
  g.emit("Phase", { phase: "End of Turn", player: a });
  g.priority();
  assert.ok(g.field.some((c) => c.owner === b && c.ctrl === a));
  assert.equal(b.Graveyard.length, 2);
});

test("highest registered life lost looks at one player, even after elimination", () => {
  const { g, a, b, c, add } = pod();
  for (const prefix of ["DefinedRegistered", "RegisteredOpponents"]) {
    const def = compile(`Name:Watcher
Types:Enchantment
ManaCost:2
T:Mode$ Phase | Phase$ End of Turn | CheckSVar$ X | SVarCompare$ GE4 | Execute$ Gain
SVar:X:PlayerCount${prefix}$HighestLifeLostThisTurn
SVar:Gain:DB$ GainLife | LifeAmount$ 1`);
    assert.deepEqual(def.missing, []);
    add(a, def);
  }
  const end = () => g.emit("Phase", { phase: "End of Turn", player: c });
  b.lifeLostThisTurn = c.lifeLostThisTurn = 2;
  end();
  assert.equal(g.pending.length, 0);
  a.lifeLostThisTurn = 4;
  end();
  assert.equal(g.pending.length, 1);
  b.lifeLostThisTurn = 5;
  b.lost = true;
  end();
  assert.equal(g.pending.length, 3);
  g.expire("start");
  end();
  assert.equal(g.pending.length, 3);
});

test("combat damage batches filter both sides and draw once per controller", () => {
  const { g, a, b, c, d, add } = pod();
  const def = compile(`Name:Spectator
Types:Enchantment
ManaCost:1
T:Mode$ DamageAll | CombatDamage$ True | ValidSource$ Creature.OppCtrl | ValidTarget$ Opponent | Execute$ Reward
SVar:Reward:DB$ Draw | Defined$ TriggeredSourcesController & You`);
  assert.deepEqual(def.missing, []);
  add(b, def);
  for (const p of g.players) p.Library = [g.card(bear, p, "Library")];
  add(a).attacking = b;
  damage(g, new Set());
  assert.equal(b.Hand.length, 0);
  add(a).attacking = c;
  add(a).attacking = d;
  damage(g, new Set());
  assert.deepEqual(
    g.players.map((p) => p.Hand.length),
    [1, 1, 0, 0],
  );
});

test("the AI's named entry choice grants only the corresponding trigger", () => {
  const { g, a, b, add } = pod();
  const def = compile(`Name:Modes
Types:Enchantment
ManaCost:1
K:ETBReplacement:Other:Pick
SVar:Pick:DB$ GenericChoice | Choices$ Left,Right | Defined$ You | SetChosenMode$ True | AILogic$ Right | ShowChoice$ ExceptSelf
SVar:Left:DB$ Pump | SpellDescription$ Left
SVar:Right:DB$ Pump | SpellDescription$ Right
S:Mode$ Continuous | Affected$ Card.Self+ChosenModeLeft | AddTrigger$ One
S:Mode$ Continuous | Affected$ Card.Self+ChosenModeRight | AddTrigger$ Two
SVar:One:Mode$ Phase | Phase$ BeginCombat | Execute$ Gain
SVar:Two:Mode$ Phase | Phase$ BeginCombat | ValidPlayer$ Opponent | Execute$ Drain
SVar:Gain:DB$ GainLife | LifeAmount$ 1
SVar:Drain:DB$ LoseLife | Defined$ TriggeredPlayer | LifeAmount$ 2`);
  assert.deepEqual(def.missing, []);
  const card = add(a, def);
  g.state();
  assert.equal(card.chosenMode, "Right");
  g.emit("Phase", { phase: "BeginCombat", player: b });
  g.priority();
  assert.deepEqual([a.life, b.life], [40, 38]);
});

test("evolve rechecks on resolution and only its own successful counters emit Evolved", () => {
  const { g, a, add } = pod();
  const def = compile(`Name:Seedling
Types:Creature
PT:1/1
ManaCost:G
K:Evolve
T:Mode$ Evolved | ValidCard$ Card.Self | Execute$ Grow
SVar:Grow:DB$ GainLife | LifeAmount$ 1`);
  assert.deepEqual(def.missing, []);
  const host = add(a, def);
  add();
  add();
  assert.equal(g.pending.length, 2);
  g.priority();
  assert.equal(host.counters.P1P1, 1);
  assert.equal(a.life, 41);
  g.addCounter(host, "P1P1", 1, a);
  g.priority();
  assert.equal(a.life, 41);
});

test("backup always adds counters but only another creature gains the ability", () => {
  const def = compile(`Name:Reinforcement
Types:Creature
PT:1/1
ManaCost:1
K:Backup:2:Grant
SVar:Grant:DB$ Animate | Triggers$ Attack
SVar:Attack:Mode$ Attacks | ValidCard$ Card.Self | Execute$ Gain
SVar:Gain:DB$ GainLife | LifeAmount$ 1`);
  assert.deepEqual(def.missing, []);
  for (const other of [true, false]) {
    const { g, a, b, add } = pod();
    const recipient = other ? add() : undefined;
    const host = add(a, def);
    const target = recipient ?? host;
    g.priority();
    assert.equal(target.counters.P1P1, 2);
    g.emit("Attacks", { player: a, card: target, victim: b });
    g.priority();
    assert.equal(a.life, other ? 41 : 40);
    g.expire("cleanup");
    assert.equal(target.rules, target.def.rules);
  }
});

test("loyalty prioritizes useful spending and can build with a lasting pump", () => {
  const { g, a, add } = pod();
  const def = compile(`Name:Captain
Types:Planeswalker
ManaCost:3
Loyalty:5
A:AB$ Pump | Cost$ AddCounter<2/LOYALTY> | Planeswalker$ True | Duration$ UntilYourNextTurn | KW$ Vigilance | TargetMin$ 0 | ValidTgts$ Creature.Legendary
A:AB$ Dig | Cost$ SubCounter<3/LOYALTY> | Planeswalker$ True | DigNum$ 1`);
  const host = add(a, def);
  const hero = add(
    a,
    compile("Name:Hero\nTypes:Legendary Creature\nPT:2/2\nManaCost:1"),
  );
  a.Library.push(g.card(bear, a, "Library"));
  g.phase = "Main1";
  main(g, a, true);
  assert.equal(host.counters.LOYALTY, 5);
  g.phase = "Main2";
  main(g, a, false);
  assert.equal(host.counters.LOYALTY, 2);
  host.used.clear();
  g.activated.clear();
  main(g, a, false);
  assert.equal(host.counters.LOYALTY, 4);
  assert.ok(hero.has("Vigilance"));
  g.expire("cleanup");
  assert.ok(hero.has("Vigilance"));
});

test("negative loyalty untaps need a tapped target before outranking a plus", () => {
  for (const tapped of [true, false]) {
    const { g, a, add } = pod();
    const host = add(
      a,
      compile(`Name:Builder
Types:Planeswalker
ManaCost:3
Loyalty:5
A:AB$ GainLife | Cost$ AddCounter<1/LOYALTY> | Planeswalker$ True | LifeAmount$ 1
A:AB$ Untap | Cost$ SubCounter<1/LOYALTY> | Planeswalker$ True | TargetMin$ 0 | TargetMax$ 4 | ValidTgts$ Permanent`),
    );
    const helper = add();
    helper.tapped = tapped;
    g.phase = "Main2";
    main(g, a, false);
    assert.equal(host.counters.LOYALTY, tapped ? 4 : 6);
    assert.equal(helper.tapped, false);
  }
});

test("damage batches expose distinct players to definitions and counts", () => {
  const { g, a, b, c, d, add } = pod();
  const def = compile(`Name:Audience
Types:Enchantment
ManaCost:1
T:Mode$ DamageAll | CombatDamage$ True | ValidSource$ Creature.YouCtrl | ValidTarget$ Opponent | Execute$ Gain
SVar:Gain:DB$ GainLife | Defined$ You | LifeAmount$ X | SubAbility$ Drain
SVar:X:TriggeredPlayersTargets$Amount
SVar:Drain:DB$ LoseLife | Defined$ TriggeredTargets | LifeAmount$ 1`);
  assert.deepEqual(def.missing, []);
  add(a, def);
  add().attacking = b;
  add().attacking = b;
  add().attacking = c;
  damage(g, new Set());
  assert.deepEqual([a.life, b.life, c.life, d.life], [42, 35, 37, 40]);
});

test("pods grant a temporary attack trigger once while duels retain their legacy result", () => {
  const def = compile(`Name:Awakening
Types:Land
ManaCost:no cost
A:AB$ Animate | Cost$ 0 | Defined$ Self | Power$ 2 | Toughness$ 2 | Types$ Creature | Triggers$ Attack
SVar:Attack:Mode$ Attacks | ValidCard$ Card.Self | Execute$ Gain
SVar:Gain:DB$ GainLife | LifeAmount$ 1`);
  for (const seats of [2, 4]) {
    const g = new Game(Array(seats).fill(deck), new Map(), 0);
    const [a, b] = g.players;
    const host = g.card(def, a, "Battlefield");
    g.enter(host);
    g.effect({ host, me: a }, def.rules[0]);
    g.state();
    g.emit("Attacks", { card: host, player: a, victim: b });
    g.priority();
    assert.equal(a.life, seats === 2 ? 42 : 41);
  }
});

test("pods honor NeedsToPlay battlefield filters and NeedsToPlayKickedVar", () => {
  const { g, a, b, add } = pod();
  const chalice = compile(`Name:Everflowing Chalice
ManaCost:0
Types:Artifact
K:Multikicker:2
K:etbCounter:CHARGE:XKicked:no Condition:CARDNAME enters with a charge counter on it for each time it was kicked.
A:AB$ Mana | Cost$ T | Produced$ C | Amount$ X
SVar:X:Count$CardCounters.CHARGE
SVar:XKicked:Count$TimesKicked
SVar:NeedsToPlayKickedVar:Z GE4
SVar:Z:Count$Valid Land.YouCtrl+untapped`);
  const support = compile(`Name:Together
ManaCost:W W
Types:Enchantment
SVar:NeedsToPlay:Creature.YouCtrl`);
  const edict = compile(`Name:Marauder
ManaCost:1 W
Types:Creature Zombie
PT:2/1
SVar:NeedsToPlay:Creature.!token+OppCtrl`);
  a.Hand = [chalice, support, edict].map((d) => g.card(d, a, "Hand"));
  for (let i = 0; i < 3; i++) add(a, land);
  main(g, a, false);
  // With 3 untapped lands and no creatures on board, all three wait.
  assert.equal(a.Hand.length, 3);
  // Adding creatures unlocks the two NeedsToPlay spells while Chalice still waits for 4 untapped lands.
  add(a, bear);
  add(b, bear);
  main(g, a, false);
  for (const c of g.field) c.tapped = false;
  main(g, a, false);
  assert.deepEqual(
    a.Hand.map((c) => c.def.name),
    ["Everflowing Chalice"],
  );
  // Four untapped lands satisfy Everflowing Chalice's NeedsToPlayKickedVar.
  for (const c of g.field) c.tapped = false;
  add(a, land);
  main(g, a, false);
  assert.equal(a.Hand.length, 0);
  const castChalice = g.field.find((c) => c.def === chalice);
  assert.equal(castChalice?.counters.CHARGE, 2);
});

test("pods preflight mandatory targeted entry triggers before casting permanents", () => {
  const { g, a, b, add } = pod();
  const clasp = compile(`Name:Clasp
ManaCost:2
Types:Artifact
T:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Trig
SVar:Trig:DB$ PutCounter | ValidTgts$ Creature | CounterType$ M1M1 | CounterNum$ 1 | IsCurse$ True`);
  const witness = compile(`Name:Witness
ManaCost:2 W
Types:Creature Snake
PT:1/3
T:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Trig
SVar:Trig:DB$ ChangeZone | Origin$ Graveyard | Destination$ Hand | ValidTgts$ Card.YouCtrl`);
  const daredevil = compile(`Name:Daredevil
ManaCost:1 W
Types:Creature Human Pirate
PT:2/1
T:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Trig
SVar:Trig:DB$ ChangeZone | Origin$ Graveyard | Destination$ Exile | ValidTgts$ Instant.OppOwn,Sorcery.OppOwn`);
  const bolt = compile(`Name:Bolt\nManaCost:W\nTypes:Instant\nA:SP$ DealDamage | ValidTgts$ Any | NumDmg$ 1`);
  a.Hand = [clasp, witness, daredevil].map((d) => g.card(d, a, "Hand"));
  for (let i = 0; i < 4; i++) add(a, land);
  main(g, a, false);
  // Empty board and graveyards: all three mandatory targeted ETBs wait.
  assert.equal(a.Hand.length, 3);
  // Supplying a target for each unlocks all three.
  add(b, bear);
  a.Graveyard.push(g.card(bear, a, "Graveyard"));
  b.Graveyard.push(g.card(bolt, b, "Graveyard"));
  main(g, a, false);
  for (const c of g.field) c.tapped = false;
  main(g, a, false);
  // Witness returns bear to hand, leaving only bear in hand.
  assert.deepEqual(
    a.Hand.map((c) => c.def.name),
    ["Bear"],
  );
  assert.ok(g.field.some((c) => c.def === clasp));
  assert.ok(g.field.some((c) => c.def === witness));
  assert.ok(g.field.some((c) => c.def === daredevil));
});

test("pods avoid overdrawing past max hand size and keep self-sac draw rocks until empty", () => {
  const { g, a, add } = pod();
  const whisper = compile(
    "Name:Whisper\nManaCost:1 W\nTypes:Sorcery\nA:SP$ Draw | NumCards$ 2",
  );
  const sphere = compile(
    "Name:Sphere\nManaCost:3\nTypes:Artifact\nA:AB$ Mana | Cost$ T | Produced$ C\nA:AB$ Draw | Cost$ Sac<1/CARDNAME> | NumCards$ 1",
  );
  const tower = compile(
    "Name:Tower\nManaCost:no cost\nTypes:Land\nS:Mode$ Continuous | Affected$ You | SetMaxHandSize$ Unlimited",
  );
  a.Library = Array.from({ length: 12 }, () => g.card(land, a, "Library"));
  a.Hand = [
    g.card(whisper, a, "Hand"),
    ...Array.from({ length: 6 }, () => g.card(bear, a, "Hand")),
  ];
  for (let i = 0; i < 2; i++) add(a, land);
  const rock = add(a, sphere);
  g.active = a;
  main(g, a, false);
  // 7 cards in hand: Whisper would leave 8 > 7 and Sphere waits for an empty hand.
  assert.ok(a.Hand.some((c) => c.def === whisper));
  assert.ok(g.field.includes(rock));
  // Unlimited max hand size unlocks Whisper; Sphere still waits while hand is non-empty.
  add(a, tower);
  main(g, a, false);
  assert.ok(!a.Hand.some((c) => c.def === whisper));
  assert.ok(g.field.includes(rock));
  // With an empty hand, Sphere sacrifices to draw.
  a.Hand.length = 0;
  main(g, a, false);
  assert.ok(!g.field.includes(rock));
  assert.equal(a.Hand.length, 1);
});

test("pods hold instant scry and surveil for opponent end step with Forge chance", () => {
  const consider = compile(
    "Name:Consider\nManaCost:W\nTypes:Instant\nA:SP$ Surveil | Amount$ 1 | SubAbility$ DBDraw\nSVar:DBDraw:DB$ Draw | Defined$ You | NumCards$ 1",
  );
  const opt = compile(
    "Name:Opt\nManaCost:W\nTypes:Instant\nA:SP$ Scry | ScryNum$ 1 | SubAbility$ DBDraw\nSVar:DBDraw:DB$ Draw | Defined$ You | NumCards$ 1",
  );
  const { g, a, d, add } = pod();
  a.Library = Array.from({ length: 10 }, () => g.card(land, a, "Library"));
  a.Hand = [g.card(consider, a, "Hand"), g.card(opt, a, "Hand")];
  add(a, land);
  add(a, land);
  g.active = a;
  // Never cast instant Scry/Surveil in own Main1 or Main2, even with 1-2 cards.
  main(g, a, true);
  main(g, a, false);
  assert.equal(a.stats.cast.length, 0);
  // At opponent end step before untap, roll Forge's 40% chance per spell.
  let castCount = 0;
  for (let i = 0; i < 50; i++) {
    const g2 = new Game(Array(4).fill(deck), new Map(), 1 + i * 100000007);
    g2.cardUse = "forge";
    const [a2, , , d2] = g2.players;
    a2.Library = Array.from({ length: 10 }, () => g2.card(land, a2, "Library"));
    a2.Hand = [g2.card(consider, a2, "Hand")];
    const l = g2.card(land, a2, "Battlefield");
    g2.enter(l);
    g2.active = d2;
    castBeforeUntap(g2);
    if (a2.stats.cast.length) castCount++;
  }
  assert.ok(castCount > 5 && castCount < 35, `expected ~40%, got ${castCount}/50`);
  void d;
});

test("pods refuse Fog effects, zero-token instants, and targetless zero-min counter spells", () => {
  const { g, a, b, add } = pod();
  const fog = compile(
    "Name:Haze\nManaCost:2 W\nTypes:Instant\nA:SP$ Effect | ReplacementEffects$ RPrevent | AILogic$ Fog\n" +
      "SVar:RPrevent:Event$ DamageDone | ActiveZones$ Command | ValidSource$ Creature | IsCombat$ True | Prevent$ True",
  );
  const spiders = compile(
    "Name:Webs\nManaCost:2 W\nTypes:Instant\nA:SP$ Token | TokenAmount$ X | TokenScript$ w_1_1_soldier\nSVar:X:Count$Valid Creature.attackingYou",
  );
  const silk = compile(
    "Name:Silk\nManaCost:X W\nTypes:Instant\nA:SP$ PutCounter | CounterNum$ 1 | CounterType$ P1P1 | TargetMin$ 0 | TargetMax$ X | ValidTgts$ Creature.YouCtrl",
  );
  a.Hand = [fog, spiders, silk].map((d) => g.card(d, a, "Hand"));
  for (let i = 0; i < 4; i++) add(a, land);
  main(g, a, false);
  // None are cast in main phase with no attackers and no friendly creatures.
  assert.equal(a.Hand.length, 3);
  // Adding a friendly creature unlocks Silk; an enemy attacker unlocks Fog in tricks.
  add(a, bear);
  main(g, a, false);
  assert.deepEqual(
    a.Hand.map((c) => c.def.name),
    ["Haze", "Webs"],
  );
  for (const c of g.field) c.tapped = false;
  const attacker = add(b, bear);
  attacker.attacking = a;
  tricks(g, a, new Set());
  assert.ok(!a.Hand.some((c) => c.def === fog));
});

test("pods hold Library-destination ramp for Main2 and score filter lands by net mana", () => {
  const { g, a, add } = pod();
  const cultivate = compile(
    "Name:Cultivate\nManaCost:2 W\nTypes:Sorcery\n" +
      "A:SP$ ChangeZone | Origin$ Library | Destination$ Library | ChangeType$ Land.Basic | ChangeNum$ 2 | RememberChanged$ True | SubAbility$ DB1\n" +
      "SVar:DB1:DB$ ChangeZone | Origin$ Library | Destination$ Battlefield | ChangeType$ Land.IsRemembered | ChangeNum$ 1 | Tapped$ True",
  );
  const threeDrop = compile(
    "Name:Knight\nManaCost:2 W\nTypes:Creature Knight\nPT:3/3",
  );
  a.Library = [g.card(land, a, "Library"), g.card(land, a, "Library")];
  a.Hand = [g.card(cultivate, a, "Hand"), g.card(threeDrop, a, "Hand")];
  for (let i = 0; i < 3; i++) add(a, land);
  // Cultivate (Destination Library) waits until Main2, where the creature outranks it.
  main(g, a, true);
  assert.equal(a.stats.cast.length, 0);
  main(g, a, false);
  assert.deepEqual(
    a.stats.cast.map((x) => x[1]),
    ["Knight"],
  );
  // Filter land nets +1 mana, not +2, so a 2-drop in hand on turn 1 does not force it over a tapland.
  const { g: g2, a: a2 } = pod();
  const filterLand = compile(
    "Name:Prairie\nManaCost:no cost\nTypes:Land\nA:AB$ Mana | Cost$ 1 T | Produced$ W G",
  );
  const tapDual = compile(
    "Name:Citadel\nManaCost:no cost\nTypes:Land\n" +
      "R:Event$ Moved | ValidCard$ Card.Self | Destination$ Battlefield | ReplaceWith$ ETBTapped\n" +
      "SVar:ETBTapped:DB$ Tap | Defined$ Self | ETB$ True\n" +
      "A:AB$ Mana | Cost$ T | Produced$ Combo W U B",
  );
  a2.Hand = [filterLand, tapDual, bear].map((d) => g2.card(d, a2, "Hand"));
  assert.equal(chooseLand(g2, a2)?.def, tapDual);
});

test("Forge mode skips mana-costed mana abilities unless AILogic permits manual activation", () => {
  const { g, a } = pod();
  const forest = compile("Name:Forest\nManaCost:no cost\nTypes:Basic Land Forest");
  const prairie = compile(
    "Name:Sungrass Prairie\nManaCost:no cost\nTypes:Land\nA:AB$ Mana | Cost$ 1 T | Produced$ G W",
  );
  const opal = compile(
    "Name:Opal Palace\nManaCost:no cost\nTypes:Land\n" +
      "A:AB$ Mana | Cost$ T | Produced$ C\n" +
      "A:AB$ Mana | Cost$ 1 T | Produced$ Combo ColorIdentity",
  );
  const bear = compile(
    "Name:Signet Bear\nManaCost:2\nTypes:Artifact Creature\nPT:2/2",
  );
  const whiteOne = compile(
    "Name:White Bear\nManaCost:1 W\nTypes:Creature\nPT:2/2",
  );
  const filterTap = g.card(prairie, a, "Battlefield");
  const basic = g.card(forest, a, "Battlefield");
  const castable = g.card(bear, a, "Hand");
  g.field.push(filterTap, basic);
  a.Hand = [castable];

  // ComputerUtilMana.getAIPlayableMana skips abilities with a mana cost under Forge mode.
  g.cardUse = "forge";
  main(g, a, false);
  assert.equal(a.Hand.length, 1);

  // Under CARD_USE=all, filter lands remain usable for payment.
  g.cardUse = "all";
  main(g, a, false);
  assert.equal(a.Hand.length, 0);

  // Dual-ability fixing lands keep their free {C} tap under Forge mode, not their {1} filter.
  const { g: g2, a: a2 } = pod();
  g2.cardUse = "forge";
  g2.field.push(
    g2.card(opal, a2, "Battlefield"),
    g2.card(forest, a2, "Battlefield"),
  );
  a2.Hand = [g2.card(whiteOne, a2, "Hand")];
  main(g2, a2, false);
  assert.equal(a2.Hand.length, 1);
  a2.Hand = [g2.card(bear, a2, "Hand")];
  main(g2, a2, false);
  assert.equal(a2.Hand.length, 0);

  // ManaAi.checkApiLogic refuses mana-costed manual AB$ Mana without AILogic,
  // but allows mana-costed ManaRitual abilities.
  const noLogic = compile(
    "Name:Filter Druid\nManaCost:1 G\nTypes:Creature\nPT:2/3\n" +
      "A:AB$ Mana | Cost$ G T | Produced$ G | Amount$ 3",
  );
  const ritual = compile(
    "Name:Ritual Druid\nManaCost:1 G\nTypes:Creature\nPT:2/3\n" +
      "A:AB$ Mana | Cost$ G T | Produced$ G | Amount$ 3 | AILogic$ ManaRitual",
  );
  const big = compile("Name:Big Wurm\nManaCost:2 G\nTypes:Creature\nPT:4/4");
  const { g: g3, a: a3 } = pod();
  g3.cardUse = "forge";
  const d1 = g3.card(noLogic, a3, "Battlefield");
  d1.sick = false;
  g3.field.push(d1, g3.card(forest, a3, "Battlefield"));
  a3.Hand = [g3.card(big, a3, "Hand")];
  main(g3, a3, false);
  assert.equal(a3.Hand.length, 1);

  const { g: g4, a: a4 } = pod();
  g4.cardUse = "forge";
  const d2 = g4.card(ritual, a4, "Battlefield");
  d2.sick = false;
  g4.field.push(d2, g4.card(forest, a4, "Battlefield"));
  a4.Hand = [g4.card(big, a4, "Hand")];
  main(g4, a4, false);
  assert.equal(a4.Hand.length, 0);
});

test("whole-board scans count toward the work limit", () => {
  const { g, a, add } = pod();
  const cards = Array.from({ length: 40 }, () => add());
  let scanned = 0;
  g.scanLayer = (n) => {
    scanned += n;
  };
  for (const c of cards) g.addCounter(c, "P1P1", 1, a);
  assert.ok(scanned >= 40 * 40, "counters on every creature");
  scanned = 0;
  const greatest = filter("Creature.greatestPower");
  cards[0].power = 9;
  const ctx = { host: cards[0], me: a };
  assert.deepEqual(
    cards.filter((c) => matches(c, greatest, ctx, g)),
    [cards[0]],
  );
  assert.ok(scanned >= 40 * 40, "greatest power");
});
