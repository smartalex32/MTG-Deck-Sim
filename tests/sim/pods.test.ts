import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../../src/sim/compile.ts";
import { Game } from "../../src/sim/game.ts";
import { lossInsights, summarize } from "../../src/sim/insights.ts";
import { play } from "../../src/sim/play.ts";
import { declare, damage, endCombat } from "../../src/sim/combat.ts";
import {
  main,
  mulligan,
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
  a.observations.end(g, a, 0);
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
  duel.active.observations.end(duel, duel.active, 0);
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

test("counterattacks are independent and only lethal threats force an aggressive deck to defend", () => {
  const { g, a, b, c, d, add } = pod();
  const guard = add(a);
  a.life = 6;
  const giant = compile("Name:Giant\nTypes:Creature\nPT:5/5");
  add(c, giant).tapped = true;
  add(d, giant);
  assert.deepEqual(attack(g, a, b), [guard]);
  a.life--;
  assert.deepEqual(attack(g, a, b), []);
  guard.keys = ["Vigilance"];
  assert.deepEqual(attack(g, a, b), [guard]);
});

test("the default profile avoids a solo equal trade but presses a numerical advantage", () => {
  const { g, a, b, add } = pod();
  const first = add(a);
  add(b);
  g.random = () => {
    throw Error("random attack into trade");
  };
  assert.deepEqual(attack(g, a, b), []);
  const second = add(a);
  assert.deepEqual(attack(g, a, b), [first, second]);
});

test("the defensive trade roll uses the default Commander chance and the seeded generator", () => {
  const { g, a, b, add } = pod();
  const attacker = add(a),
    blocker = add(b);
  declare(g, [attacker], b);
  g.random = () => 35;
  assert.equal(block(g, b).size, 0);
  g.random = () => 34;
  assert.ok(block(g, b).has(attacker));
  assert.equal(blocker.blocking, attacker);
});

test("exalted sends one attacker, predicts the bonus, then resolves it only once", () => {
  const { g, a, b, add } = pod();
  const first = add(a);
  add(a);
  add(b, compile("Name:Guard\nTypes:Creature\nPT:4/4"));
  for (let i = 0; i < 3; i++)
    add(a, compile("Name:Standard\nTypes:Enchantment\nK:Exalted"));
  const plan = attack(g, a, b);
  assert.deepEqual(plan, [first]);
  assert.equal(first.power, 2);
  declare(g, plan, b);
  assert.equal(first.power, 5);
});

test("attack-only and triggered bonuses can turn a losing block into a safe attack", () => {
  for (const ability of [
    "S:Mode$ Continuous | Affected$ Creature.attacking+YouCtrl | AddPower$ 2 | AddToughness$ 2",
    "T:Mode$ Attacks | ValidCard$ Creature.YouCtrl | Execute$ Improve\nSVar:Improve:DB$ Pump | Defined$ TriggeredAttackerLKICopy | NumAtt$ 2 | NumDef$ 2",
  ]) {
    const { g, a, b, add } = pod();
    const attacker = add(a);
    add(b, compile("Name:Guard\nTypes:Creature\nPT:3/3"));
    assert.equal(attack(g, a, b).length, 0);
    add(a, compile("Name:Boost\nTypes:Enchantment\n" + ability));
    assert.deepEqual(attack(g, a, b), [attacker]);
    assert.equal(attacker.attacking, undefined);
    assert.equal(attacker.power, 2);
    declare(g, [attacker], b);
    assert.equal(attacker.power, 4);
  }
});

test("a commander threatening lethal damage matters even at high life", () => {
  const { g, a, b, c, add } = pod();
  const general = add(c);
  general.commander = true;
  add(b, compile("Name:Giant\nTypes:Creature\nPT:6/6"));
  assert.equal(chooseDefender(g, a, true), b);
  a.damage.set(general.physical, 19);
  assert.equal(chooseDefender(g, a, true), c);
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

test("a high-curve deck keeps a guard when the return hit costs more than the attack", () => {
  const { g, a, b, c, add } = pod();
  const slow = compile("Name:Expensive\nTypes:Creature\nPT:4/4\nManaCost:4");
  const scout = add(a);
  add(c, slow);
  a.deck = { ...deck, main: [slow, land, land] };
  a.Library = a.deck.main.map((def) => g.card(def, a, "Library"));
  assert.equal(attack(g, a, b).length, 0);
  a.deck = { ...deck, main: [slow, bear, land] };
  assert.deepEqual(attack(g, a, b), [scout]);
});

test("an available team pump can make an otherwise losing attack profitable", () => {
  const { g, a, b, add } = pod();
  const scout = add(a);
  add(b, compile("Name:Blocker\nTypes:Creature\nPT:3/3"));
  const pump = g.card(
    compile("Name:Rally\nTypes:Sorcery\nManaCost:0\nA:SP$ PumpAll | ValidCards$ Creature.YouCtrl | NumAtt$ 2 | NumDef$ 2"),
    a,
    "Hand",
  );
  a.Hand.push(pump);
  assert.equal(attack(g, a, b).length, 0);
  main(g, a, true);
  assert.equal(scout.power, 4);
  assert.deepEqual(attack(g, a, b), [scout]);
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
  const friendly = add(a), enemy = add(b);
  const relic = add(b, compile("Name:Relic\nTypes:Artifact"));
  const host = add(a, compile(
    "Name:Banner\nTypes:Enchantment\nS:Mode$ Continuous | Affected$ Creature.YouCtrl,Artifact | AddPower$ 2",
  ));
  g.priority();
  assert.deepEqual([friendly.power, enemy.power, relic.power], [4, 2, 2]);
  g.effect(
    { me: a, host },
    effect("GainLife | LifeAmount$ N\nSVar:N:Count$Valid Creature.YouCtrl,Artifact"),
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
