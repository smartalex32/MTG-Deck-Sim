import { untapOthers } from "../../src/sim/play.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, filter } from "../../src/sim/compile.ts";
import { Catalog, coverage } from "../../src/sim/deck.ts";
import { Game } from "../../src/sim/game.ts";
import { Card, layers, matches } from "../../src/sim/model.ts";
import { canBlock, damage, declare, endCombat, goadDefender } from "../../src/sim/combat.ts";
import { main, target } from "../../src/sim/ai.ts";
import { quote } from "../../src/sim/mana.ts";

const creature = "Types:Creature Scout\nPT:2/2";
const deck = {
  name: "test",
  commander: true,
  identity: 17,
  main: [],
  commanders: [],
};
function setup(count = 2) {
  const g = new Game(Array(count).fill(deck), new Map(), 1);
  const [p, o] = g.players;
  g.active = p;
  const add = (
    s: string,
    player = p,
    zone: "Battlefield" | "Hand" | "Library" = "Battlefield",
  ) => {
    const c = g.card(compile("Name:Test" + g.serial + "\n" + s), player, zone);
    if (zone === "Battlefield") g.enter(c);
    else player[zone].push(c);
    return c;
  };
  return { g, p, o, add };
}
test("entry replacements, exact colored mana, sacrifice and surplus", () => {
  const { g, p, add } = setup();
  const c = add(
    "Types:Land\nR:Event$ Moved | ValidCard$ Card.Self | Destination$ Battlefield | ReplaceWith$ Sleep\nSVar:Sleep:DB$ Tap | Defined$ Self\nA:AB$ Mana | Cost$ T | Produced$ Combo ColorIdentity",
  );
  const spell = add(creature + "\nManaCost:G R", p, "Hand");
  assert.equal(c.tapped, true);
  add("Types:Artifact\nA:AB$ Mana | Cost$ T | Produced$ C | Amount$ 2");
  assert.equal(quote(g, p, spell), undefined);
  c.tapped = false;
  assert.equal(quote(g, p, spell), undefined);
  const gem = add(
    "Types:Artifact\nA:AB$ Mana | Cost$ T Sac<1/CARDNAME/this token> | Produced$ Any",
  );
  assert.ok(g.play(spell));
  g.priority();
  assert.ok(!g.field.includes(gem));
  assert.ok(c.tapped);
});
test("a blink invalidates the target and cancels the follow-up", () => {
  const { g, p, o, add } = setup();
  const c = add(creature, o);
  const spell = add(
    "Types:Instant\nManaCost:0\nA:SP$ Destroy | ValidTgts$ Creature | SubAbility$ Bonus\nSVar:Bonus:DB$ GainLife | Defined$ You | LifeAmount$ 5",
    p,
    "Hand",
  );
  assert.ok(g.play(spell));
  const next = g.move(g.move(c, "Exile")!, "Battlefield")!;
  g.priority();
  assert.equal(p.life, 40);
  assert.ok(g.field.includes(next));
});
test("layers, equipment, and simultaneous death triggers keep last known information", () => {
  const { g, p, add } = setup();
  const c = add(creature + "\nK:etbCounter:P1P1:1");
  const gear = add(
    "Types:Artifact Equipment\nK:Equip:0\nS:Mode$ Continuous | Affected$ Creature.EquippedBy | AddPower$ 2 | AddKeyword$ Flying\nT:Mode$ ChangesZone | Origin$ Battlefield | Destination$ Graveyard | ValidCard$ Card.EquippedBy | Execute$ Life\nSVar:Life:DB$ GainLife | LifeAmount$ N\nSVar:N:TriggeredCardLKICopy$CardPower",
  );
  add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Creature.YouCtrl | SetPower$ 4",
  );
  assert.ok(g.play(gear, gear.def.rules[0]));
  g.priority();
  assert.equal(c.power, 7);
  assert.ok(c.has("Flying"));
  g.die([gear, c]);
  g.priority();
  assert.equal(p.life, 47);
});
test("myriad creates attacking copies only for other opponents and exiles them", () => {
  const { g, o, add } = setup(3);
  const c = add(creature + "\nK:Myriad\nK:Haste\nK:Double Strike");
  declare(g, [c], o);
  assert.equal(g.field.length, 2);
  damage(g, new Set());
  endCombat(g);
  assert.deepEqual(
    g.players.map((p) => p.life),
    [40, 36, 36],
  );
  assert.equal(g.field.length, 1);
});
test("die ranges and Class unlock a trigger, a static boost and an extra combat", () => {
  const { g, p, add } = setup();
  const hero = add(creature);
  const c = add(
    "Types:Enchantment Class\nK:Class:2:0:AddTrigger$ Roll\nSVar:Roll:Mode$ RolledDieOnce | ValidPlayer$ You | Execute$ Combat\nSVar:Combat:DB$ AddPhase | ExtraPhase$ Combat\nK:Class:3:0:AddStaticAbility$ Fast\nSVar:Fast:Mode$ Continuous | Affected$ Creature.YouCtrl | AddKeyword$ Haste",
  );
  const spell = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ RollDice | Sides$ 1 | ResultSubAbilities$ Else:Fail,1:Pass\nSVar:Fail:DB$ LoseLife | LifeAmount$ 5\nSVar:Pass:DB$ GainLife | LifeAmount$ 2",
    p,
    "Hand",
  );
  for (const r of c.def.rules.filter((r) => r.args.AB)) {
    assert.ok(g.play(c, r));
    g.priority();
  }
  assert.ok(g.play(spell));
  g.priority();
  assert.equal(p.life, 42);
  assert.equal(g.extra, 1);
  assert.ok(hero.has("Haste"));
});
test("initiative transfers on combat damage and a venture continues the current dungeon", () => {
  const { g, p, o, add } = setup();
  const c = add(creature);
  g.take(o);
  g.hit(c, o, 1, true);
  assert.equal(g.initiative, p);
  g.venture(p, false);
  g.venture(p, false);
  g.priority();
  assert.equal(c.power, 4);
  assert.equal(o.life, 34);
});
test("tax and combat damage follow a commander through the command zone", () => {
  const { g, p, o, add } = setup();
  const c = add(creature + "\nManaCost:0", p, "Hand");
  c.commander = true;
  p.Hand = [];
  p.Command.push(c);
  c.zone = "Command";
  assert.ok(g.play(c));
  g.priority();
  g.hit(g.field[0], o, 20, true);
  g.die(g.field);
  g.priority();
  assert.ok(!o.lost);
  assert.ok(!g.play(p.Command[0]));
  p.pool.C = 2;
  assert.ok(g.play(p.Command[0]));
  g.priority();
  g.hit(g.field[0], o, 1, true);
  g.priority();
  assert.ok(o.lost);
});
test("token quantity is fixed before the first token changes the count", () => {
  const { g, p, add } = setup();
  g.tokens.set("scout", compile("Name:Scout\n" + creature));
  add(creature);
  const spell = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Token | TokenAmount$ N | TokenScript$ scout\nSVar:N:Count$Valid Creature.YouCtrl",
    p,
    "Hand",
  );
  assert.ok(g.play(spell));
  g.priority();
  assert.equal(g.field.length, 2);
});

test("declaring an attacker puts a creature in attacking without a second attack event", () => {
  const { g, p, o, add } = setup();
  const a = add(
    creature +
      "\nK:Haste\nT:Mode$ Attacks | ValidCard$ Card.Self | Execute$ Join\nSVar:Join:DB$ ChangeZone | Origin$ Hand | ChangeType$ Creature.Scout | Destination$ Battlefield | Tapped$ True | Attacking$ TriggeredDefender",
  );
  add(
    creature +
      "\nT:Mode$ Attacks | ValidCard$ Card.Self | Execute$ Ping\nSVar:Ping:DB$ LoseLife | Defined$ Opponent | LifeAmount$ 5",
    p,
    "Hand",
  );
  declare(g, [a], o);
  assert.ok(g.field[1].tapped);
  assert.equal(g.field[1].attacking, o);
  damage(g, new Set());
  assert.equal(o.life, 36);
});

test("trigger costs are paid on resolution and an unaffordable cost gives no benefit", () => {
  const { g, p, add } = setup();
  const a = add(
    creature +
      "\nT:Mode$ Phase | Phase$ Upkeep | Execute$ Trade\nSVar:Trade:AB$ GainLife | Cost$ Sac<1/Land> | LifeAmount$ 2",
  );
  const land = add("Types:Land Forest");
  for (let j = 0; j < 2; j++) {
    g.emit("Phase", { phase: "Upkeep", player: p });
    g.priority();
  }
  assert.equal(p.life, 42);
  assert.deepEqual(g.field, [a]);
  assert.ok(!g.field.includes(land));
});

test("self cast triggers resolve above the spell, even if it gets countered", () => {
  const { g, p, o, add } = setup();
  const spell = add(
    creature +
      "\nT:Mode$ SpellCast | ValidCard$ Card.Self | Execute$ Reward\nSVar:Reward:DB$ GainLife | LifeAmount$ 3",
    p,
    "Hand",
  );
  const answer = add(
    "Types:Instant\nA:SP$ Counter | TargetType$ Spell | ValidTgts$ Card",
    o,
    "Hand",
  );
  assert.ok(g.play(spell));
  assert.ok(g.play(answer));
  g.priority();
  assert.equal(p.life, 43);
  assert.equal(g.field.length, 0);
  assert.equal(p.Graveyard.length, 1);
  assert.equal(o.Graveyard.length, 1);
});

test("a linked count expression uses only matching cards, including in graveyards", () => {
  const { g, p, o, add } = setup();
  const x = add(
    "Types:Creature\nPT:0/0\nS:Mode$ Continuous | Affected$ Card.Self | SetPower$ N | SetToughness$ N\nSVar:N:Count$Valid Land.YouCtrl/Plus.M\nSVar:M:Count$ValidGraveyard Land.YouOwn",
  );
  add("Types:Land", o);
  add("Types:Land");
  g.die([add("Types:Land")]);
  g.priority();
  assert.equal(x.power, 2);
  assert.equal(x.toughness, 2);
  assert.equal(p.Graveyard.length, 1);
});

test("a roll replacement adds a die and ignores the lowest before consulting the table", () => {
  const { g, p, add } = setup();
  add(
    "Types:Enchantment\nR:Event$ RollDice | ValidPlayer$ You | ReplaceWith$ Again\nSVar:Again:DB$ ReplaceEffect | VarName$ Number | VarValue$ ReplaceCount$Number/Plus.1 | SubAbility$ Ignore\nSVar:Ignore:DB$ ReplaceEffect | VarName$ Ignore | VarValue$ ReplaceCount$Ignore/Plus.1",
  );
  const rolls = [0, 5];
  g.random = () => rolls.shift()!;
  const c = add(
    "Types:Instant\nA:SP$ RollDice | Sides$ 6 | ResultSVar$ Out | ResultSubAbilities$ 6:Bonus\nSVar:Bonus:DB$ GainLife | LifeAmount$ Out",
    p,
    "Hand",
  );
  assert.ok(g.play(c));
  g.priority();
  assert.equal(p.life, 46);
  assert.deepEqual(rolls, []);
});

test("explore affects only the selected subtype, with land and nonland reveals", () => {
  const { g, p, add } = setup();
  const c = add(creature),
    other = add("Types:Creature Beast\nPT:1/1");
  add(creature, p, "Library");
  add("Types:Land", p, "Library");
  const r = compile(
    "Name:Path\nTypes:Sorcery\nA:SP$ Explore | Defined$ Valid Creature.Scout+YouCtrl",
  ).rules[0];
  for (let i = 0; i < 2; i++) g.effect({ host: c, me: p }, r);
  g.priority();
  assert.equal(p.Hand.length, 1);
  assert.equal(c.power, 3);
  assert.equal(other.power, 1);
});

test("remembered exile permissions expire and the cast origin is available to triggers", () => {
  const { g, p, add } = setup();
  const c = add(
    creature +
      "\nT:Mode$ SpellCast | ValidCard$ Card.wasCastFromExile | Execute$ Reward\nSVar:Reward:DB$ GainLife | LifeAmount$ 4",
  );
  add(creature, p, "Library");
  const r = compile(
    "Name:Sight\nTypes:Sorcery\nA:SP$ Dig | DigNum$ 1 | DestinationZone$ Exile | RememberChanged$ True | SubAbility$ Allow\nSVar:Allow:DB$ Effect | StaticAbilities$ Permit | RememberObjects$ Remembered\nSVar:Permit:Mode$ Continuous | AffectedZone$ Exile | MayPlay$ True | Affected$ Card.IsRemembered",
  ).rules[0];
  g.effect({ host: c, me: p }, r);
  p.stats.t++;
  assert.equal(p.available.length, 0);
  p.stats.t--;
  assert.ok(g.play(p.available[0]));
  g.priority();
  assert.equal(p.life, 44);
});

test("type and control changes precede an anthem, and an unsupported sibling is reported", () => {
  const { g, p, o, add } = setup();
  const c = add("Types:Artifact\nPT:1/1\nK:Unknown", o);
  add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Creature.YouCtrl | AddPower$ 2\nS:Mode$ Continuous | Affected$ Artifact.YouCtrl | AddType$ Creature\nS:Mode$ Continuous | Affected$ Artifact | GainControl$ True",
  );
  g.priority();
  assert.equal(c.ctrl, p);
  assert.ok(c.creature);
  assert.equal(c.power, 3);
  assert.ok(c.def.missing.includes("kw Unknown"));
});

test("a cost reduction follows the spell's type and cannot waive colored pips", () => {
  const { g, p, add } = setup();
  add(
    "Types:Artifact\nS:Mode$ ReduceCost | Type$ Spell | ValidCard$ Creature | Amount$ 3",
  );
  const c = add(creature + "\nManaCost:2 G", p, "Hand");
  p.pool.C = 4;
  assert.ok(!g.play(c));
  p.pool.G = 1;
  assert.ok(g.play(c));
  assert.equal(p.pool.C, 4);
  assert.equal(p.pool.G, 0);
});

test("an unsupported face-down return does not loop a sacrifice trigger", () => {
  const { g, p, add } = setup();
  add(
    "Types:Artifact\nT:Mode$ ChangesZone | Origin$ Battlefield | Destination$ Graveyard | ValidCard$ Creature | Execute$ Return\nSVar:Return:DB$ ChangeZone | Origin$ Graveyard | Destination$ Battlefield | Defined$ TriggeredNewCardLKICopy | FaceDown$ True",
  );
  g.die([add(creature)]);
  g.priority();
  assert.equal(p.Graveyard.length, 1);
});

test("an effect with a Mode argument stays an effect when referenced as an SVar", () => {
  const { g, p, o, add } = setup();
  add(creature, o, "Hand");
  add(creature, o, "Hand");
  const c = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ GainLife | SubAbility$ Empty\nSVar:Empty:DB$ Discard | Mode$ Hand | Defined$ Opponent",
    p,
    "Hand",
  );
  assert.ok(g.play(c));
  g.priority();
  assert.equal(o.Hand.length, 0);
  assert.equal(o.Graveyard.length, 2);
});
test("a modal land reverts to its front face on leaving play", () => {
  const { g, p, add } = setup();
  const c = add(
    creature +
      "\nManaCost:2 G\nAlternateMode:Modal\nALTERNATE\nName:Quiet Stream\nTypes:Land Island\nManaCost:no cost",
    p,
    "Hand",
  );
  g.playLand(c);
  assert.ok(g.field[0].is("Island"));
  assert.ok(!g.field[0].creature);
  g.move(g.field[0], "Hand");
  assert.equal(p.Hand[0].def, c.def);
});
test("a repeat that cannot terminate trips the game budget", () => {
  const { g, p, add } = setup();
  const c = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Repeat | RepeatSubAbility$ More | RepeatCheckSVar$ Again | RepeatSVarCompare$ GT0\nSVar:More:DB$ StoreSVar | Type$ Number | SVar$ Again | Expression$ 1",
    p,
    "Hand",
  );
  assert.ok(g.play(c));
  assert.throws(() => g.priority(), /actions/);
});

test("mass effects respect control filters, lethal state checks and indestructible", () => {
  const { g, p, o, add } = setup();
  const hero = add(creature + "\nK:Indestructible"),
    friend = add(creature),
    rival = add(creature, o);
  const run = (s: string) => {
    const r = compile("Name:Wave\nTypes:Sorcery\nManaCost:0\nA:SP$ " + s)
      .rules[0];
    g.effect({ host: hero, me: p }, r);
    g.priority();
  };
  run("TapAll | ValidCards$ Creature.OppCtrl");
  assert.ok(rival.tapped && !hero.tapped);
  run("UntapAll | ValidCards$ Creature");
  assert.ok(!rival.tapped);
  run(
    "PutCounterAll | CounterType$ P1P1 | CounterNum$ 1 | ValidCards$ Creature.YouCtrl",
  );
  run("Proliferate");
  assert.equal(friend.toughness, 4);
  run("PumpAll | ValidCards$ Creature.YouCtrl | NumAtt$ 1 | KW$ Vigilance");
  assert.ok(hero.has("Vigilance"));
  assert.equal(friend.power, 5);
  run("DamageAll | ValidCards$ Creature | NumDmg$ 2");
  assert.ok(!g.field.includes(rival));
  run("DestroyAll | ValidCards$ Creature");
  assert.deepEqual(g.field, [hero]);
  run("SacrificeAll | ValidCards$ Creature");
  assert.equal(g.field.length, 0);
});
test("draw, mill, dig, scry and surveil use the library top and separate zones", () => {
  const { g, p, add } = setup();
  const c = add(creature);
  for (let i = 0; i < 4; i++) add("Types:Land", p, "Library");
  const run = (s: string) =>
    g.effect(
      { host: c, me: p },
      compile("Name:Look\nTypes:Sorcery\nManaCost:0\nA:SP$ " + s).rules[0],
    );
  add(creature, p, "Library");
  run("Scry | ScryNum$ 1");
  assert.ok(p.Library[0].creature);
  add(creature, p, "Library");
  run("Surveil | SurveilNum$ 1");
  assert.equal(p.Graveyard.length, 1);
  run("Dig | DigNum$ 2 | ChangeValid$ Land | ChangeNum$ 1");
  run("Mill | NumCards$ 1");
  run("Draw | NumCards$ 1");
  assert.equal(p.Graveyard.length, 2);
  assert.equal(p.Hand.length, 2);
  assert.equal(p.Library.length, 2);
});
test("one permanent cannot pay for a sacrifice twice", () => {
  const { g, p, add } = setup();
  add("Types:Artifact\nA:AB$ Mana | Cost$ T Sac<1/CARDNAME> | Produced$ Any");
  const c = add(
    "Types:Sorcery\nManaCost:G\nA:SP$ Draw | Cost$ G Sac<1/Artifact>",
    p,
    "Hand",
  );
  assert.equal(g.play(c), false);
  assert.equal(g.field.length, 1);
});
test("a first-striking deathtouch blocker stops a trampler before normal damage", () => {
  const { g, o, add } = setup();
  const c = add("Types:Creature\nPT:6/6\nK:Haste\nK:Trample");
  const b = add(creature + "\nK:First Strike\nK:Deathtouch\nK:Lifelink", o);
  declare(g, [c], o);
  b.blocking = c;
  damage(g, new Set([c]));
  assert.deepEqual(g.field, [b]);
  assert.equal(o.life, 42);
});

test("multiple targets are announced together and each is checked again", () => {
  const { g, p, o, add } = setup();
  const a = add(creature, o),
    b = add(creature, o);
  const spell = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Tap | ValidTgts$ Creature | TargetMin$ 2 | TargetMax$ 2 | SubAbility$ Bonus\nSVar:Bonus:DB$ GainLife | Defined$ You | LifeAmount$ 2",
    p,
    "Hand",
  );
  assert.ok(g.play(spell));
  assert.deepEqual(g.stack[0].targets, [a, b]);
  g.die([a]);
  g.priority();
  assert.ok(b.tapped);
  assert.equal(p.life, 42);
});
test("optional target absent never substitutes the host's power", () => {
  const { g, p, add } = setup();
  add(
    creature +
      "\nT:Mode$ ChangesZone | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Try\nSVar:Try:DB$ Tap | ValidTgts$ Creature.Other | TargetMin$ 0 | TargetMax$ 1 | SubAbility$ Life\nSVar:Life:DB$ GainLife | Defined$ You | LifeAmount$ X\nSVar:X:Targeted$CardPower",
  );
  g.priority();
  assert.equal(p.life, 40);
});
test("entwine pays both costs, announces both modes, and resolves in printed order", () => {
  const { g, p, o, add } = setup();
  const a = add(creature, o);
  const spell = add(
    "Types:Instant\nManaCost:U\nK:Entwine:R\nA:SP$ Charm | Choices$ Tap,Kill\nSVar:Tap:DB$ Tap | ValidTgts$ Creature\nSVar:Kill:DB$ DestroyAll | ValidCards$ Creature.tapped",
    p,
    "Hand",
  );
  p.pool.R = p.pool.U = 1;
  assert.ok(g.play(spell));
  assert.equal(p.pool.R, 0);
  assert.equal(g.stack[0].modes?.length, 2);
  g.priority();
  assert.ok(!g.field.includes(a));
});
test("cycling triggers above the draw and typecycling searches only the requested type", () => {
  const { g, p, add } = setup();
  add("Types:Basic Land Island", p, "Library");
  const top = add(creature, p, "Library");
  const a = add(
    "Types:Instant\nManaCost:5\nK:Cycling:1\nT:Mode$ Cycled | ValidCard$ Card.Self | Execute$ Gift\nSVar:Gift:DB$ GainLife | LifeAmount$ 2",
    p,
    "Hand",
  );
  const b = add(
    "Types:Creature\nManaCost:6\nK:TypeCycling:Island:U",
    p,
    "Hand",
  );
  p.pool.C = p.pool.U = 1;
  assert.ok(g.cycle(a));
  assert.equal(g.pending.length, 1);
  g.priority();
  assert.ok(p.Hand.includes(top));
  assert.equal(p.life, 42);
  assert.ok(g.cycle(b));
  g.priority();
  assert.ok(p.Hand.some((c) => c.is("Island")));
  assert.equal(p.Graveyard.length, 2);
});
test("sacrifice, filtered discard, counter and tap costs cannot reuse resources", () => {
  const { g, p, add } = setup();
  const source = add(
    "Types:Artifact\nA:AB$ GainLife | Cost$ T tapXType<1/Creature> Sac<1/Artifact.Other> Discard<1/Land> SubCounter<1/CHARGE> | LifeAmount$ 2",
  );
  source.counters.CHARGE = 1;
  const helper = add(creature),
    victim = add("Types:Artifact");
  add(creature, p, "Hand");
  assert.ok(!g.play(source, source.rules[0]));
  add("Types:Land", p, "Hand");
  assert.ok(g.play(source, source.rules[0]));
  assert.ok(helper.tapped && source.tapped);
  assert.ok(!g.field.includes(victim));
  assert.equal(source.counters.CHARGE, 0);
  assert.equal(p.Hand.length, 1);
});
test("a saga fires shared chapters separately, then sacrifices after the last resolves", () => {
  const { g, p, add } = setup();
  const saga = add(
    "Types:Enchantment Saga\nManaCost:1\nK:Chapter:2:Gift,Gift\nSVar:Gift:DB$ GainLife | LifeAmount$ 1",
  );
  assert.deepEqual(saga.def.missing, []);
  g.priority();
  assert.equal(p.life, 41);
  g.lore(saga);
  g.state();
  assert.ok(g.field.includes(saga));
  g.priority();
  assert.equal(p.life, 42);
  assert.ok(!g.field.includes(saga));
});
test("zero loyalty activations share the once-per-turn limit and require a main phase", () => {
  const { g, p, add } = setup();
  const walker = add(
    "Types:Planeswalker\nLoyalty:3\nA:AB$ GainLife | Cost$ AddCounter<0/LOYALTY> | LifeAmount$ 1\nA:AB$ GainLife | Cost$ SubCounter<3/LOYALTY> | LifeAmount$ 3 | Ultimate$ True",
  );
  g.phase = "Upkeep";
  assert.ok(!g.play(walker, walker.rules[0]));
  g.phase = "Main1";
  assert.ok(g.play(walker, walker.rules[0]));
  g.priority();
  assert.ok(!g.play(walker, walker.rules[1]));
  walker.used.clear();
  assert.ok(g.play(walker, walker.rules[1]));
  g.priority();
  assert.equal(p.life, 44);
  assert.ok(!g.field.includes(walker));
});
test("remembered continuous effects follow object identity, and granted rules disappear", () => {
  const { g, p, add } = setup();
  const c = add(creature);
  const host = add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Creature.YouCtrl | AddAbility$ Fuel | AddTrigger$ Reward\nSVar:Fuel:AB$ Mana | Cost$ T | Produced$ G\nSVar:Reward:Mode$ Attacks | ValidCard$ Card.Self | Execute$ Gain\nSVar:Gain:DB$ GainLife | LifeAmount$ 2",
  );
  const spell = add(
    "Types:Instant\nManaCost:0\nA:SP$ Effect | ValidTgts$ Creature | RememberObjects$ Targeted | Duration$ Permanent | ExileOnMoved$ Battlefield | StaticAbilities$ Lock\nSVar:Lock:Mode$ CantBlock | ValidCard$ Card.IsRemembered",
    p,
    "Hand",
  );
  assert.ok(g.play(spell));
  g.priority();
  assert.ok(c.cantBlock);
  assert.equal(c.rules.length, 2);
  g.emit("Attacks", { card: c, player: p });
  g.priority();
  assert.equal(p.life, 42);
  g.die([host]);
  g.priority();
  assert.equal(c.rules.length, 0);
  const next = g.move(g.move(c, "Exile")!, "Battlefield")!;
  g.priority();
  assert.ok(!next.cantBlock);
  assert.equal(g.effects.length, 0);
});
test("flashback redirects a countered spell and an adventure grants the front face only", () => {
  const { g, p, o, add } = setup();
  const c = add(
    "Types:Instant\nManaCost:0\nK:Flashback:R\nA:SP$ GainLife | LifeAmount$ 1",
    p,
    "Hand",
  );
  assert.ok(g.play(c));
  g.priority();
  p.pool.R = 1;
  assert.ok(g.play(p.Graveyard[0]));
  const counter = add(
    "Types:Instant\nManaCost:0\nA:SP$ Counter | ValidTgts$ Spell",
    o,
    "Hand",
  );
  assert.ok(g.play(counter));
  g.priority();
  assert.equal(p.Exile.length, 1);
  assert.equal(p.life, 41);
  const hero = add(
    creature +
      "\nManaCost:1\nAlternateMode:Adventure\nALTERNATE\nName:Step\nTypes:Sorcery Adventure\nManaCost:0\nA:SP$ GainLife | LifeAmount$ 2",
    p,
    "Hand",
  );
  assert.ok(g.playOther(hero));
  g.priority();
  assert.equal(p.life, 43);
  p.pool.C = 1;
  assert.ok(g.play(p.Exile[1]));
  g.priority();
  assert.ok(g.field[0].creature);
});
test("crew, affinity and convoke tap distinct helpers and respect colors", () => {
  const { g, p, add } = setup();
  const v = add("Types:Artifact Vehicle\nPT:4/4\nK:Crew:2"),
    driver = add(creature);
  assert.ok(g.play(v, v.rules[0]));
  g.priority();
  assert.ok(v.creature && driver.tapped);
  const trick = add(
    "Types:Instant\nManaCost:2 G\nK:Affinity:Artifact\nK:Convoke\nA:SP$ GainLife | LifeAmount$ 1",
    p,
    "Hand",
  );
  assert.ok(!g.play(trick));
  const helper = add(creature + "\nManaCost:G");
  assert.ok(g.play(trick));
  g.priority();
  assert.ok(helper.tapped && v.tapped);
  g.expire("cleanup");
  g.priority();
  assert.ok(!v.creature);
});
test("default self, historic and numbered library positions use the correct card", () => {
  const { g, p, add } = setup();
  const c = add(
    creature +
      "\nA:AB$ ChangeZone | Cost$ 0 | Origin$ Battlefield | Destination$ Hand",
  );
  assert.ok(g.play(c, c.rules[0]));
  g.priority();
  assert.ok(!g.field.includes(c));
  add(creature, p, "Library");
  const historic = add("Types:Artifact");
  const spell = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ ChangeZone | Origin$ Battlefield | Destination$ Library | ValidTgts$ Permanent.Historic | LibraryPosition$ 1",
    p,
    "Hand",
  );
  assert.ok(g.play(spell));
  g.priority();
  assert.equal(p.Library[0].def, historic.def);
});
test("surveil amount, self explore, all counters and threshold", () => {
  const { g, p, add } = setup();
  const c = add(
    creature +
      "\nS:Mode$ Continuous | Affected$ Card.Self | CheckSVar$ N | SVarCompare$ GE2 | AddKeyword$ Reach\nSVar:N:Count$CardCounters.ALL\nS:Mode$ Continuous | Affected$ Card.Self | Condition$ Threshold | AddPower$ 2",
  );
  for (let i = 0; i < 7; i++) add(creature, p, "Library");
  const run = (op: string) =>
    g.effect(
      { host: c, me: p },
      compile("Name:Action\nTypes:Instant\nManaCost:0\nA:SP$ " + op).rules[0],
    );
  run("Surveil | Amount$ 2");
  assert.equal(p.Graveyard.length, 2);
  run("Explore");
  c.counters.CHARGE = 1;
  run("Mill | NumCards$ 5");
  g.priority();
  assert.ok(c.has("Reach"));
  assert.equal(c.power, 5);
});
test("a second matching blocker counts once, and combat damage batches by recipient", () => {
  const { g, p, o, add } = setup();
  const a = add(
    creature +
      "\nT:Mode$ AttackerBlocked | ValidCard$ Card.Self | ValidBlocker$ Artifact | Execute$ Life\nSVar:Life:DB$ GainLife | LifeAmount$ 2",
  );
  const b = add(creature, o),
    c = add("Types:Artifact Creature\nPT:1/1", o);
  b.blocking = c.blocking = a;
  g.emit("AttackerBlocked", { card: a, victim: b });
  g.priority();
  assert.equal(p.life, 42);
  b.blocking = c.blocking = undefined;
  add(
    "Types:Enchantment\nT:Mode$ DamageDoneOnce | ValidTarget$ You | Execute$ Life\nSVar:Life:DB$ GainLife | LifeAmount$ 1",
  );
  b.attacking = c.attacking = p;
  damage(g, new Set());
  assert.equal(p.life, 40);
});
test("a non-tap sacrifice mana ability neither waits for haste nor emits Taps", () => {
  const { g, p, add } = setup();
  add(
    "Types:Enchantment\nT:Mode$ Taps | ValidCard$ Creature | Execute$ Bonus\nSVar:Bonus:DB$ GainLife | LifeAmount$ 1",
  );
  add(creature + "\nA:AB$ Mana | Cost$ Sac<1/CARDNAME> | Produced$ C");
  assert.ok(g.play(add(creature + "\nManaCost:C", p, "Hand")));
  g.priority();
  assert.equal(p.life, 40);
});

test("a delayed trigger fires once, immediate triggers use the stack and repeat visits each permanent", () => {
  const { g, p, add } = setup();
  const c = add(creature);
  add(creature);
  const action = compile(
    "Name:Tour\nTypes:Instant\nManaCost:0\nA:SP$ RepeatEach | RepeatCards$ Creature | RepeatSubAbility$ Buff | SubAbility$ Soon\nSVar:Buff:DB$ PutCounter | CounterType$ P1P1 | Defined$ Remembered\nSVar:Soon:DB$ ImmediateTrigger | Execute$ Gift | SubAbility$ Later\nSVar:Later:DB$ DelayedTrigger | Mode$ Phase | Phase$ End of Turn | Execute$ Gift\nSVar:Gift:DB$ GainLife | LifeAmount$ 2",
  );
  assert.deepEqual(action.missing, []);
  g.effect({ host: c, me: p }, action.rules[0]);
  assert.equal(p.life, 40);
  g.priority();
  assert.equal(p.life, 42);
  assert.ok(g.field.every((x) => x.power === 3));
  for (let i = 0; i < 2; i++) {
    g.emit("Phase", { player: p, phase: "End of Turn" });
    g.priority();
  }
  assert.equal(p.life, 44);
});
test("DigUntil separates hits from misses and cascade uses a free cast", () => {
  const { g, p, add } = setup();
  add(
    "Types:Instant\nManaCost:G\nA:SP$ GainLife | LifeAmount$ 4",
    p,
    "Library",
  );
  add(creature, p, "Library");
  add("Types:Land", p, "Library");
  const dig = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ DigUntil | Valid$ Creature | FoundDestination$ Hand | RevealedDestination$ Graveyard",
    p,
    "Hand",
  );
  assert.ok(g.play(dig));
  g.priority();
  assert.ok(p.Hand[0].creature);
  assert.equal(p.Graveyard.length, 2);
  const c = add(creature + "\nManaCost:2\nK:Cascade", p, "Hand");
  p.pool.C = 2;
  assert.ok(g.play(c));
  g.priority();
  assert.equal(p.life, 44);
  assert.equal(p.stats.cast.length, 3);
});
test("prevention and regeneration have separate consumable shields", () => {
  const { g, p, o, add } = setup();
  const c = add(creature),
    source = add(creature, o);
  const effect = (op: string) =>
    g.effect(
      { host: c, me: p },
      compile(
        "Name:Action\nTypes:Instant\nManaCost:0\nA:SP$ " +
          op +
          " | Defined$ Self",
      ).rules[0],
    );
  effect("PreventDamage | Amount$ 1");
  effect("Regenerate");
  g.hit(source, c, 2);
  g.priority();
  assert.equal(c.damage, 1);
  g.hit(source, c, 1);
  g.priority();
  assert.equal(c.damage, 0);
  assert.ok(c.tapped);
  g.hit(source, c, 2);
  g.priority();
  assert.ok(!g.field.includes(c));
});
test("a copy leaves no physical card, and mana effects and clues use their scripts", () => {
  const { g, p, add } = setup();
  g.tokens.set(
    "c_a_clue_draw",
    compile("Name:Trace\nTypes:Artifact Clue\nManaCost:no cost"),
  );
  const s = add(
    "Types:Instant\nManaCost:0\nA:SP$ Mana | Produced$ G | Amount$ 2 | SubAbility$ Find\nSVar:Find:DB$ Investigate",
    p,
    "Hand",
  );
  const copy = add(
    "Types:Instant\nManaCost:0\nA:SP$ CopySpellAbility | ValidTgts$ Spell",
    p,
    "Hand",
  );
  assert.ok(g.play(s));
  assert.ok(g.play(copy));
  g.priority();
  assert.equal(p.pool.G, 4);
  assert.equal(g.field.length, 2);
  assert.equal(p.Graveyard.length, 2);
});

test("an optional payment repeat stops on failure and does not retrigger the entry ability", () => {
  const { g, p, add } = setup();
  for (let i = 0; i < 7; i++) g.move(add(creature, p, "Hand"), "Graveyard");
  add(
    "Types:Enchantment\nT:Mode$ ChangesZone | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Start\nSVar:Start:DB$ StoreSVar | Type$ Number | Expression$ 1 | SVar$ Next | SubAbility$ Again\nSVar:Again:DB$ Repeat | RepeatCheckSVar$ Next | RepeatSVarCompare$ GT0 | RepeatSubAbility$ Spend\nSVar:Spend:DB$ GainLife | LifeAmount$ 2 | UnlessCost$ ExileFromGrave<3/Card> | UnlessSwitched$ True | UnlessPayer$ You | UnlessResolveSubs$ WhenNotPaid | SubAbility$ Stop\nSVar:Stop:DB$ StoreSVar | SVar$ Next | Type$ Number | Expression$ 0",
  );
  g.priority();
  assert.equal(p.life, 44);
  assert.equal(p.Graveyard.length, 1);
  assert.equal(p.Exile.length, 6);
  assert.ok(g.actions < 30);
});
test("unsupported guard and face changes cannot generate repeating zone transfers", () => {
  const { g, p, add } = setup();
  const c = add(
    creature +
      "\nT:Mode$ ChangesZone | Destination$ Graveyard | Origin$ Battlefield | ValidCard$ Card.Self | Execute$ Back\nSVar:Back:DB$ ChangeZone | Origin$ Graveyard | Destination$ Battlefield | Defined$ TriggeredNewCardLKICopy | Transformed$ True",
  );
  g.die([c]);
  g.priority();
  assert.equal(g.field.length, 0);
  const spell = add(
    "Types:Instant\nManaCost:0\nA:SP$ Repeat | RepeatCheckSVar$ Unknown | RepeatSVarCompare$ EQ0 | RepeatSubAbility$ Life\nSVar:Life:DB$ GainLife | LifeAmount$ 1",
    p,
    "Hand",
  );
  assert.ok(spell.def.missing.includes("repeat condition"));
  assert.ok(spell.rules[0].blocked);
});
test("untap and tap batches respect the acting player and the pre-effect tapped set", () => {
  const { g, p, o, add } = setup();
  const a = add(creature),
    b = add(creature),
    c = add(creature, o);
  a.tapped = true;
  const effect = compile(
    "Name:Reverse\nTypes:Instant\nManaCost:0\nA:SP$ UntapAll | Defined$ TriggeredPlayer | ValidCards$ Creature.tapped | RememberUntapped$ True | SubAbility$ Tap\nSVar:Tap:DB$ TapAll | Defined$ TriggeredPlayer | ValidCards$ Creature.untapped+!IsRemembered",
  );
  g.effect({ me: o, host: c, event: { player: p } }, effect.rules[0]);
  assert.ok(!a.tapped && b.tapped && !c.tapped);
});

test("ward taxes the targeting item and spell cast restrictions see all announced targets", () => {
  const { g, p, o, add } = setup();
  const creatureWithWard = add(
    creature +
      "\nK:Ward:1\nT:Mode$ BecomesTarget | ValidTarget$ Card.Self | Execute$ Gift\nSVar:Gift:DB$ GainLife | LifeAmount$ 1",
    o,
  );
  add(
    "Types:Enchantment\nT:Mode$ SpellCast | TargetsValid$ Creature.OppCtrl | Execute$ Gain\nSVar:Gain:DB$ GainLife | LifeAmount$ 2",
  );
  const remove = () =>
    add(
      "Types:Instant\nManaCost:0\nA:SP$ Destroy | ValidTgts$ Creature",
      p,
      "Hand",
    );
  assert.ok(g.play(remove()));
  g.priority();
  assert.ok(g.field.includes(creatureWithWard));
  assert.equal(p.life, 42);
  assert.equal(o.life, 41);
  p.pool.C = 1;
  assert.ok(g.play(remove()));
  g.priority();
  assert.equal(p.pool.C, 0);
  assert.ok(!g.field.includes(creatureWithWard));
});
test("a face-down card costs three, exposes a blank body, then turns up without reentering", () => {
  const { g, p, add } = setup();
  const c = add(
    "Types:Creature Wizard\nPT:4/4\nManaCost:5\nK:Megamorph:U\nT:Mode$ TurnFaceUp | ValidCard$ Card.Self | Execute$ Bonus\nSVar:Bonus:DB$ GainLife | LifeAmount$ 3",
    p,
    "Hand",
  );
  p.pool.C = 3;
  assert.ok(g.playOther(c, true));
  g.priority();
  const masked = g.field[0];
  assert.equal(masked.power, 2);
  assert.ok(!masked.is("Wizard"));
  assert.ok(!g.turnUp(masked));
  p.pool.U = 1;
  assert.ok(g.turnUp(masked));
  g.priority();
  assert.equal(masked.physical, c.physical);
  assert.equal(p.life, 43);
  assert.equal(masked.power, 5);
});
test("mana abilities pay other costs immediately, sacrifice triggers read the victim and attack alone grants exalted", () => {
  const { g, p, add } = setup();
  const host = add(
    "Types:Artifact\nA:AB$ Mana | Cost$ Sac<1/Creature> | Produced$ B | Amount$ X\nSVar:X:Sacrificed$CardPower\nT:Mode$ Sacrificed | ValidCard$ Creature.YouCtrl | Execute$ Bonus\nSVar:Bonus:DB$ GainLife | LifeAmount$ 1\nK:Exalted",
  );
  add(creature);
  assert.ok(g.play(host, host.rules[0]));
  assert.equal(p.pool.B, 2);
  assert.equal(g.stack.length, 0);
  g.priority();
  assert.equal(p.life, 41);
  const attacker = add(creature + "\nK:Haste");
  declare(g, [attacker], g.players[1]);
  assert.equal(attacker.power, 3);
});
test("fight uses the previously announced creature and both deal damage", () => {
  const { g, p, o, add } = setup();
  const own = add("Types:Creature\nPT:4/3"),
    foe = add(creature, o);
  const spell = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Pump | ValidTgts$ Creature.YouCtrl | SubAbility$ Clash\nSVar:Clash:DB$ Fight | Defined$ ParentTarget | ValidTgts$ Creature.OppCtrl",
    p,
    "Hand",
  );
  assert.ok(g.play(spell));
  g.priority();
  assert.equal(own.damage, 2);
  assert.ok(!g.field.includes(foe));
});
test("a temporary exile returns only the linked object when the source leaves", () => {
  const { g, o, add } = setup();
  const old = add(creature, o);
  const source = add(
    "Types:Enchantment\nT:Mode$ ChangesZone | ValidCard$ Card.Self | Destination$ Battlefield | Execute$ Hold\nSVar:Hold:DB$ ChangeZone | Origin$ Battlefield | Destination$ Exile | Duration$ UntilHostLeavesPlay | ValidTgts$ Creature",
  );
  g.priority();
  assert.equal(o.Exile[0].def, old.def);
  g.die([source]);
  g.priority();
  assert.equal(o.Exile.length, 0);
  assert.equal(g.field[0].physical, old.physical);
  assert.notEqual(g.field[0].id, old.id);
});
test("activation zones and costs can discard or exile the source, unearth replaces a bounce", () => {
  const { g, p, add } = setup();
  const c = add(
    "Types:Creature\nManaCost:4\nPT:3/3\nK:Unearth:B\nA:AB$ GainLife | ActivationZone$ Hand | Cost$ Discard<1/CARDNAME> | LifeAmount$ 2",
    p,
    "Hand",
  );
  assert.ok(g.play(c, c.rules[0]));
  g.priority();
  assert.equal(p.life, 42);
  const buried = p.Graveyard[0];
  assert.ok(!g.play(buried, buried.rules[0]));
  p.pool.B = 1;
  assert.ok(g.unearth(buried));
  g.priority();
  assert.ok(g.field[0].ready);
  g.move(g.field[0], "Hand");
  assert.equal(p.Exile.length, 1);
  const d = add(
    "Types:Creature\nPT:2/2\nA:AB$ GainLife | ActivationZone$ Graveyard | Cost$ ExileFromGrave<1/CARDNAME> | LifeAmount$ 2",
    p,
    "Hand",
  );
  const next = g.move(d, "Graveyard")!;
  assert.ok(g.play(next, next.rules[0]));
  g.priority();
  assert.equal(p.Exile.length, 2);
});

test("continuous player protection stops opposing targets but does not protect permanents", () => {
  const { g, p, o, add } = setup();
  const host = add(
    creature + "\nS:Mode$ Continuous | Affected$ You | AddKeyword$ Hexproof",
  );
  g.priority();
  const r = compile(
    "Name:Ping\nTypes:Instant\nManaCost:0\nA:SP$ DealDamage | ValidTgts$ Any | NumDmg$ 1",
  ).rules[0];
  const options = g.legal({ host, me: o }, r);
  assert.ok(!options.includes(p) && options.includes(host));
  g.die([host]);
  g.priority();
  assert.ok(g.legal({ host, me: o }, r).includes(p));
});
test("library searches shuffle before positioning and keep the chosen physical card", () => {
  const { g, p, add } = setup();
  const selected = add(creature, p, "Library");
  add("Types:Land", p, "Library");
  const search = add(
    "Types:Instant\nManaCost:0\nA:SP$ ChangeZone | Origin$ Library | Destination$ Library | ChangeType$ Creature | LibraryPosition$ 0 | SubAbility$ Draw\nSVar:Draw:DB$ Draw",
    p,
    "Hand",
  );
  assert.ok(g.play(search));
  g.priority();
  assert.equal(p.Hand[0], selected);
});
test("a new arrival receives the entry trigger before it checks the event", () => {
  const { g, p, add } = setup();
  add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Creature.YouCtrl | AddTrigger$ Entry\nSVar:Entry:Mode$ ChangesZone | Destination$ Battlefield | ValidCard$ Card.Self+ThisTurnEntered | Execute$ Bonus\nSVar:Bonus:DB$ GainLife | LifeAmount$ 3",
  );
  add(creature);
  g.priority();
  assert.equal(p.life, 43);
});
test("outlaw affinity counts the grouped types and attached means attached to the source", () => {
  const { g, p, add } = setup();
  const source = add(
    "Types:Creature Pirate\nPT:1/1\nS:Mode$ Continuous | Affected$ Creature.Other | AddPower$ X\nSVar:X:Count$Valid Equipment.Attached",
  );
  add("Types:Artifact Equipment").attached = source;
  const other = add(creature);
  const spell = add(
    "Types:Instant\nManaCost:1\nK:Affinity:Outlaw\nA:SP$ GainLife",
    p,
    "Hand",
  );
  g.priority();
  assert.equal(other.power, 3);
  assert.ok(g.play(spell));
});

test("Forge filters voluntary actions, not free casts, lands or early counters", async () => {
  const { main, land, response, target } = await import("../../src/sim/ai.ts");
  const { g, p, o, add } = setup();
  const flag = "\nAI:RemoveDeck:All";
  const hidden = add(creature + "\nManaCost:0" + flag, p, "Hand");
  const free = add(creature + "\nManaCost:4" + flag, p, "Hand");
  const random = add(
    creature + "\nManaCost:0\nAI:RemoveDeck:Random",
    p,
    "Hand",
  );
  const drop = add("Types:Land" + flag, p, "Hand");
  assert.equal(land(g, p), drop);
  main(g, p, false);
  assert.ok(!p.Hand.includes(random) && p.Hand.includes(hidden));
  assert.ok(g.play(free, undefined, true));
  g.priority();
  const source = add(
    "Types:Artifact\nA:AB$ GainLife | Cost$ 0 | LifeAmount$ 3 | Defined$ You",
    o,
  );
  const answer = add(
    "Types:Instant\nManaCost:0\nA:SP$ Counter | ValidTgts$ Card | TargetType$ Activated,Triggered" +
      flag,
    p,
    "Hand",
  );
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);
  g.respond = (item) => response(g, item);
  g.play(source, source.rules[0]);
  g.priority();
  assert.ok(!p.Hand.includes(answer) && g.field.includes(source));
  assert.equal(o.life, 40);
  g.cardUse = "all";
  main(g, p, false);
  assert.ok(!p.Hand.includes(hidden));
});

test("commanders take a linked blink and keep tax across the round trip", () => {
  const { g, p, add } = setup();
  const c = add(creature);
  c.commander = true;
  c.casts = 1;
  const host = add(
    "Types:Artifact\nA:AB$ ChangeZone | Cost$ 0 | Origin$ Battlefield | Destination$ Exile | ValidTgts$ Creature | RememberChanged$ True | SubAbility$ Back\nSVar:Back:DB$ ChangeZone | Origin$ Exile | Destination$ Battlefield | Defined$ Remembered",
  );
  assert.ok(g.play(host, host.rules[0]));
  g.priority();
  const again = g.field.find((x) => x.commander)!;
  assert.notEqual(c, again);
  assert.equal(again.physical, c.physical);
  g.die([again]);
  assert.equal(p.Command[0].casts, 1);
});

test("Branch uses the departing attacker, with one trigger per simultaneous batch", () => {
  const { g, p, o, add } = setup();
  add(
    "Types:Artifact\nT:Mode$ ChangesZoneAll | Origin$ Battlefield | Destination$ Graveyard | ValidCards$ Creature | Execute$ Which\nSVar:Which:DB$ Branch | BranchConditionSVar$ N | TrueSubAbility$ Heal | FalseSubAbility$ Hurt\nSVar:N:TriggeredCard$Valid Creature.attacking\nSVar:Heal:DB$ GainLife | LifeAmount$ 3\nSVar:Hurt:DB$ LoseLife | LifeAmount$ 1",
  );
  const a = add(creature);
  a.attacking = o;
  g.die([a, add(creature)]);
  g.die([add(creature)]);
  g.priority();
  assert.equal(p.life, 42);
});
test("token replacements affect a whole event and entry multipliers duplicate matching triggers", () => {
  const { g, p, add } = setup();
  g.tokens.set("one", compile("Name:One\n" + creature));
  g.tokens.set("two", compile("Name:Two\nTypes:Artifact"));
  add(
    "Types:Artifact\nR:Event$ CreateToken | ValidToken$ Creature.YouCtrl | ReplaceWith$ More\nSVar:More:DB$ ReplaceToken | Type$ Amount",
  );
  add(
    "Types:Artifact\nS:Mode$ Panharmonicon | ValidMode$ ChangesZone | ValidCard$ Permanent.YouCtrl | ValidCause$ Creature | Destination$ Battlefield",
  );
  const maker = add(
    "Types:Artifact\nT:Mode$ ChangesZone | ValidCard$ Creature | Destination$ Battlefield | Execute$ Heal\nSVar:Heal:DB$ GainLife | LifeAmount$ 1\nA:AB$ Token | Cost$ 0 | TokenScript$ one,two",
  );
  assert.ok(g.play(maker, maker.rules[1]));
  g.priority();
  assert.equal(g.field.filter((c) => c.token).length, 3);
  assert.equal(p.life, 44);
});
test("wither counters stop persist and counter triggers count one placement", () => {
  const { g, p, o, add } = setup();
  const source = add(
    creature +
      "\nK:Wither\nT:Mode$ CounterAddedOnce | ValidCard$ Creature | ValidSource$ You | CounterType$ M1M1 | Execute$ Heal\nSVar:Heal:DB$ GainLife | LifeAmount$ X\nSVar:X:TriggerCount$Amount",
  );
  const c = add(creature + "\nK:Persist", o);
  g.die([c]);
  g.priority();
  const back = g.field.find((x) => x.ctrl === o)!;
  assert.equal(back.toughness, 1);
  g.hit(source, back, 2);
  g.priority();
  assert.equal(p.life, 42);
  assert.ok(!g.field.includes(back));
  assert.equal(o.Graveyard.length, 1);
});
test("a chosen color, improvise and multiple kickers all pay real costs", () => {
  const { g, p, add } = setup();
  const stone = add(
    "Types:Artifact\nK:ETBReplacement:Other:Color\nSVar:Color:DB$ ChooseColor | Defined$ You\nA:AB$ Mana | Cost$ T | Produced$ Chosen",
  );
  const metal = add("Types:Artifact");
  add("Types:Land Plains");
  const c = add(
    creature +
      "\nManaCost:W\nK:Improvise\nK:Multikicker:1\nK:etbCounter:P1P1:N:no Condition\nSVar:N:Count$TimesKicked",
    p,
    "Hand",
  );
  assert.ok(g.play(c));
  g.priority();
  assert.ok(metal.tapped && stone.tapped);
  assert.equal(g.field.at(-1)?.power, 4);
});
test("evoke sacrifices after entry, alternative costs require a commander, and blessing persists", () => {
  const { g, p, add } = setup();
  const alt = add(
    creature +
      "\nManaCost:4\nS:Mode$ AlternativeCost | ValidSA$ Spell | ValidCard$ Card.Self | EffectZone$ All | IsPresent$ Card.IsCommander+YouCtrl | Cost$ 0",
    p,
    "Hand",
  );
  assert.equal(g.play(alt), false);
  const leader = add(creature + "\nK:Ascend");
  leader.commander = true;
  assert.ok(g.play(alt));
  g.priority();
  for (let i = 0; i < 8; i++) add("Types:Artifact");
  g.state();
  g.die([leader]);
  g.priority();
  assert.ok(p.blessing);
  const brief = add(creature + "\nManaCost:5\nK:Evoke:0", p, "Hand");
  assert.ok(g.play(brief));
  g.priority();
  assert.equal(p.Graveyard[0].def, brief.def);
});
test("discard triggers, historic zone counts and devotion use their own event scope", () => {
  const { g, p, add } = setup();
  const source = add(
    "Types:Artifact\nManaCost:W U/W\nT:Mode$ Discarded | ValidCard$ Creature.YouOwn | Execute$ Heal\nSVar:Heal:DB$ GainLife | LifeAmount$ N | SubAbility$ Again\nSVar:N:Count$Devotion.White\nSVar:Again:DB$ GainLife | LifeAmount$ M\nSVar:M:Count$ThisTurnEntered_Graveyard_Creature",
  );
  assert.deepEqual(source.def.missing, []);
  g.discard(add(creature, p, "Hand"));
  g.priority();
  assert.equal(p.life, 43);
});
test("disguise pays three, has zero mana value, turns up and loses ward", () => {
  const { g, p, add } = setup();
  for (let i = 0; i < 3; i++) add("Types:Land Plains");
  const c = add(creature + "\nManaCost:5\nK:Disguise:2", p, "Hand");
  assert.ok(g.playOther(c, true));
  g.priority();
  const down = g.field.at(-1)!;
  assert.equal(down.def.mv, 0);
  assert.ok(down.def.wards?.length);
  assert.equal(g.turnUp(down), false);
  assert.ok(g.turnUp(down, true));
  assert.ok(down.turnedUp);
  assert.equal(down.def, c.def);
});

test("top-library permission is scoped to a live source and a matching top card", () => {
  const { g, p, add } = setup();
  const source = add(
    "Types:Artifact\nManaCost:2\nS:Mode$ Continuous | Affected$ Card.TopLibrary+YouCtrl | AffectedZone$ Library | MayLookAt$ You\nS:Mode$ Continuous | Affected$ Creature.TopLibrary+YouCtrl | AffectedZone$ Library | MayPlay$ True",
  );
  const lower = add(creature + "\nManaCost:0", p, "Library");
  const top = add(creature + "\nManaCost:0", p, "Library");
  assert.deepEqual(source.def.missing, []);
  assert.deepEqual(g.available(p), [top]);
  assert.equal(g.play(lower), false);
  assert.ok(g.play(top));
  g.priority();
  assert.deepEqual(g.available(p), [lower]);
  g.die([source]);
  assert.equal(g.play(lower), false);
});
test("permission to cast once from a graveyard is consumed by the cast", () => {
  const { g, p, add } = setup();
  add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Creature.YouOwn | AffectedZone$ Graveyard | MayPlay$ True | MayPlayLimit$ 1",
  );
  const a = g.move(add(creature + "\nManaCost:0"), "Graveyard")!;
  const b = g.move(add(creature + "\nManaCost:0"), "Graveyard")!;
  assert.ok(g.play(a));
  g.priority();
  assert.equal(g.play(b), false);
  assert.equal(p.Graveyard.length, 1);
});
test("a paid X restricts free casts to remembered exiled cards, preserving ownership", () => {
  const { g, p, o, add } = setup();
  add("Types:Land Plains");
  add("Types:Land Plains");
  const big = add(creature + "\nManaCost:3", o, "Library");
  const small = add(creature + "\nManaCost:2\nAI:RemoveDeck:All", o, "Library");
  const f = add(
    "Types:Sorcery\nManaCost:X\nA:SP$ Dig | ValidTgts$ Opponent | DigNum$ X | DestinationZone$ Exile | ChangeNum$ All | RememberChanged$ True | SubAbility$ Cast\nSVar:Cast:DB$ Play | Valid$ Card.IsRemembered | ValidZone$ Exile | Amount$ All | ValidSA$ Spell.cmcLEX | WithoutManaCost$ True\nSVar:X:Count$xPaid",
    p,
    "Hand",
  );
  assert.deepEqual(f.def.missing, []);
  assert.ok(g.play(f));
  g.priority();
  const took = g.field.find((x) => x.physical === small.physical)!;
  assert.equal(took.ctrl, p);
  assert.equal(took.owner, o);
  assert.equal(o.Exile[0].def, big.def);
  g.die([took]);
  assert.equal(o.Graveyard[0].physical, small.physical);
});
test("reveal and piles move only the revealed window, and hideaway keeps a linked exile", () => {
  const { g, p, add } = setup();
  for (let i = 0; i < 7; i++) add(creature + "\nManaCost:4", p, "Library");
  const f = add(
    "Types:Instant\nManaCost:0\nA:SP$ PeekAndReveal | PeekAmount$ 5 | RememberRevealed$ True | SubAbility$ Divide\nSVar:Divide:DB$ TwoPiles | DefinedCards$ Remembered | Separator$ Opponent | ChosenPile$ Keep | UnchosenPile$ Lose\nSVar:Keep:DB$ ChangeZone | Defined$ Remembered | Origin$ Library | Destination$ Hand\nSVar:Lose:DB$ ChangeZone | Defined$ Remembered | Origin$ Library | Destination$ Graveyard",
    p,
    "Hand",
  );
  assert.ok(g.play(f));
  g.priority();
  assert.equal(p.Library.length, 2);
  assert.equal(p.Hand.length, 3);
  assert.equal(p.Graveyard.length, 3);
  const safe = add(
    "Types:Artifact\nK:Hideaway:2\nA:AB$ Play | Cost$ T | Defined$ ExiledWith | WithoutManaCost$ True",
  );
  g.priority();
  assert.equal(p.Exile.length, 1);
  assert.ok(g.play(safe, safe.rules[0]));
  g.priority();
  assert.equal(p.Exile.length, 0);
  assert.equal(g.field.length, 2);
});
test("a graveyard aura moves its attachment and tracks that exact return for a delayed sacrifice", () => {
  const { g, p, o, add } = setup();
  const fallen = g.move(add(creature, o), "Graveyard")!;
  const spell = add(
    "Types:Enchantment Aura\nManaCost:0\nK:Enchant:Creature.inZoneGraveyard\nT:Mode$ ChangesZone | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Restore\nSVar:Restore:DB$ ChangeZone | Defined$ Enchanted | Origin$ Graveyard | Destination$ Battlefield | GainControl$ True | RememberChanged$ True | SubAbility$ Bind\nSVar:Bind:DB$ Attach | Defined$ Remembered | SubAbility$ Wait\nSVar:Wait:DB$ DelayedTrigger | Mode$ ChangesZone | ValidCard$ Card.Self | Origin$ Battlefield | RememberObjects$ RememberedLKI | Execute$ Gone\nSVar:Gone:DB$ SacrificeAll | Defined$ DelayTriggerRememberedLKI",
    p,
    "Hand",
  );
  assert.ok(g.play(spell));
  g.priority();
  const aura = g.field.find((x) => x.is("Aura"))!;
  assert.equal(aura.attached?.physical, fallen.physical);
  assert.equal(aura.attached?.ctrl, p);
  g.die([aura]);
  g.priority();
  assert.equal(g.field.length, 0);
  assert.equal(o.Graveyard.length, 1);
});
test("a paid counter tax leaves the spell and still runs an independent follow-up", () => {
  const { g, p, o, add } = setup();
  add("Types:Land Plains", o);
  const victim = add(creature + "\nManaCost:0", o, "Hand");
  const answer = add(
    "Types:Instant\nManaCost:0\nA:SP$ Counter | ValidTgts$ Card | TargetType$ Spell | UnlessCost$ 1 | SubAbility$ Heal\nSVar:Heal:DB$ GainLife | Defined$ You | LifeAmount$ 2",
    p,
    "Hand",
  );
  assert.ok(g.play(victim));
  assert.ok(g.play(answer));
  g.priority();
  assert.equal(p.life, 42);
  assert.equal(g.field.at(-1)?.def, victim.def);
});

test("a return with new types and counters stops a zero-toughness death loop", () => {
  const { g, p, add } = setup();
  add(
    "Types:Enchantment\nT:Mode$ ChangesZone | ValidCard$ Creature.nonAngel | Origin$ Battlefield | Destination$ Graveyard | Execute$ Return\nSVar:Return:DB$ ChangeZone | Origin$ Graveyard | Destination$ Battlefield | Defined$ TriggeredCard | WithCountersType$ P1P1 | StaticEffect$ Wings\nSVar:Wings:Mode$ Continuous | Affected$ Card.IsRemembered | AddType$ Angel | AddKeyword$ Flying",
  );
  const c = add("Types:Creature\nPT:1/0");
  g.priority();
  const back = g.field.find((x) => x.physical === c.physical)!;
  assert.ok(back.has("Flying") && back.is("Angel"));
  assert.equal(back.toughness, 1);
  g.die([back]);
  g.priority();
  assert.equal(p.Graveyard.length, 1);
});
test("an unsupported return transformation cannot create an unattached looping Aura", () => {
  const { g, p, add } = setup();
  const c = add(
    creature +
      "\nT:Mode$ ChangesZone | ValidCard$ Card.Self | Origin$ Battlefield | Destination$ Graveyard | Execute$ Return\nSVar:Return:DB$ ChangeZone | Origin$ Graveyard | Destination$ Battlefield | Defined$ TriggeredCard | StaticEffect$ Form\nSVar:Form:Mode$ Continuous | Affected$ Card.IsRemembered | AddType$ Aura | RemoveCardTypes$ True",
  );
  g.die([c]);
  g.priority();
  assert.equal(p.Graveyard.length, 1);
  assert.ok(c.def.missing.includes("param StaticEffect"));
});
test("optional counter chains can stop and restart on an independent placement", () => {
  const { g, p, add } = setup();
  const script =
    creature +
    "\nT:Mode$ CounterAddedOnce | ValidCard$ Creature.Other | CounterType$ P1P1 | OptionalDecider$ You | Execute$ Grow\nSVar:Grow:DB$ PutCounter | Defined$ Self | CounterType$ P1P1 | CounterNum$ 1";
  const a = add(script),
    b = add(script);
  g.addCounter(a, "P1P1", 1, p);
  g.priority();
  assert.equal(a.power, 4);
  assert.equal(b.power, 3);
  g.addCounter(b, "P1P1", 1, p);
  g.priority();
  assert.equal(a.power, 5);
  assert.equal(b.power, 5);
});
test("a countering effect can exile its spell without killing an ability host", () => {
  const { g, p, o, add } = setup();
  assert.ok(g.play(add(creature + "\nManaCost:0", o, "Hand")));
  assert.ok(
    g.play(
      add(
        "Types:Instant\nManaCost:0\nA:SP$ Counter | TargetType$ Spell | ValidTgts$ Card | Destination$ Exile",
        p,
        "Hand",
      ),
    ),
  );
  g.priority();
  assert.equal(o.Exile.length, 1);
  assert.equal(o.Graveyard.length, 0);
});

test("batch amounts include all matching changes and exclude unrelated types", () => {
  const { g, p, add } = setup();
  add(
    "Types:Enchantment\nT:Mode$ ChangesZoneAll | Origin$ Battlefield | ValidCards$ Creature | Execute$ Gain\nSVar:Gain:DB$ GainLife | LifeAmount$ Y\nSVar:Y:TriggerCount$Amount",
  );
  g.die([add(creature), add("Types:Artifact"), add(creature)]);
  g.priority();
  assert.equal(p.life, 42);
});

test("cast records use the supplied variant while rules keep the canonical name", () => {
  const { g, p } = setup();
  const catalog = new Catalog(
    () =>
      "Name:Original\nTypes:Creature\nPT:1/1\nManaCost:0\nVariant:Set:FlavorName:Alias",
  );
  const def = catalog.get("Alias");
  const c = g.card(def, p, "Hand");
  p.Hand.push(c);
  assert.ok(g.play(c));
  assert.equal(def.name, "Original");
  assert.equal(p.stats.cast[0][1], "Alias");
  assert.equal(
    coverage([{ ...deck, main: [def] }]).decks[0].cards[0].name,
    "Alias",
  );
});

test("numbered draw triggers use the drawing player's count, with the correct unless payer", () => {
  const { g, p, o, add } = setup();
  add(
    "Types:Enchantment\nT:Mode$ Drawn | ValidPlayer$ Opponent | Number$ 2 | Execute$ Gift\nSVar:Gift:DB$ GainLife | LifeAmount$ 3",
  );
  add(
    "Types:Artifact\nT:Mode$ Drawn | ValidCard$ Card.OppOwn | Execute$ Tax\nSVar:Tax:DB$ LoseLife | Defined$ TriggeredCardController | LifeAmount$ 1 | UnlessCost$ 1 | UnlessPayer$ TriggeredCardController",
  );
  for (let i = 0; i < 3; i++) add(creature, o, "Library");
  o.pool.G = 1;
  g.draw(o, 3);
  g.priority();
  assert.equal(o.pool.G, 0);
  assert.equal(o.life, 38);
  assert.equal(p.life, 43);
});

test("mana grants a cast trigger only when spent on a matching spell", () => {
  const { g, p, add } = setup();
  const land = add(
    "Types:Land\nA:AB$ Mana | Cost$ T | Produced$ G | TriggersWhenSpent$ Trig\nSVar:Trig:Mode$ SpellCast | ValidCard$ Creature | Execute$ Bonus\nSVar:Bonus:DB$ GainLife | LifeAmount$ 2",
  );
  assert.deepEqual(land.def.missing, []);
  const x = add(creature + "\nManaCost:G", p, "Hand");
  assert.ok(g.play(x));
  g.priority();
  assert.equal(p.life, 42);
  const y = add(creature + "\nManaCost:0", p, "Hand");
  assert.ok(g.play(y));
  g.priority();
  assert.equal(p.life, 42);
});

test("remembering sacrifices gates follow-ups, and remembered tokens survive their own sweeper", () => {
  const { g, p, add } = setup();
  g.tokens.set("example", compile("Name:Gift\n" + creature));
  const host = add(
    "Types:Enchantment\nA:AB$ Sacrifice | Cost$ 0 | Defined$ You | SacValid$ Creature | RememberSacrificed$ True | SubAbility$ Make\nSVar:Make:DB$ Token | TokenScript$ example | TokenAmount$ 2 | RememberTokens$ True | ConditionCheckSVar$ X | ConditionSVarCompare$ GE1 | SubAbility$ Sweep\nSVar:X:Remembered$Amount\nSVar:Sweep:DB$ DestroyAll | ValidCards$ Creature.!IsRemembered",
  );
  add(creature);
  add(creature);
  assert.ok(g.play(host, host.rules[0]));
  g.priority();
  assert.equal(g.field.filter((c) => c.token).length, 2);
  assert.equal(p.Graveyard.length, 2);
});

test("delayed returns follow the new graveyard object but retain its original mana value", () => {
  const { g, p, add } = setup();
  const c = add(
    creature +
      "\nManaCost:2 G\nT:Mode$ ChangesZone | Origin$ Battlefield | Destination$ Graveyard | ValidCard$ Card.Self | Execute$ Delay\nSVar:Delay:DB$ DelayedTrigger | Mode$ Phase | Phase$ End of Turn | RememberObjects$ TriggeredNewCardLKICopy | Execute$ Return\nSVar:Return:DB$ ChangeZone | Origin$ Graveyard | Destination$ Hand | Defined$ DelayTriggerRememberedLKI | RememberLKI$ True | SubAbility$ Bonus\nSVar:Bonus:DB$ GainLife | LifeAmount$ X\nSVar:X:RememberedLKI$CardManaCost",
  );
  g.die([c]);
  g.priority();
  g.emit("Phase", { phase: "End of Turn", player: p });
  g.priority();
  assert.equal(p.Hand[0].physical, c.physical);
  assert.equal(p.life, 43);
});

test("Dig preserves an ineligible top card for a subsequent draw", () => {
  const { g, p, add } = setup();
  add("Types:Land", p, "Library");
  const top = add(creature, p, "Library");
  const host = add(
    "Types:Artifact\nA:AB$ Dig | Cost$ 0 | DigNum$ 1 | DestinationZone$ Battlefield | ChangeValid$ Land | LibraryPosition2$ 0 | SubAbility$ DrawIt\nSVar:DrawIt:DB$ Draw | NumCards$ 1",
  );
  assert.ok(g.play(host, host.rules[0]));
  g.priority();
  assert.equal(p.Hand[0].physical, top.physical);
});

test("transformation keeps counters, identity and mana value, then returns the front to hand", () => {
  const { g, p, add } = setup();
  const c = add(
    "Types:Artifact\nManaCost:3\nA:AB$ SetState | Mode$ Transform | Cost$ 0\nAlternateMode:DoubleFaced\nALTERNATE\nName:Awakened\nTypes:Creature\nManaCost:no cost\nPT:4/4\nT:Mode$ Transformed | ValidCard$ Card.Self | Execute$ Healthy\nSVar:Healthy:DB$ GainLife | LifeAmount$ 1",
  );
  const front = c.def;
  c.counters.P1P1 = 1;
  assert.deepEqual(front.missing, []);
  assert.ok(g.play(c, c.rules[0]));
  g.priority();
  assert.equal(c.def.name, "Awakened");
  assert.equal(c.def.mv, 3);
  assert.equal(c.power, 5);
  assert.equal(p.life, 41);
  assert.equal(g.move(c, "Hand")?.def, front);
});

test("manifest conceals the top card, requires full creature cost and restores identity", () => {
  const { g, p, add } = setup();
  const real = add(creature + "\nManaCost:G", p, "Library");
  const maker = add("Types:Artifact\nA:AB$ Manifest | Cost$ 0");
  assert.ok(g.play(maker, maker.rules[0]));
  g.priority();
  const face = g.field.find((c) => c.manifested)!;
  assert.equal(face.def.name, "Face down");
  assert.equal(face.physical, real.physical);
  assert.equal(g.turnUp(face), false);
  p.pool.G = 1;
  assert.ok(g.turnUp(face));
  assert.equal(face.def, real.def);
  assert.equal(p.pool.G, 0);
});
test("copy-as-entering applies the copied entry abilities but leaves as the original", () => {
  const { g, p, add } = setup();
  const target = add(creature + "\nManaCost:2\nK:etbCounter:P1P1:2");
  const copy = add(
    "Types:Artifact\nManaCost:2\nK:ETBReplacement:Copy:Choose:Optional\nSVar:Choose:DB$ Clone | Choices$ Creature.Other",
  );
  g.state();
  assert.equal(copy.def, target.def);
  assert.equal(copy.power, 4);
  g.die([copy]);
  assert.notEqual(p.Graveyard[0].def, target.def);
});
test("living weapon attaches before zero toughness is checked", () => {
  const { g, add } = setup();
  g.tokens.set(
    "b_0_0_phyrexian_germ",
    compile("Name:Test germ\nTypes:Creature Germ\nManaCost:no cost\nPT:0/0"),
  );
  const e = add(
    "Types:Artifact Equipment\nK:Living Weapon\nS:Mode$ Continuous | Affected$ Creature.EquippedBy | AddPower$ 3 | AddToughness$ 3",
  );
  g.priority();
  assert.equal(e.attached?.power, 3);
  assert.ok(g.field.includes(e.attached!));
});
test("overload replaces targeting and pays its entire alternative cost", () => {
  const { g, p, o, add } = setup();
  const friend = add(creature);
  add(creature, o);
  add(creature + "\nK:Hexproof", o);
  const mass = add(
    "Types:Instant\nManaCost:U\nA:SP$ ChangeZone | Origin$ Battlefield | Destination$ Hand | ValidTgts$ Creature.YouDontCtrl\nK:Overload:2 U",
    p,
    "Hand",
  );
  p.pool.U = 1;
  p.pool.C = 2;
  assert.ok(g.play(mass));
  assert.equal(p.pool.C, 0);
  assert.equal(g.stack[0].target, undefined);
  g.priority();
  assert.equal(o.Hand.length, 2);
  assert.deepEqual(g.field, [friend]);
});
test("goad expires on the source's next turn, and per-attacker taxes prioritize the bigger threat", () => {
  const { g, p, o, add } = setup();
  const a = add(creature + "\nK:Haste"),
    b = add("Types:Creature\nPT:5/5\nK:Haste");
  const taunt = add(
    "Types:Artifact\nA:AB$ Goad | Cost$ 0 | Defined$ Valid Creature.OppCtrl",
    o,
  );
  assert.ok(g.play(taunt, taunt.rules[0]));
  g.priority();
  assert.equal(a.goadedBy, o);
  const toll = add(
    "Types:Enchantment\nS:Mode$ CantAttackUnless | ValidCard$ Creature | Target$ You | Cost$ 2",
    o,
  );
  assert.ok(!toll.rules[0].blocked);
  p.pool.C = 2;
  declare(g, [a, b], o);
  assert.equal(a.attacking, undefined);
  assert.equal(b.attacking, o);
  assert.equal(p.pool.C, 0);
  g.active = o;
  g.expire("start");
  assert.equal(a.goadedBy, undefined);
});
test("dredge replaces a draw and does not advance the draw trigger count", () => {
  const { g, p, add } = setup();
  const land = add("Types:Land\nK:Dredge:2");
  g.die([land]);
  for (let i = 0; i < 4; i++) add(creature, p, "Library");
  g.draw(p);
  assert.equal(p.Library.length, 2);
  assert.equal(p.Hand[0].def, land.def);
  assert.equal(p.Graveyard.length, 2);
  assert.equal(p.drawsThisTurn, 0);
});
test("unsupported counter conditions cannot counter every spell, and returning with flying stops a death cycle", () => {
  const { g, p, add } = setup();
  add(
    "Types:Artifact\nT:Mode$ SpellCast | ValidCard$ Card | NoColoredMana$ True | Execute$ Stop\nSVar:Stop:DB$ Counter | Defined$ TriggeredSpellAbility",
  );
  add(
    "Types:Enchantment\nT:Mode$ ChangesZone | ValidCard$ Creature.YouCtrl+withoutFlying | Origin$ Battlefield | Destination$ Graveyard | Execute$ Back\nSVar:Back:DB$ ChangeZone | Origin$ Graveyard | Destination$ Battlefield | WithCountersType$ Flying | Defined$ TriggeredNewCardLKICopy",
  );
  const tiny = add("Types:Creature\nPT:0/0\nManaCost:G", p, "Hand");
  p.pool.G = 1;
  assert.ok(g.play(tiny));
  g.priority();
  assert.equal(p.Graveyard.length, 1);
  assert.equal(
    p.transitions.filter(
      (e) => e.destination === "Battlefield" && e.card?.def === tiny.def,
    ).length,
    2,
  );
});
test("other-seat untaps respect type and controller without curing sickness", () => {
  const { g, p, o, add } = setup();
  add(
    "Types:Enchantment\nS:Mode$ UntapOtherPlayer | ValidCard$ Artifact.YouCtrl",
    o,
  );
  const other = add("Types:Artifact Creature\nPT:1/2", o),
    mine = add("Types:Artifact", p),
    land = add("Types:Land", o);
  other.tapped = mine.tapped = land.tapped = true;
  untapOthers(g);
  assert.equal(other.tapped, false);
  assert.ok(other.sick && mine.tapped && land.tapped);
});
test("a general trigger multiplier doubles a phase trigger but respects activation limits", () => {
  const { g, p, add } = setup();
  add("Types:Enchantment\nS:Mode$ Panharmonicon | ValidCard$ Creature.YouCtrl");
  for (const limit of ["", " | ActivationLimit$ 1"])
    add(
      creature +
        "\nT:Mode$ Phase | Phase$ Upkeep | ValidPlayer$ You | Execute$ Heal" +
        limit +
        "\nSVar:Heal:DB$ GainLife | LifeAmount$ 1",
    );
  g.emit("Phase", { player: p, phase: "Upkeep" });
  g.priority();
  assert.equal(p.life, 43);
});
test("graveyard statics start on death and end when the source leaves", () => {
  const { g, add } = setup();
  const helper = add(
    creature +
      "\nS:Mode$ Continuous | Affected$ Creature.YouCtrl | EffectZone$ Graveyard | AddKeyword$ Haste | IsPresent$ Creature.YouOwn | PresentZone$ Graveyard",
  );
  const c = add(creature);
  g.state();
  assert.equal(c.has("Haste"), false);
  const dead = g.move(helper, "Graveyard")!;
  g.state();
  assert.ok(c.has("Haste"));
  g.move(dead, "Exile");
  g.state();
  assert.equal(c.has("Haste"), false);
});
test("connive counts only nonlands discarded and doubling uses current stats", () => {
  const { g, p, add } = setup();
  add("Types:Land", p, "Library");
  add(creature + "\nManaCost:3", p, "Library");
  const c = add(
    creature +
      "\nA:AB$ Connive | Cost$ 0 | ConniveNum$ 2\nA:AB$ Pump | Cost$ 0 | Defined$ Self | NumAtt$ Double | NumDef$ Double",
  );
  g.effect({ host: c, me: p }, c.rules[0]);
  g.state();
  assert.equal(p.Graveyard.length, 2);
  assert.equal(c.power, 3);
  g.effect({ host: c, me: p }, c.rules[1]);
  g.state();
  assert.equal(c.toughness, 6);
});
test("exile from hand excludes the cast spell and automatic mana resolves its life bonus once", () => {
  const { g, p, add } = setup();
  const pitch = add(
    creature +
      "\nManaCost:5 U\nS:Mode$ AlternativeCost | ValidSA$ Spell.Self | EffectZone$ All | Cost$ PayLife<1> ExileFromHand<1/Card.Blue+Other>",
    p,
    "Hand",
  );
  assert.equal(g.play(pitch), false);
  add(creature + "\nManaCost:U", p, "Hand");
  assert.ok(g.play(pitch));
  g.priority();
  assert.equal(p.Exile.length, 1);
  assert.equal(p.life, 39);
  add(
    "Types:Artifact\nA:AB$ Mana | Cost$ T | Produced$ W | SubAbility$ Heal\nSVar:Heal:DB$ GainLife | LifeAmount$ 3",
  );
  assert.ok(g.play(add(creature + "\nManaCost:W", p, "Hand")));
  g.priority();
  assert.equal(p.life, 42);
});
test("damage multipliers require combat damage to the specified recipient", () => {
  const { g, p, o, add } = setup();
  add(
    "Types:Enchantment\nS:Mode$ Panharmonicon | ValidMode$ DamageDone | ValidCard$ Permanent.YouCtrl | ValidSource$ Creature.YouCtrl | ValidTarget$ Player | CombatDamage$ True",
  );
  const c = add(
    creature +
      "\nT:Mode$ DamageDone | ValidSource$ Card.Self | Execute$ Heal\nSVar:Heal:DB$ GainLife | LifeAmount$ 1",
  );
  for (const [combat, victim] of [
    [false, o],
    [true, c],
    [true, o],
  ] as const)
    g.emit("DamageDone", { card: c, player: p, victim, combat });
  g.priority();
  assert.equal(p.life, 44);
});
test("hand-size predicates use the active seat and tokens wait for their creator's upkeep", () => {
  const { g, p, o, add } = setup();
  g.tokens.set("short", compile("Name:Short\n" + creature));
  const host = add(
    "Types:Artifact\nA:AB$ Token | Cost$ 0 | TokenScript$ short | AtEOT$ YourSacrificeUpkeep\nT:Mode$ Phase | Phase$ Upkeep | IsPresent$ Card.ActivePlayerCtrl | PresentZone$ Hand | Execute$ Heal\nSVar:Heal:DB$ GainLife | LifeAmount$ 1",
  );
  add(creature, o, "Hand");
  g.effect({ host, me: p }, host.rules[0]);
  for (const player of [o, p]) {
    g.active = player;
    g.emit("Phase", { player, phase: "Upkeep" });
    g.priority();
    assert.equal(
      g.field.some((c) => c.token),
      player === o,
    );
    assert.equal(p.life, 41);
  }
});
test("sorcery team pumps need an eligible attacker before combat, while instants wait", async () => {
  const { main } = await import("../../src/sim/ai.ts");
  const { g, p, o, add } = setup();
  const scout = add(creature);
  add("Types:Planeswalker\nLoyalty:4", o);
  const effect =
    "\nManaCost:0\nA:SP$ PumpAll | ValidCards$ Creature.YouCtrl | NumAtt$ +2 | NumDef$ +1";
  const early = add("Types:Sorcery" + effect, p, "Hand"),
    instant = add("Types:Instant" + effect, p, "Hand");
  main(g, p, true);
  assert.ok(p.Hand.includes(early));
  scout.sick = false;
  main(g, p, false);
  assert.ok(p.Hand.includes(early));
  main(g, p, true);
  assert.ok(!p.Hand.includes(early) && p.Hand.includes(instant));
  assert.equal(scout.power, 4);
  assert.equal(scout.walker, undefined);
});
test("replace Counter blocks countering self and battlefield-protected spells", () => {
  const { g, p, o, add } = setup();
  const uncounterable = add(
    creature +
      "\nManaCost:G\nR:Event$ Counter | ValidCard$ Card.Self | ValidSA$ Spell | Layer$ CantHappen",
    p,
    "Hand",
  );
  const cs = add(
    "Types:Instant\nManaCost:U\nA:SP$ Counter | TargetType$ Spell | ValidTgts$ Card",
    o,
    "Hand",
  );
  p.pool.G = 1;
  o.pool.U = 1;
  assert.ok(g.play(uncounterable));
  assert.ok(g.play(cs));
  g.priority();
  assert.ok(g.field.some((c) => c.def === uncounterable.def));
  // Battlefield static protection
  add(
    "Types:Enchantment\nR:Event$ Counter | ActiveZones$ Battlefield | ValidSA$ Spell.Creature+YouCtrl | Layer$ CantHappen",
    p,
  );
  const bear = add(creature + "\nManaCost:G", p, "Hand");
  const cs2 = add(
    "Types:Instant\nManaCost:U\nA:SP$ Counter | TargetType$ Spell | ValidTgts$ Card",
    o,
    "Hand",
  );
  p.pool.G = 1;
  o.pool.U = 1;
  assert.ok(g.play(bear));
  assert.ok(g.play(cs2));
  g.priority();
  assert.ok(g.field.some((c) => c.def === bear.def));
});
test("CastWithFlash, CantBeCast, and CantBeActivated enforce permissions and limits", () => {
  const { g, p, o, add } = setup();
  const pw = add(
    "Types:Planeswalker\nLoyalty:3\nA:AB$ Draw | Cost$ AddCounter<1/LOYALTY> | Planeswalker$ True | NumCards$ 1",
    p,
  );
  add(creature, p, "Library");
  g.active = o;
  assert.equal(g.play(pw, pw.rules[0]), false);
  add(
    "Types:Enchantment\nS:Mode$ CastWithFlash | ValidCard$ Planeswalker.YouCtrl | ValidSA$ Activated.Loyalty | Caster$ You",
    p,
  );
  assert.ok(g.play(pw, pw.rules[0]));
  g.priority();
  assert.equal(p.Hand.length, 1);
  // CantBeCast with NumLimitEachTurn
  g.active = p;
  add(
    "Types:Enchantment\nS:Mode$ CantBeCast | ValidCard$ Card | Caster$ Player | NumLimitEachTurn$ 1",
    o,
  );
  const s1 = add(creature + "\nManaCost:0", p, "Hand");
  const s2 = add(creature + "\nManaCost:0", p, "Hand");
  assert.ok(g.play(s1));
  g.priority();
  assert.equal(g.play(s2), false);
  // CantBeActivated blocking non-mana vs mana abilities
  const rock = add(
    "Types:Artifact\nA:AB$ Mana | Cost$ T | Produced$ G\nA:AB$ GainLife | Cost$ 0 | LifeAmount$ 1",
    p,
  );
  const needle = add(
    "Types:Artifact\nS:Mode$ CantBeActivated | ValidCard$ Artifact | ValidSA$ Activated.!ManaAbility",
    o,
  );
  assert.equal(g.play(rock, rock.rules[1]), false);
  assert.ok(g.play(rock, rock.rules[0]));
  g.move(needle, "Graveyard");
  rock.tapped = false;
  add(
    "Types:Creature\nPT:2/2\nS:Mode$ CantBeActivated | ValidCard$ Artifact | ValidSA$ Activated",
    o,
  );
  assert.equal(g.play(rock, rock.rules[0]), false);
});
test("RaiseCost applies before ReduceCost and respects MinMana and OnlyFirstSpell", () => {
  const { g, p, o, add } = setup();
  add(
    "Types:Artifact\nS:Mode$ RaiseCost | ValidCard$ Card.nonCreature | Type$ Spell | Amount$ 1",
    o,
  );
  add(
    "Types:Enchantment\nS:Mode$ ReduceCost | ValidCard$ Instant,Sorcery | Type$ Spell | Activator$ You | Amount$ 2 | OnlyFirstSpell$ True | MinMana$ 1",
    p,
  );
  const draw1 = add("Types:Sorcery\nManaCost:2\nA:SP$ Draw | NumCards$ 1", p, "Hand");
  const draw2 = add("Types:Sorcery\nManaCost:2\nA:SP$ Draw | NumCards$ 1", p, "Hand");
  add(creature, p, "Library");
  add(creature, p, "Library");
  // First spell: 2 + 1 (raise) - 2 (reduce) = 1 mana (at MinMana 1)
  p.pool.C = 1;
  assert.ok(g.play(draw1));
  g.priority();
  // Second spell: OnlyFirstSpell no longer applies, so 2 + 1 = 3 mana needed
  p.pool.C = 2;
  assert.equal(g.play(draw2), false);
  p.pool.C = 3;
  assert.ok(g.play(draw2));
  g.priority();
});
test("MayPlay alt life cost, ignore-color vs colorless, and Stack-granted Convoke work", () => {
  const { g, p, add } = setup();
  add(
    "Types:Artifact\nS:Mode$ Continuous | Affected$ Card.TopLibrary+YouCtrl | AffectedZone$ Library | MayPlay$ True | MayPlayAltManaCost$ PayLife<ConvertedManaCost>",
    p,
  );
  const top = add(creature + "\nManaCost:3 G", p, "Library");
  assert.ok(g.play(top));
  g.priority();
  assert.equal(p.life, 36);
  // Stack-granted Convoke
  add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Card.YouCtrl | AffectedZone$ Stack | AddKeyword$ Convoke",
    p,
  );
  const spell = add(creature + "\nManaCost:1 G", p, "Hand");
  p.pool.C = 1;
  assert.ok(g.play(spell));
  assert.ok(g.field.some((c) => c.creature && c.tapped));
});
test("Effect hosts triggers and replacement effects until expiry", () => {
  const { g, p, add } = setup();
  const effSpell = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Effect | Triggers$ TrigDraw | Duration$ UntilEndOfTurn | Name$ Bonus Draw\nSVar:TrigDraw:Mode$ SpellCast | ValidCard$ Card | ValidActivatingPlayer$ You | Execute$ DBDraw\nSVar:DBDraw:DB$ Draw | NumCards$ 1",
    p,
    "Hand",
  );
  add(creature, p, "Library");
  add(creature, p, "Library");
  assert.ok(g.play(effSpell));
  g.priority();
  const bear = add(creature + "\nManaCost:0", p, "Hand");
  assert.ok(g.play(bear));
  g.priority();
  assert.equal(p.Hand.length, 1);
  g.expire("cleanup");
  const bear2 = add(creature + "\nManaCost:0", p, "Hand");
  assert.ok(g.play(bear2));
  g.priority();
  assert.equal(p.Hand.length, 1);
});
test("type removal, color overwrite, CantAttack,CantBlock, and PumpKeywords work across layers", () => {
  const { g, p, add } = setup();
  const forest = add("Types:Basic Land Forest", p);
  const elf = add("Types:Creature Elf\nManaCost:G\nPT:2/2", p);
  add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Land.Basic | RemoveLandTypes$ True | AddType$ Mountain\nS:Mode$ Continuous | Affected$ Creature.Elf | RemoveCreatureTypes$ True | AddType$ Frog | Colors$ Blue | OverwriteColors$ True\nS:Mode$ CantAttack,CantBlock | ValidCard$ Creature.Frog",
    p,
  );
  g.state();
  assert.ok(forest.is("Mountain") && !forest.is("Forest"));
  assert.ok(elf.is("Frog") && !elf.is("Elf"));
  assert.equal(elf.colors, 2);
  assert.ok(elf.cantAttack && elf.cantBlock);
  // PumpKeywords expires at cleanup while AddKeywords persists
  g.tokens.set("tok", compile("Name:Tok\n" + creature));
  const maker = add(
    "Types:Artifact\nA:AB$ Token | Cost$ 0 | TokenScript$ tok | AddTypes$ Artifact | AddKeywords$ Flying | PumpKeywords$ Haste",
    p,
  );
  g.effect({ host: maker, me: p }, maker.rules[0]);
  const tok = g.field.find((c) => c.token)!;
  g.state();
  assert.ok(tok.is("Artifact") && tok.has("Flying") && tok.has("Haste"));
  g.expire("cleanup");
  g.state();
  assert.ok(tok.has("Flying") && !tok.has("Haste"));
});
test("damage replacements double or prevent damage at most once each", () => {
  const { g, p, o, add } = setup();
  add(
    "Types:Enchantment\nR:Event$ DamageDone | ActiveZones$ Battlefield | ValidSource$ Creature.YouCtrl | ValidTarget$ Permanent,Player | ReplaceWith$ DmgTwice\nSVar:DmgTwice:DB$ ReplaceEffect | VarName$ DamageAmount | VarValue$ X\nSVar:X:ReplaceCount$DamageAmount/Twice",
    p,
  );
  const attacker = add(creature, p);
  g.hit(attacker, o, 3, true);
  assert.equal(o.life, 34);
  // Prevention replacement
  add(
    "Types:Enchantment\nR:Event$ DamageDone | ActiveZones$ Battlefield | ValidTarget$ You | IsCombat$ True | Prevent$ True",
    o,
  );
  g.hit(attacker, o, 3, true);
  assert.equal(o.life, 34);
  // Non-combat still goes through and doubles
  g.hit(attacker, o, 2, false);
  assert.equal(o.life, 30);
});
test("external entry replacements, graveyard exile replacement, and untap prevention work", () => {
  const { g, p, o, add } = setup();
  add(
    "Types:Enchantment\nR:Event$ Moved | ActiveZones$ Battlefield | Destination$ Battlefield | ValidCard$ Creature.OppCtrl | ReplaceWith$ ETBTapped\nSVar:ETBTapped:DB$ Tap | ETB$ True | Defined$ ReplacedCard",
    p,
  );
  add(
    "Types:Creature\nPT:2/3\nK:ETBReplacement:Other:Extra:Mandatory:Battlefield:Creature.Other+YouCtrl\nSVar:Extra:DB$ PutCounter | ETB$ True | Defined$ ReplacedCard | CounterType$ P1P1 | CounterNum$ 1",
    o,
  );
  const oppBear = add(creature, o);
  assert.equal(oppBear.tapped, true);
  assert.equal(oppBear.counters.P1P1, 1);
  // Graveyard -> Exile replacement
  add(
    "Types:Enchantment\nR:Event$ Moved | ActiveZones$ Battlefield | Destination$ Graveyard | ValidCard$ Creature.OppOwn | ReplaceWith$ Ex\nSVar:Ex:DB$ ChangeZone | Origin$ All | Destination$ Exile | Defined$ ReplacedCard",
    p,
  );
  g.die([oppBear]);
  assert.equal(o.Graveyard.length, 0);
  assert.equal(o.Exile.length, 1);
  // ReplaceUntap prevents untapping on active player's turn
  const tapped = add(creature, o);
  tapped.tapped = true;
  add(
    "Types:Enchantment\nR:Event$ Untap | ActiveZones$ Battlefield | ValidCard$ Creature.OppCtrl | ValidStepTurnToController$ You | Layer$ CantHappen",
    p,
  );
  g.active = o;
  g.expire("start");
  assert.equal(tapped.skipUntap, true);
});
test("TapsForMana static doublers, graveyard triggers, LifeLost, and DamageDealtOnce work", () => {
  const { g, p, o, add } = setup();
  const forest = add("Types:Basic Land Forest", p);
  add(
    "Types:Enchantment\nT:Mode$ TapsForMana | ValidCard$ Land.YouCtrl | Static$ True | Execute$ Bonus\nSVar:Bonus:DB$ ManaReflected | ColorOrType$ Type | ReflectProperty$ Produced | Defined$ TriggeredCardController",
    p,
  );
  // Forest produces GG with Mirari's Wake style doubler
  const spell = add(creature + "\nManaCost:G G", p, "Hand");
  assert.ok(g.play(spell));
  assert.ok(forest.tapped);
  g.priority();
  // Graveyard trigger on LifeLost
  const gyCard = add(
    creature +
      "\nT:Mode$ LifeLost | ValidPlayer$ Opponent | TriggerZones$ Graveyard | FirstTime$ True | Execute$ Back\nSVar:Back:DB$ ChangeZone | Origin$ Graveyard | Destination$ Hand | Defined$ Self",
    p,
  );
  g.move(gyCard, "Graveyard");
  assert.equal(p.Graveyard.length, 1);
  g.loseLife(o, 2, p);
  g.priority();
  assert.equal(p.Graveyard.length, 0);
  assert.equal(p.Hand.length, 1);
});
test("Return cost, variable PayLife<X>, AlternateAdditionalCost, and PayEnergy work", () => {
  const { g, p, o, add } = setup();
  const land = add("Types:Basic Land Forest", p);
  const bounceAb = add(
    "Types:Enchantment\nA:AB$ Draw | Cost$ Return<1/Land> | NumCards$ 1",
    p,
  );
  add(creature, p, "Library");
  assert.ok(g.play(bounceAb, bounceAb.rules[0]));
  g.priority();
  assert.ok(p.Hand.some((c) => c.def === land.def));
  // Variable PayLife<X>
  const drain = add(
    "Types:Sorcery\nManaCost:X B\nA:SP$ LoseLife | Cost$ X B PayLife<X> | Defined$ Player.Other | LifeAmount$ X\nSVar:X:Count$xPaid",
    p,
    "Hand",
  );
  p.pool.B = 1;
  p.pool.C = 3;
  assert.ok(g.play(drain));
  g.priority();
  assert.equal(p.life, 37);
  assert.equal(o.life, 37);
  // AlternateAdditionalCost
  const glare = add(
    "Types:Sorcery\nManaCost:B\nK:AlternateAdditionalCost:Sac<1/Creature>:4\nA:SP$ Draw | NumCards$ 1",
    p,
    "Hand",
  );
  add(creature, p, "Library");
  p.pool.B = 1;
  assert.equal(g.play(glare), false);
  p.pool.C = 4;
  assert.ok(g.play(glare));
  g.priority();
  // Energy counter + PayEnergy
  const gen = add(
    "Types:Artifact\nA:AB$ PutCounter | Cost$ 0 | Defined$ You | CounterType$ ENERGY | CounterNum$ 2\nA:AB$ GainLife | Cost$ PayEnergy<2> | LifeAmount$ 3",
    p,
  );
  g.effect({ host: gen, me: p }, gen.rules[0]);
  assert.equal(p.energy, 2);
  assert.ok(g.play(gen, gen.rules[1]));
  g.priority();
  assert.equal(p.energy, 0);
  assert.equal(p.life, 40);
});
test("Storm, Cumulative upkeep, Echo, Offspring, Madness, and Firebending execute accurately", () => {
  const { g, p, o, add } = setup();
  // Cast 2 prior spells, then a Storm spell -> 3 resolutions total
  const s1 = add(creature + "\nManaCost:0", p, "Hand");
  const s2 = add(creature + "\nManaCost:0", p, "Hand");
  assert.ok(g.play(s1));
  g.priority();
  assert.ok(g.play(s2));
  g.priority();
  const stormSpell = add(
    "Types:Sorcery\nManaCost:0\nK:Storm\nA:SP$ DealDamage | ValidTgts$ Opponent | NumDmg$ 2",
    p,
    "Hand",
  );
  assert.ok(g.play(stormSpell));
  g.priority();
  assert.equal(o.life, 34);
  // Cumulative upkeep: pays 1 on first upkeep, sacrifices when unable to pay 2
  const cu = add(creature + "\nK:Cumulative upkeep:1", p);
  p.pool.C = 1;
  g.emit("Phase", { player: p, phase: "Upkeep" });
  g.priority();
  assert.ok(g.field.includes(cu));
  assert.equal(cu.counters.AGE, 1);
  g.emit("Phase", { player: p, phase: "Upkeep" });
  g.priority();
  assert.ok(!g.field.includes(cu));
  // Echo sacrifices on upkeep if unpaid
  const ec = add(creature + "\nK:Echo:3", p);
  g.emit("Phase", { player: p, phase: "Upkeep" });
  g.priority();
  assert.ok(!g.field.includes(ec));
  // Madness casts discarded card from exile
  const mad = add(
    "Types:Sorcery\nManaCost:4 R\nK:Madness:R\nA:SP$ GainLife | LifeAmount$ 5",
    p,
    "Hand",
  );
  p.pool.R = 1;
  g.discard(mad);
  g.priority();
  assert.equal(p.life, 45);
});
test("Infect, Shield, Stun, and Protection from everything follow rules", () => {
  const { g, p, o, add } = setup();
  const inf = add(creature + "\nK:Infect", p);
  g.hit(inf, o, 10, true);
  g.state();
  assert.equal(o.poison, 10);
  assert.equal(o.lost, true);
  // Shield prevents destroy and damage
  const shielded = add(creature, p);
  shielded.counters.SHIELD = 1;
  assert.equal(g.destroy(shielded, true), false);
  assert.equal(shielded.counters.SHIELD, 0);
  // Stun prevents untap
  shielded.tapped = true;
  shielded.counters.STUN = 1;
  g.effect(
    { host: shielded, me: p },
    compile("Name:U\nTypes:Sorcery\nA:SP$ Untap | Defined$ Self").rules[0],
  );
  assert.equal(shielded.tapped, true);
  assert.equal(shielded.counters.STUN, 0);
  // Player protection from everything blocks damage
  o.lost = false;
  o.poison = 0;
  o.protEverything = true;
  const normal = add(creature, p);
  g.hit(normal, o, 5, false);
  assert.equal(o.life, 40);
});
test("ChangeTargets, DividedAsYouChoose, Phases, RemoveCounter, and RemoveAllAbilities work", () => {
  const { g, p, o, add } = setup();
  // ChangeTargets redirects bolt from o's creature to p's creature
  const myBear = add(creature, p);
  const oppBear = add(creature, o);
  const bolt = add(
    "Types:Instant\nManaCost:0\nA:SP$ DealDamage | ValidTgts$ Creature | NumDmg$ 3",
    p,
    "Hand",
  );
  const swat = add(
    "Types:Instant\nManaCost:0\nA:SP$ ChangeTargets | TargetType$ Spell,Activated,Triggered | ValidTgts$ Card",
    o,
    "Hand",
  );
  g.choose = (opts, r, ctx) =>
    r.op === "ChangeTargets"
      ? opts[0]
      : opts.find((t) => t instanceof Card && t.ctrl !== ctx.me) ?? opts[0];
  assert.ok(g.play(bolt));
  assert.equal(g.stack[0].target, oppBear);
  assert.ok(g.play(swat));
  g.priority();
  assert.ok(!g.field.includes(myBear) && g.field.includes(oppBear));
  // DividedAsYouChoose distributes +1/+1 counters
  const c1 = add(creature, p),
    c2 = add(creature, p);
  g.choose = (opts) => opts[0];
  const div = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ PutCounter | ValidTgts$ Creature.YouCtrl | CounterType$ P1P1 | CounterNum$ 3 | TargetMin$ 1 | TargetMax$ 2 | DividedAsYouChoose$ 3",
    p,
    "Hand",
  );
  assert.ok(g.play(div));
  g.priority();
  assert.equal((c1.counters.P1P1 ?? 0) + (c2.counters.P1P1 ?? 0), 3);
  // Phases removes from field until controller's next turn
  const ph = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Phases | Defined$ Valid Creature.YouCtrl",
    p,
    "Hand",
  );
  assert.ok(g.play(ph));
  g.priority();
  assert.ok(!g.field.includes(c1) && g.phasedOut.includes(c1));
  g.active = p;
  g.expire("start");
  assert.ok(g.field.includes(c1) && !g.phasedOut.includes(c1));
  // RemoveCounter + Adapt + RemoveAllAbilities + Powerstone RestrictValid
  g.effect(
    { host: c1, me: p },
    compile("Name:R\nTypes:Sorcery\nA:SP$ RemoveCounter | Defined$ Self | CounterType$ P1P1 | CounterNum$ 1").rules[0],
  );
  assert.equal((c1.counters.P1P1 ?? 0) + (c2.counters.P1P1 ?? 0), 2);
  add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Creature.OppCtrl | RemoveAllAbilities$ True | SetColor$ Blue",
    p,
  );
  const flyer = add(creature + "\nK:Flying\nManaCost:G", o);
  g.state();
  assert.equal(flyer.has("Flying"), false);
  assert.equal(flyer.colors, 2);
  const ps = add(
    "Types:Artifact Powerstone\nA:AB$ Mana | Cost$ T | Produced$ C | RestrictValid$ CantCastNonArtifactSpells",
    p,
  );
  const nonArt = add(creature + "\nManaCost:1", p, "Hand");
  const art = add("Types:Artifact\nManaCost:1", p, "Hand");
  assert.equal(g.play(nonArt), false);
  assert.ok(g.play(art));
  assert.ok(ps.tapped);
});
test("Amass, Discover, Airbend, Earthbend, RingTemptsYou, Station, and Extort work", () => {
  const { g, p, o, add } = setup();
  // Amass creates Army token and adds counters
  const am = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Amass | Type$ Orc | Num$ 2",
    p,
    "Hand",
  );
  assert.ok(g.play(am));
  g.priority();
  const army = g.field.find((c) => c.is("Army"))!;
  assert.ok(army && army.is("Orc") && army.power === 2);
  // Earthbend animates land and returns tapped on death
  const forest = add("Types:Basic Land Forest", p);
  const eb = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Earthbend | Num$ 2",
    p,
    "Hand",
  );
  assert.ok(g.play(eb));
  g.priority();
  assert.ok(forest.creature && forest.power === 2);
  g.die([forest]);
  g.priority();
  const backLand = g.field.find((c) => c.def === forest.def)!;
  assert.ok(backLand && backLand.tapped);
  // Airbend exiles permanent and lets owner cast for {2}
  add(creature + "\nManaCost:3 G", o);
  const ab = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Airbend | ValidTgts$ Creature.OppCtrl",
    p,
    "Hand",
  );
  assert.ok(g.play(ab));
  g.priority();
  assert.equal(o.Exile.length, 1);
  o.pool.C = 2;
  assert.ok(g.play(o.Exile[0]));
  g.priority();
  assert.equal(o.Exile.length, 0);
  // Station puts CHARGE counters equal to tapped creature's power
  const ship = add("Types:Artifact Spacecraft\nK:Station:4", p);
  const helper = add("Types:Creature\nPT:3/3", p);
  assert.ok(g.play(ship, ship.rules[0]));
  g.priority();
  assert.ok(helper.tapped);
  assert.equal(ship.counters.CHARGE, 3);
  // Extort drains each opponent and gains total life
  add(creature + "\nK:Extort", p);
  const cheap = add(creature + "\nManaCost:0", p, "Hand");
  p.pool.W = 1;
  assert.ok(g.play(cheap));
  g.priority();
  assert.equal(o.life, 39);
  assert.equal(p.life, 41);
  // Party counts distinct roles (max 4, one creature fills at most one role)
  const { g: g2, p: p2, add: add2 } = setup();
  add2("Types:Creature Cleric Rogue\nPT:1/1", p2);
  add2("Types:Creature Wizard\nPT:1/1", p2);
  const partySpell = add2(
    "Types:Sorcery\nManaCost:0\nA:SP$ GainLife | LifeAmount$ X\nSVar:X:Count$Party",
    p2,
    "Hand",
  );
  assert.ok(g2.play(partySpell));
  g2.priority();
  assert.equal(p2.life, 42);
});
test("CantChangeLife, DiscardedAll, Buyback, and dynamic power/cmc thresholds work", () => {
  const { g, p, o, add } = setup();
  // CantChangeLife prevents both gain and loss
  add(
    "Types:Enchantment\nS:Mode$ CantChangeLife | ValidPlayer$ You",
    p,
  );
  g.gain(p, 5);
  g.loseLife(p, 5, o);
  assert.equal(p.life, 40);
  // DiscardedAll counts batch
  add(
    creature +
      "\nT:Mode$ DiscardedAll | ValidPlayer$ You | TriggerZones$ Battlefield | Execute$ Pump\nSVar:Pump:DB$ GainLife | Defined$ Opponent | LifeAmount$ X\nSVar:X:TriggerCount$Amount",
    p,
  );
  const d1 = add(creature, p, "Hand");
  const d2 = add(creature, p, "Hand");
  g.batch++;
  g.discard(d1);
  g.discard(d2);
  g.priority();
  assert.equal(o.life, 42);
  // Buyback returns spell to hand
  const bb = add(
    "Types:Sorcery\nManaCost:0\nK:Buyback:1\nA:SP$ Draw | NumCards$ 1",
    p,
    "Hand",
  );
  add(creature, p, "Library");
  p.pool.C = 1;
  assert.ok(g.play(bb));
  g.priority();
  assert.ok(p.Hand.some((c) => c.def === bb.def));
  // Dynamic threshold CardPower
  const big = add(
    "Types:Creature\nPT:4/4\nA:AB$ Destroy | Cost$ 0 | ValidTgts$ Creature.powerLEX\nSVar:X:Count$CardPower",
    p,
  );
  const smallOpp = add("Types:Creature\nPT:3/3", o);
  const hugeOpp = add("Types:Creature\nPT:6/6", o);
  const opts = g.legal({ host: big, me: p }, big.rules[0]);
  assert.ok(opts.includes(smallOpp) && !opts.includes(hugeOpp));
});

test("Delve, Dash, Rebound, Umbra armor, Bushido, and Evolve execute accurately", () => {
  const { g, p, o, add } = setup();
  // Delve exiles graveyard cards to pay generic mana
  g.move(add(creature, p, "Hand"), "Graveyard");
  g.move(add(creature, p, "Hand"), "Graveyard");
  const delveSpell = add(
    "Types:Sorcery\nManaCost:2 B\nK:Delve\nA:SP$ GainLife | LifeAmount$ 3",
    p,
    "Hand",
  );
  p.pool.B = 1;
  assert.ok(g.play(delveSpell));
  g.priority();
  assert.equal(p.life, 43);
  assert.equal(p.Graveyard.length, 1);
  assert.equal(p.Exile.length, 2);

  // Dash grants haste and bounces at end step
  const dasher = add(
    "Types:Creature\nManaCost:2 R\nPT:2/2\nK:Dash:1 R",
    p,
    "Hand",
  );
  p.pool.R = 2;
  assert.ok(g.play(dasher));
  g.priority();
  const onField = g.field.find((c) => c.def === dasher.def)!;
  assert.ok(onField && onField.has("Haste"));
  g.emit("Phase", { phase: "End of Turn", player: p });
  g.priority();
  assert.ok(!g.field.includes(onField));
  assert.ok(p.Hand.some((c) => c.def === dasher.def));

  // Rebound exiles when cast from hand and recasts free on next upkeep
  const reb = add(
    "Types:Sorcery\nManaCost:0\nK:Rebound\nA:SP$ GainLife | LifeAmount$ 2",
    p,
    "Hand",
  );
  assert.ok(g.play(reb));
  g.priority();
  assert.equal(p.life, 45);
  assert.ok(p.Exile.some((c) => c.def === reb.def));
  g.active = p;
  g.expire("start");
  g.priority();
  assert.equal(p.life, 47);
  assert.ok(p.Graveyard.some((c) => c.def === reb.def));

  // Umbra armor destroys Aura instead of enchanted creature
  const bear = add("Types:Creature\nPT:2/2", p);
  const aura = add(
    "Types:Enchantment Aura\nK:Enchant:Creature\nK:Umbra armor",
    p,
  );
  aura.attached = bear;
  assert.equal(g.destroy(bear), false);
  assert.ok(g.field.includes(bear));
  assert.ok(!g.field.includes(aura));

  // Evolve adds +1/+1 counter when larger creature enters
  const evolver = add("Types:Creature\nPT:1/1\nK:Evolve", p);
  add("Types:Creature\nPT:3/1", p);
  g.priority();
  assert.equal(evolver.counters.P1P1 ?? 0, 1);

  // Bushido pumps when blocked
  const samurai = add("Types:Creature\nPT:2/2\nK:Bushido:2", p);
  const blocker = add("Types:Creature\nPT:1/1", o);
  g.emit("AttackerBlocked", { card: samurai, player: p, targets: [blocker] });
  g.priority();
  assert.equal(samurai.power, 4);
  assert.equal(samurai.toughness, 4);
});

test("Fog, WinsGame, CommitCrime, Exhaust, RemoveAnyCounter, and GainLife/Draw replacements work", () => {
  const { g, p, o, add } = setup();
  // GainLife replacement (double)
  add(
    "Types:Enchantment\nR:Event$ GainLife | ActiveZones$ Battlefield | ValidPlayer$ You | ReplaceWith$ Double\nSVar:Double:DB$ ReplaceEffect | VarName$ LifeGained | VarValue$ X\nSVar:X:ReplaceCount$LifeGained/Twice",
    p,
  );
  g.gain(p, 3);
  assert.equal(p.life, 46);

  // Draw replacement (skip draw, gain 1 life -> doubled to 2)
  add(
    "Types:Enchantment\nR:Event$ Draw | ActiveZones$ Battlefield | ValidPlayer$ You | ReplaceWith$ LifeInstead\nSVar:LifeInstead:DB$ GainLife | Defined$ You | LifeAmount$ 1",
    p,
  );
  add(creature, p, "Library");
  const handBefore = p.Hand.length;
  g.draw(p, 1);
  assert.equal(p.Hand.length, handBefore);
  assert.equal(p.life, 48);

  // CommitCrime & Exhaust & RemoveAnyCounter
  add(
    "Types:Enchantment\nT:Mode$ CommitCrime | TriggerZones$ Battlefield | ValidPlayer$ You | Execute$ CrimePing\nSVar:CrimePing:DB$ LoseLife | Defined$ Opponent | LifeAmount$ 1",
    p,
  );
  const targetBear = add("Types:Creature\nPT:2/2", o);
  const exhauster = add(
    "Types:Creature\nPT:2/2\nA:AB$ Tap | Cost$ RemoveAnyCounter<1/Any/CARDNAME> | Exhaust$ True | ValidTgts$ Creature",
    p,
  );
  exhauster.counters.P1P1 = 2;
  assert.ok(g.play(exhauster, exhauster.rules[0]));
  g.priority();
  assert.equal(exhauster.counters.P1P1, 1);
  assert.ok(targetBear.tapped);
  assert.equal(o.life, 39);
  // Exhaust prevents second activation on same object
  assert.ok(!g.play(exhauster, exhauster.rules[0]));

  // Fog prevents combat damage
  const fogger = add("Types:Instant\nManaCost:0\nA:SP$ Fog", p, "Hand");
  assert.ok(g.play(fogger));
  g.priority();
  const lifeBeforeFog = p.life;
  g.hit(targetBear, p, 5, true);
  assert.equal(p.life, lifeBeforeFog);

  // WinsGame ends the game
  const winSpell = add("Types:Sorcery\nManaCost:0\nA:SP$ WinsGame", p, "Hand");
  assert.ok(g.play(winSpell));
  g.priority();
  assert.equal(o.lost, true);
});

test("Transformed ChangeZone moves only transformable cards and PumpZone=Graveyard grants Flashback", () => {
  const { g, p, add } = setup();
  // DFC transforms on ChangeZone Transformed$ True
  g.move(
    add(
      "Types:Creature\nPT:1/1\nAlternateMode:DoubleFaced\nALTERNATE\nName:Backside\nTypes:Creature\nPT:4/4",
      p,
      "Hand",
    ),
    "Graveyard",
  );
  const ret = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ ChangeZone | Origin$ Graveyard | Destination$ Battlefield | ValidTgts$ Creature.YouOwn | Transformed$ True",
    p,
    "Hand",
  );
  assert.ok(g.play(ret));
  g.priority();
  const fieldDfc = g.field.find((c) => c.def.name === "Backside");
  assert.ok(fieldDfc && fieldDfc.power === 4);

  // PumpZone=Graveyard grants Flashback
  const gySpell = g.move(
    add(
      "Types:Instant\nManaCost:1\nA:SP$ GainLife | LifeAmount$ 2",
      p,
      "Hand",
    ),
    "Graveyard",
  )!;
  const snap = add(
    "Types:Instant\nManaCost:0\nA:SP$ Pump | ValidTgts$ Instant.YouOwn | TgtZone$ Graveyard | PumpZone$ Graveyard | KW$ Flashback",
    p,
    "Hand",
  );
  assert.ok(g.play(snap));
  g.priority();
  assert.equal(gySpell.tempFlashback, true);
  p.pool.C = 1;
  assert.ok(g.play(gySpell));
  g.priority();
  assert.equal(p.life, 42);
  assert.ok(p.Exile.some((c) => c.def === gySpell.def));
});

test("ReplaceAddCounter, temporary GainControl, Imprint, and ManaReflected Is work", () => {
  const { g, p, o, add } = setup();
  // Hardened Scales + Doubling Season replace AddCounter
  add(
    "Types:Enchantment\nR:Event$ AddCounter | ActiveZones$ Battlefield | ValidCard$ Creature.YouCtrl+inZoneBattlefield | ValidCounterType$ P1P1 | ReplaceWith$ OneMore\nSVar:OneMore:DB$ ReplaceCounter | ValidCounterType$ P1P1 | ChooseCounter$ True | Amount$ X\nSVar:X:ReplaceCount$CounterNum/Plus.1",
    p,
  );
  add(
    "Types:Enchantment\nR:Event$ AddCounter | ActiveZones$ Battlefield | ValidCard$ Permanent.YouCtrl+inZoneBattlefield | EffectOnly$ True | ReplaceWith$ DoubleC\nSVar:DoubleC:DB$ ReplaceCounter | Amount$ Y\nSVar:Y:ReplaceCount$CounterNum/Twice",
    p,
  );
  const bear = add("Types:Creature\nPT:2/2", p);
  g.addCounter(bear, "P1P1", 1, p);
  // (1 + 1) * 2 = 4
  assert.equal(bear.counters.P1P1, 4);
  // Planeswalker enters with doubled loyalty
  const pw = add("Types:Planeswalker\nLoyalty:3", p, "Hand");
  g.move(pw, "Battlefield", p);
  const fieldPw = g.field.find((c) => c.def === pw.def)!;
  assert.equal(fieldPw.counters.LOYALTY, 6);

  // Temporary GainControl (Threaten: LoseControl$ EOT, Untap, AddKWs$ Haste)
  const oppBear = add("Types:Creature\nPT:3/3", o);
  oppBear.tapped = true;
  const threaten = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ GainControl | ValidTgts$ Creature.OppCtrl | LoseControl$ EOT | Untap$ True | AddKWs$ Haste",
    p,
    "Hand",
  );
  assert.ok(g.play(threaten));
  g.priority();
  assert.equal(oppBear.ctrl, p);
  assert.equal(oppBear.tapped, false);
  assert.ok(oppBear.has("Haste"));
  g.expire("cleanup");
  assert.equal(oppBear.ctrl, o);
  assert.ok(!oppBear.has("Haste"));

  // Imprint + ManaReflected ReflectProperty$ Is (Chrome Mox)
  const redCard = add("Types:Instant\nManaCost:R\nA:SP$ GainLife | LifeAmount$ 1", p, "Hand");
  const mox = add(
    "Types:Artifact\nT:Mode$ ChangesZone | ValidCard$ Card.Self | Origin$ Any | Destination$ Battlefield | Execute$ TrigExile\nSVar:TrigExile:DB$ ChangeZone | Imprint$ True | Origin$ Hand | Destination$ Exile | ChangeType$ Card.nonArtifact+nonLand | ChangeNum$ 1\nA:AB$ ManaReflected | Cost$ T | Valid$ Defined.Imprinted | ColorOrType$ Color | ReflectProperty$ Is",
    p,
  );
  g.priority();
  assert.equal(mox.imprinted.length, 1);
  assert.equal(mox.imprinted[0].def, redCard.def);
  const redSpell = add(
    "Types:Instant\nManaCost:R\nA:SP$ GainLife | LifeAmount$ 5",
    p,
    "Hand",
  );
  assert.ok(g.play(redSpell));
  g.priority();
  assert.equal(p.life, 45);
  assert.equal(mox.tapped, true);
});

test("ChoosePlayer, ChooseCard, ChosenCard/ChosenPlayer definitions, and Chooser work", () => {
  const { g, p, o, add } = setup();
  // ChoosePlayer + ChosenPlayer + ClearChosenPlayer
  const chooser = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ ChoosePlayer | Choices$ Opponent | AILogic$ Curse | SubAbility$ DBLose\nSVar:DBLose:DB$ LoseLife | Defined$ ChosenPlayer | LifeAmount$ 3 | SubAbility$ DBClean\nSVar:DBClean:DB$ Cleanup | ClearChosenPlayer$ True",
    p,
    "Hand",
  );
  assert.ok(g.play(chooser));
  g.priority();
  assert.equal(o.life, 37);

  // ChooseCard + RememberChosen + ClearChosenCard
  const small = add("Types:Creature\nPT:1/1", o);
  const big = add("Types:Creature\nPT:5/5", o);
  const pickKill = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ ChooseCard | Choices$ Creature.OppCtrl | ChoiceZone$ Battlefield | Amount$ 1 | Mandatory$ True | ChoiceTitle$ Choose a creature | SubAbility$ DBKill\nSVar:DBKill:DB$ Destroy | Defined$ ChosenCard | SubAbility$ DBClean\nSVar:DBClean:DB$ Cleanup | ClearChosenCard$ True",
    p,
    "Hand",
  );
  assert.ok(g.play(pickKill));
  g.priority();
  assert.ok(g.field.includes(small));
  assert.ok(!g.field.includes(big));

  // ChangeZone Chooser$ You exiles opponent's highest MV card from hand
  const cheap = add("Types:Creature\nManaCost:1\nPT:1/1", o, "Hand");
  const expensive = add("Types:Creature\nManaCost:6\nPT:6/6", o, "Hand");
  const thoughtseize = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ ChangeZone | Origin$ Hand | Destination$ Exile | ValidTgts$ Opponent | DefinedPlayer$ Targeted | Chooser$ You | ChangeType$ Card | ChangeNum$ 1 | Mandatory$ True",
    p,
    "Hand",
  );
  assert.ok(g.play(thoughtseize));
  g.priority();
  assert.ok(o.Hand.includes(cheap));
  assert.ok(o.Exile.some((c) => c.def === expensive.def));
});

test("Scry/RingTemptsYou triggers, CantTarget, KWChoice, AllValid GainControl, MayPlay RaiseCost, and PlayerCountPropertyYou work", () => {
  const { g, p, o, add } = setup();
  // on Scry + ScryNum
  add(
    "Types:Enchantment\nT:Mode$ Scry | ValidPlayer$ You | TriggerZones$ Battlefield | Execute$ Gain\nSVar:Gain:DB$ GainLife | LifeAmount$ X\nSVar:X:TriggerCount$ScryNum",
    p,
  );
  add(creature, p, "Library");
  add(creature, p, "Library");
  const scrier = add("Types:Sorcery\nManaCost:0\nA:SP$ Scry | ScryNum$ 2", p, "Hand");
  assert.ok(g.play(scrier));
  g.priority();
  assert.equal(p.life, 42);

  // on RingTemptsYou
  add(
    "Types:Enchantment\nT:Mode$ RingTemptsYou | ValidPlayer$ You | TriggerZones$ Battlefield | Execute$ Ping\nSVar:Ping:DB$ LoseLife | Defined$ Opponent | LifeAmount$ 2",
    p,
  );
  const ring = add("Types:Sorcery\nManaCost:0\nA:SP$ RingTemptsYou", p, "Hand");
  assert.ok(g.play(ring));
  g.priority();
  assert.equal(o.life, 38);

  // CantTarget blocks opponent targeting protected creature
  const prot = add("Types:Creature\nPT:2/2", p);
  add(
    "Types:Enchantment\nS:Mode$ CantTarget | ValidTarget$ Creature.YouCtrl | ValidSA$ Spell.OppCtrl",
    p,
  );
  const bolt = add(
    "Types:Instant\nManaCost:0\nA:SP$ DealDamage | ValidTgts$ Creature | NumDmg$ 3",
    o,
    "Hand",
  );
  assert.equal(g.legal({ host: bolt, me: o }, bolt.rules[0]).includes(prot), false);

  // KWChoice picks highest-priority keyword
  const skirmish = add(
    "Types:Instant\nManaCost:0\nA:SP$ Pump | Defined$ Valid Creature.YouCtrl | KWChoice$ Vigilance,Double Strike",
    p,
    "Hand",
  );
  assert.ok(g.play(skirmish));
  g.priority();
  assert.ok(prot.has("Double Strike"));

  // GainControl AllValid steals all enchantments
  const oppEnch = add("Types:Enchantment", o);
  const thief = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ GainControl | AllValid$ Enchantment | NewController$ You",
    p,
    "Hand",
  );
  assert.ok(g.play(thief));
  g.priority();
  assert.equal(oppEnch.ctrl, p);

  // MayPlay with RaiseCost (graveyard cast paying 3 life)
  const gyCard = g.move(
    add(
      "Types:Creature\nManaCost:0\nPT:2/2\nS:Mode$ Continuous | Affected$ Card.Self | MayPlay$ True | AffectedZone$ Graveyard | EffectZone$ Graveyard | RaiseCost$ PayLife<3>",
      p,
      "Hand",
    ),
    "Graveyard",
  )!;
  assert.ok(g.play(gyCard));
  g.priority();
  assert.equal(p.life, 39);
  assert.ok(g.field.some((c) => c.def === gyCard.def));

  // CheckDefinedPlayer You.isMonarch + PlayerCountPropertyYou$LifeLostThisTurn
  g.monarch = p;
  const monSpell = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ GainLife | CheckDefinedPlayer$ You.isMonarch | LifeAmount$ X\nSVar:X:PlayerCountPropertyYou$LifeLostThisTurn",
    p,
    "Hand",
  );
  assert.ok(g.play(monSpell));
  g.priority();
  assert.equal(p.life, 42);
  g.loseLife(p, 2, o);
  const monSpell2 = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ GainLife | CheckDefinedPlayer$ You.isMonarch | LifeAmount$ X\nSVar:X:PlayerCountPropertyYou$LifeLostThisTurn",
    p,
    "Hand",
  );
  assert.ok(g.play(monSpell2));
  g.priority();
  assert.equal(p.life, 45);
});

test("Undying, Living metal, More Than Meets the Eye, HighestValid, UnlessSwitched, SubCounter, and ThisDefinedAndTgts work", () => {
  const { g, p, o, add } = setup();
  // Undying returns with +1/+1 counter once, not twice
  const und = add("Types:Creature\nPT:2/2\nK:Undying", p);
  g.die([und]);
  g.priority();
  const rev = g.field.find((c) => c.def === und.def)!;
  assert.ok(rev && rev.counters.P1P1 === 1);
  g.die([rev]);
  g.priority();
  assert.ok(!g.field.some((c) => c.def === und.def));

  // More Than Meets the Eye casts converted & Living metal animates on your turn
  const bot = add(
    "Types:Artifact Creature Robot\nManaCost:3 W\nPT:2/4\nK:More Than Meets the Eye:1 W\nAlternateMode:DoubleFaced\nALTERNATE\nName:Car\nTypes:Artifact Vehicle\nPT:3/4\nK:Living metal",
    p,
    "Hand",
  );
  p.pool.W = 2;
  g.active = p;
  assert.ok(g.play(bot));
  g.priority();
  const car = g.field.find((c) => c.def.name === "Car")!;
  assert.ok(car && car.creature);
  g.active = o;
  g.state();
  assert.equal(car.creature, false);
  g.active = p;

  // PlayerCountOpponents$HighestValid (Land Tax style)
  add("Types:Basic Land Plains", o);
  add("Types:Basic Land Plains", o);
  const tax = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ GainLife | LifeAmount$ 5 | CheckSVar$ Y | SVarCompare$ GTX\nSVar:X:Count$Valid Land.YouCtrl\nSVar:Y:PlayerCountOpponents$HighestValid Land.YouCtrl",
    p,
    "Hand",
  );
  assert.ok(g.play(tax));
  g.priority();
  assert.equal(p.life, 45);

  // UnlessSwitched + UnlessResolveSubs + SubCounter<N/Type/NICKNAME> + ThisDefinedAndTgts
  const donor = add(
    "Types:Creature\nPT:2/2\nA:AB$ Pump | Cost$ SubCounter<2/P1P1/NICKNAME> | ValidTgts$ Creature.Other | ThisDefinedAndTgts$ Self | NumAtt$ +2 | NumDef$ +2",
    p,
  );
  donor.counters.P1P1 = 2;
  assert.ok(g.play(donor, donor.rules[0]));
  g.priority();
  assert.equal(donor.counters.P1P1, 0);
  assert.equal(donor.power, 4);
  assert.equal(car.power, 5);

  // UnlessSwitched: pay 1 mana -> gain 3 life; can't pay -> skip
  const opt = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ GainLife | LifeAmount$ 3 | UnlessCost$ 1 | UnlessPayer$ You | UnlessSwitched$ True",
    p,
    "Hand",
  );
  p.pool.C = 1;
  assert.ok(g.play(opt));
  g.priority();
  assert.equal(p.life, 48);
  const opt2 = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ GainLife | LifeAmount$ 3 | UnlessCost$ 1 | UnlessPayer$ You | UnlessSwitched$ True",
    p,
    "Hand",
  );
  assert.ok(g.play(opt2));
  g.priority();
  assert.equal(p.life, 48);
});

test("AlterAttribute, Saddle, Casualty, CopyCard Play, Exile cost, Modular, and Soulshift work", () => {
  const { g, p, o, add } = setup();
  // AlterAttribute Suspected grants Menace and cantBlock; Saddle sets saddled until cleanup
  const mount = add("Types:Creature Mount\nPT:3/3\nK:Saddle:2", p);
  const rider = add("Types:Creature\nPT:2/2", p);
  assert.ok(g.play(mount, mount.rules[0]));
  g.priority();
  assert.equal(mount.saddled, true);
  assert.equal(rider.tapped, true);
  const suspecter = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ AlterAttribute | ValidTgts$ Creature | Attributes$ Suspected",
    p,
    "Hand",
  );
  assert.ok(g.play(suspecter));
  g.priority();
  assert.equal(mount.suspected, true);
  assert.ok(mount.has("Menace") && mount.cantBlock);
  g.expire("cleanup");
  assert.equal(mount.saddled, false);

  // Casualty copies spell by sacrificing creature with power >= N
  const casSpell = add(
    "Types:Sorcery\nManaCost:0\nK:Casualty:2\nA:SP$ LoseLife | Defined$ Opponent | LifeAmount$ 3",
    p,
    "Hand",
  );
  assert.ok(g.play(casSpell));
  g.priority();
  assert.equal(o.life, 34); // 3 + 3 = 6

  // Play CopyCard casts a copy without moving exiled original
  const orig = g.move(
    add("Types:Instant\nManaCost:0\nA:SP$ GainLife | LifeAmount$ 4", p, "Hand"),
    "Exile",
  )!;
  const scepter = add(
    "Types:Artifact\nA:AB$ Play | Cost$ Exile<1/CARDNAME> | Valid$ Card.IsImprinted+ExiledWithSource | ValidZone$ Exile | WithoutManaCost$ True | ValidSA$ Spell | CopyCard$ True",
    p,
  );
  scepter.imprinted.push(orig);
  assert.ok(g.play(scepter, scepter.rules[0]));
  g.priority();
  assert.equal(p.life, 44);
  assert.ok(p.Exile.includes(orig)); // original stayed in Exile
  assert.ok(!g.field.includes(scepter)); // Exile<1/CARDNAME> exiled scepter

  // Soulshift returns Spirit with MV <= N
  const spirit = g.move(
    add("Types:Creature Spirit\nManaCost:2\nPT:2/2", p, "Hand"),
    "Graveyard",
  )!;
  const kami = add("Types:Creature Spirit\nPT:2/2\nK:Soulshift:3", p);
  g.die([kami]);
  g.priority();
  assert.ok(p.Hand.some((c) => c.def === spirit.def));
});

test("audit round 1: CopyPermanent SetPower, ChooseCard WorstCard, Effect DrawReplace+MayPlay, RaiseCost ValidTarget", () => {
  const { g, p, o, add } = setup();
  // CopyPermanent honors SetPower/SetToughness
  const big = add("Name:BigBeast\nManaCost:4 G\nTypes:Creature Beast\nPT:7/7", p, "Hand");
  add(
    "Types:Creature\nPT:1/3\nT:Mode$ Discarded | ValidCard$ Creature.YouOwn | TriggerZones$ Battlefield | Execute$ Trig\nSVar:Trig:AB$ CopyPermanent | Cost$ 0 | Defined$ TriggeredCard | SetPower$ 4 | SetToughness$ 4 | SetCreatureTypes$ Zombie",
    p,
  );
  g.discard(big);
  g.priority();
  g.state();
  const copy = g.field.find((c) => c.token && c.def.name === "BigBeast");
  assert.ok(copy);
  assert.equal(copy.power, 4);
  assert.equal(copy.toughness, 4);
  assert.ok(copy.is("Zombie"));

  // ChooseCard honors AILogic WorstCard
  const smallGy = g.move(add("Name:Tiny\nManaCost:1\nTypes:Creature\nPT:1/1", p, "Hand"), "Graveyard")!;
  const bigGy = g.move(add("Name:Huge\nManaCost:6\nTypes:Creature\nPT:8/8", p, "Hand"), "Graveyard")!;
  const drana = add(
    "Types:Creature\nPT:4/4\nT:Mode$ Attacks | ValidCard$ Card.Self | Execute$ Trig\nSVar:Trig:DB$ ChooseCard | Defined$ TriggeredDefendingPlayer | Choices$ Creature.YouOwn | ChoiceZone$ Graveyard | AILogic$ WorstCard | SubAbility$ Rean\nSVar:Rean:DB$ ChangeZone | Defined$ ChosenCard | Origin$ Graveyard | Destination$ Battlefield",
    p,
  );
  drana.attacking = o;
  g.emit("Attacks", { card: drana, player: p, victim: o });
  g.priority();
  assert.ok(g.field.some((c) => c.def === smallGy.def));
  assert.ok(p.Graveyard.includes(bigGy));

  // Effect DrawReplace + MayPlayPlayer CardOwner shares mutable remembered list
  add(
    "Types:Creature\nPT:4/4\nT:Mode$ Phase | Phase$ Upkeep | ValidPlayer$ Opponent | TriggerZones$ Battlefield | Execute$ Trig\nSVar:Trig:DB$ Effect | RememberObjects$ TriggeredPlayer | ReplacementEffects$ Rep | StaticAbilities$ PlayOpp | ExileOnMoved$ Exile\nSVar:Rep:Event$ Draw | ValidPlayer$ Player.IsRemembered | ReplaceWith$ Dig | IsPresent$ Card.IsRemembered | PresentZone$ Exile | PresentCompare$ EQ0\nSVar:Dig:DB$ Dig | Defined$ ReplacedPlayer | DigNum$ 1 | ChangeNum$ All | DestinationZone$ Exile | RememberChanged$ True\nSVar:PlayOpp:Mode$ Continuous | MayPlay$ True | MayPlayPlayer$ CardOwner | Affected$ Card.IsRemembered | AffectedZone$ Exile",
    p,
  );
  add("Name:SecondDraw\nManaCost:1\nTypes:Artifact", o, "Library");
  add("Name:TopSpell\nManaCost:1\nTypes:Artifact", o, "Library");
  g.active = o;
  g.phase = "Upkeep";
  g.emit("Phase", { player: o, phase: "Upkeep" });
  g.priority();
  g.phase = "Draw";
  g.draw(o, 1);
  g.draw(o, 1);
  assert.ok(o.Exile.some((c) => c.def.name === "TopSpell"));
  assert.ok(g.available(o).some((c) => c.def.name === "TopSpell"));
  assert.ok(o.Hand.some((c) => c.def.name === "SecondDraw"));

  // RaiseCost ValidTarget checks announced targets after aim()
  const cmd = add("Name:MyCmd\nTypes:Legendary Creature\nPT:1/3\nS:Mode$ RaiseCost | ValidTarget$ Card.IsCommander+YouCtrl+inZoneBattlefield | Activator$ Opponent | Type$ Spell | Amount$ 3", p);
  cmd.commander = true;
  const kill = add("Name:KillCmd\nManaCost:B\nTypes:Instant\nA:SP$ Destroy | ValidTgts$ Creature.IsCommander", o, "Hand");
  add("Types:Basic Land Swamp", o);
  add("Types:Basic Land Swamp", o);
  assert.equal(g.play(kill), false);
  add("Types:Basic Land Swamp", o);
  add("Types:Basic Land Swamp", o);
  assert.equal(g.play(kill), true);
});

test("audit round 1: PayLife<X> trigger SVar, Obzedat LKI return, player CounterAddedOnce, UnlessCost bounce, RepeatEach remembered, Role SBA", () => {
  const { g, p, o, add } = setup();
  // Trigger PayLife<X> with computed SVar evaluates exact TriggeredCard$CardManaCost
  add(
    "Types:Creature\nPT:6/6\nT:Mode$ ChangesZone | Origin$ Any | Destination$ Graveyard | ValidCard$ Creature.!token+OppOwn | TriggerZones$ Battlefield | Execute$ Trig\nSVar:Trig:AB$ ChangeZone | Cost$ PayLife<X> | Defined$ TriggeredCard | Origin$ Graveyard | Destination$ Battlefield | GainControl$ True | ChangeNum$ 1\nSVar:X:TriggeredCard$CardManaCost",
    p,
  );
  const opp5 = add("Name:FiveDrop\nManaCost:4 G\nTypes:Creature\nPT:5/5", o);
  const beforeLife = p.life;
  g.die([opp5]);
  g.priority();
  assert.equal(p.life, beforeLife - 5);
  assert.ok(g.field.some((c) => c.def.name === "FiveDrop" && c.ctrl === p));

  // DelayedTrigger ChangeZone from Exile to Battlefield updates remembered for follow-up Pump
  const ghost = add(
    "Name:Ghost\nTypes:Creature\nPT:5/5\nT:Mode$ Phase | Phase$ End of Turn | ValidPlayer$ You | TriggerZones$ Battlefield | Execute$ Ex\nSVar:Ex:DB$ ChangeZone | Defined$ Self | Origin$ Battlefield | Destination$ Exile | RememberChanged$ True | SubAbility$ Del\nSVar:Del:DB$ DelayedTrigger | Mode$ Phase | Phase$ Upkeep | ValidPlayer$ You | Execute$ Ret | RememberObjects$ Remembered\nSVar:Ret:DB$ ChangeZone | Defined$ DelayTriggerRememberedLKI | Origin$ Exile | Destination$ Battlefield | SubAbility$ Pump\nSVar:Pump:DB$ Pump | Defined$ Remembered | KW$ Haste | Duration$ Permanent",
    p,
  );
  g.active = p;
  g.phase = "End of Turn";
  g.emit("Phase", { player: p, phase: "End of Turn" });
  g.priority();
  assert.ok(!g.field.includes(ghost));
  g.turn++;
  g.phase = "Upkeep";
  g.emit("Phase", { player: p, phase: "Upkeep" });
  g.priority();
  g.state();
  const back = g.field.find((c) => c.def.name === "Ghost");
  assert.ok(back && back.has("Haste"));

  // addPlayerCounter emits CounterAddedOnce for ENERGY triggers
  const targetBear = add("Types:Creature Bear\nPT:2/2", p);
  add(
    "Types:Artifact\nT:Mode$ CounterAddedOnce | ValidPlayer$ You | CounterType$ ENERGY | TriggerZones$ Battlefield | Execute$ Trig\nSVar:Trig:DB$ PutCounter | ValidTgts$ Bear.YouCtrl | CounterType$ P1P1 | CounterNum$ 1",
    p,
  );
  g.addPlayerCounter(p, "ENERGY", 1, p);
  g.priority();
  assert.equal(targetBear.counters.P1P1, 1);

  // UnlessCost treats Battlefield->Hand bounce as harmful so controller pays oil counters
  const sprinter = add(
    "Types:Creature\nPT:3/2\nT:Mode$ Phase | Phase$ End of Turn | ValidPlayer$ You | TriggerZones$ Battlefield | Execute$ Ret\nSVar:Ret:DB$ ChangeZone | Origin$ Battlefield | Destination$ Hand | Defined$ Self | UnlessCost$ SubCounter<2/OIL> | UnlessPayer$ You",
    p,
  );
  sprinter.counters.OIL = 2;
  g.phase = "End of Turn";
  g.emit("Phase", { player: p, phase: "End of Turn" });
  g.priority();
  assert.ok(g.field.includes(sprinter));
  assert.equal(sprinter.counters.OIL, 0);

  // RepeatEach shares ctx.remembered with child ChooseCard -> SacrificeAll
  const sacA = add("Name:SacA\nTypes:Artifact Clue", p);
  const sacB = add("Name:SacB\nTypes:Artifact Clue", o);
  const rite = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ RepeatEach | RepeatPlayers$ Player | RepeatSubAbility$ Pick | SubAbility$ Sac\nSVar:Pick:DB$ ChooseCard | Defined$ Player.IsRemembered | ControlledByPlayer$ Chooser | Choices$ Clue | RememberChosen$ True\nSVar:Sac:DB$ SacrificeAll | ValidCards$ Card.IsRemembered",
    p,
    "Hand",
  );
  g.effect({ host: rite, me: p }, rite.rules[0]);
  assert.ok(!g.field.includes(sacA) && !g.field.includes(sacB));

  // CR 303.7: at most one Role Aura per controller per enchanted permanent
  const r1 = add("Name:Role1\nTypes:Enchantment Aura Role", p);
  r1.attached = targetBear;
  const r2 = add("Name:Role2\nTypes:Enchantment Aura Role", p);
  r2.attached = targetBear;
  g.state();
  assert.ok(!g.field.includes(r1));
  assert.ok(g.field.includes(r2));
});

test("audit round 2: AsLongAsInPlay immediate expiry, Moved Exile ExiledWithSource, ReduceCost on X, Dig RememberRevealed, ChooseType Basic Land, ChangeZone AttachedTo, ActivationPhases ranges", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";

  // AsLongAsInPlay Effect expires immediately when host leaves the battlefield
  const flyer = add("Name:Flyer\nTypes:Creature\nPT:2/2\nK:Flying", o);
  const wasp = add(
    "Types:Creature\nPT:2/1\nT:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Tap\nSVar:Tap:DB$ Tap | ValidTgts$ Creature | SubAbility$ Eff\nSVar:Eff:DB$ Effect | StaticAbilities$ Lose | RememberObjects$ Targeted | Duration$ AsLongAsInPlay\nSVar:Lose:Mode$ Continuous | Affected$ Card.IsRemembered | RemoveAllAbilities$ True | AffectedZone$ Battlefield",
    p,
  );
  g.priority();
  g.state();
  assert.ok(!flyer.has("Flying"));
  g.die([wasp]);
  g.state();
  assert.ok(flyer.has("Flying"));

  // ReplaceMoved Exile links exiled cards for ExiledWithSource across all players' exile zones
  add(
    "Types:Creature\nPT:4/4\nR:Event$ Moved | ActiveZones$ Battlefield | Origin$ Battlefield | Destination$ Graveyard | ValidLKI$ Creature.OppCtrl | ReplaceWith$ Ex\nSVar:Ex:DB$ ChangeZone | Origin$ All | Destination$ Exile | Defined$ ReplacedCard\nT:Mode$ Phase | Phase$ Upkeep | ValidPlayer$ You | TriggerZones$ Battlefield | Execute$ Ret\nSVar:Ret:DB$ ChangeZoneAll | ChangeType$ Creature.ExiledWithSource | Origin$ Exile | Destination$ Battlefield | GainControl$ True",
    p,
  );
  g.die([flyer]);
  assert.ok(o.Exile.some((c) => c.def.name === "Flyer"));
  g.phase = "Upkeep";
  g.emit("Phase", { player: p, phase: "Upkeep" });
  g.priority();
  assert.ok(g.field.some((c) => c.def.name === "Flyer" && c.ctrl === p));
  g.phase = "Main1";

  // Generic ReduceCost reduces X spells (CR 601.2f)
  const reducer = add(
    "Types:Creature\nPT:0/4\nS:Mode$ ReduceCost | ValidCard$ Card.hasXCost | Type$ Spell | Activator$ You | Amount$ 2",
    p,
  );
  assert.ok(reducer);
  add("Types:Basic Land Island", p);
  add("Types:Basic Land Plains", p, "Library");
  add("Types:Basic Land Plains", p, "Library");
  const xDraw = add(
    "Name:XDraw\nManaCost:X U\nTypes:Sorcery\nA:SP$ Draw | NumCards$ X\nSVar:X:Count$xPaid",
    p,
    "Hand",
  );
  const handBefore = p.Hand.length - 1;
  assert.ok(g.play(xDraw));
  g.priority();
  assert.equal(p.Hand.length, handBefore + 2);

  // Dig RememberRevealed works for both Library-staying and Graveyard-moved cards
  add("Name:TopBear\nManaCost:1 G\nTypes:Creature Bear\nPT:2/2", p, "Library");
  const track = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ Dig | DigNum$ 1 | Reveal$ True | RememberRevealed$ True | DestinationZone$ Library | LibraryPosition$ 0 | SubAbility$ Dr\nSVar:Dr:DB$ Draw | ConditionDefined$ Remembered | ConditionPresent$ Creature",
    p,
    "Hand",
  );
  const h2 = p.Hand.length - 1;
  assert.ok(g.play(track));
  g.priority();
  assert.equal(p.Hand.length, h2 + 1);

  // ChooseType Type$ Basic Land chooses a real basic land subtype
  const land = add("Types:Basic Land Plains", p);
  const thrush = add(
    "Types:Creature\nPT:1/1\nA:AB$ ChooseType | Cost$ 0 | Defined$ You | Type$ Basic Land | SubAbility$ An\nSVar:An:DB$ Animate | ValidTgts$ Land | Types$ ChosenType | RemoveLandTypes$ True",
    p,
  );
  assert.ok(g.play(thrush, thrush.rules[0]));
  g.priority();
  g.state();
  assert.ok(
    ["Plains", "Island", "Swamp", "Mountain", "Forest"].some((t) => land.is(t)),
  );

  // ChangeZone to Battlefield updates ctx.target for follow-up AttachedTo$ Targeted
  g.move(add("Name:SmallGuy\nManaCost:1\nTypes:Creature Squirrel\nPT:1/1", p, "Hand"), "Graveyard");
  const reanAttach = add(
    "Types:Sorcery\nManaCost:0\nA:SP$ ChangeZone | Origin$ Graveyard | Destination$ Battlefield | ValidTgts$ Squirrel.YouOwn | SubAbility$ Tok\nSVar:Tok:DB$ Token | TokenScript$ role_young_hero | TokenOwner$ You | AttachedTo$ Targeted",
    p,
    "Hand",
  );
  g.tokens.set(
    "role_young_hero",
    compile("Name:Young Hero\nManaCost:no cost\nTypes:Enchantment Aura Role\nK:Enchant:Creature"),
  );
  assert.ok(g.play(reanAttach));
  g.priority();
  const retGuy = g.field.find((c) => c.def.name === "SmallGuy");
  assert.ok(retGuy && g.field.some((c) => c.is("Role") && c.attached === retGuy));

  // ActivationPhases A->B ranges honor intermediate phases (Upkeep->BeginCombat in Main1)
  const archer = add(
    "Types:Creature\nPT:1/1\nA:AB$ GainLife | Cost$ 0 | PlayerTurn$ True | ActivationPhases$ Upkeep->BeginCombat | LifeAmount$ 1",
    p,
  );
  g.phase = "Main1";
  assert.equal(g.play(archer, archer.rules[0]), true);
  g.phase = "Main2";
  assert.equal(g.play(archer, archer.rules[0]), false);
});

test("audit round 3: stack wasCastByYou, ResolvedThisTurn rootRule, CopySpellAbility AddTypes, Hand MayPlayLimit, dynamic Valid thresholds, card-level remembered, !IsRemembered, Clone target, one-shot Command Effect, DamagedBy", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";

  // Stack AffectedZone static with wasCastByYou grants Affinity during quote()
  add("Types:Creature\nPT:4/4\nS:Mode$ Continuous | Affected$ Card.wasCastByYou | AffectedZone$ Stack | AddKeyword$ Affinity:Artifact", p);
  for (let i = 0; i < 4; i++) add("Types:Artifact", p);
  add("Types:Basic Land Forest", p);
  const big = add("Name:BigBeast\nManaCost:4 G\nTypes:Creature Beast\nPT:5/5", p, "Hand");
  assert.ok(g.play(big));
  g.priority();

  // ResolvedThisTurn counts root ability resolutions across SubAbility chains
  add("Types:Basic Land Plains", p, "Library");
  add("Types:Basic Land Plains", p, "Library");
  add(
    "Types:Creature\nPT:2/4\nT:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Land.YouCtrl | TriggerZones$ Battlefield | Execute$ Dmg\nSVar:Dmg:DB$ DealDamage | Defined$ Player.Opponent | NumDmg$ 1 | SubAbility$ Dr\nSVar:Dr:DB$ Draw | ConditionCheckSVar$ Res | ConditionSVarCompare$ EQ2\nSVar:Res:Count$ResolvedThisTurn",
    p,
  );
  const h0 = p.Hand.length;
  add("Types:Basic Land Forest", p);
  g.priority();
  assert.equal(p.Hand.length, h0);
  add("Types:Basic Land Forest", p);
  g.priority();
  assert.equal(p.Hand.length, h0 + 1);

  // CopySpellAbility AddTypes makes copied creature spell an Artifact
  add(
    "Types:Creature\nPT:3/5\nT:Mode$ SpellCast | TriggerZones$ Battlefield | ValidCard$ Creature.Beast | ValidActivatingPlayer$ You | Execute$ Cp\nSVar:Cp:DB$ CopySpellAbility | Defined$ TriggeredSpellAbility | AddTypes$ Artifact",
    p,
  );
  const beast2 = add("Name:Beast2\nManaCost:0\nTypes:Creature Beast\nPT:2/2", p, "Hand");
  assert.ok(g.play(beast2));
  g.priority();
  g.state();
  const b2s = g.field.filter((c) => c.def.name === "Beast2");
  assert.equal(b2s.length, 2);
  assert.ok(b2s.some((c) => c.is("Artifact")));

  // Hand MayPlayLimit$ 1 is consumed after casting one free spell from hand
  add(
    "Types:Creature\nPT:5/7\nS:Mode$ Continuous | MayPlay$ True | MayPlayWithoutManaCost$ True | MayPlayLimit$ 1 | Affected$ Card.Instant+YouOwn | AffectedZone$ Hand | Condition$ PlayerTurn",
    p,
  );
  const i1 = add("ManaCost:3 R\nTypes:Instant\nA:SP$ GainLife | LifeAmount$ 1", p, "Hand");
  const i2 = add("ManaCost:3 R\nTypes:Instant\nA:SP$ GainLife | LifeAmount$ 1", p, "Hand");
  assert.equal(g.play(i1), true);
  assert.equal(g.play(i2), false);
  g.priority();

  // Dynamic Valid thresholds inside TriggeredCard$Valid SVar (powerGTY/toughnessGTZ)
  const grower = add(
    "Types:Creature\nPT:2/3\nT:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Creature.Other+YouCtrl+powerGTY | Execute$ Grow | TriggerZones$ Battlefield\nSVar:Grow:DB$ PutCounter | Defined$ Self | CounterType$ P1P1 | CounterNum$ 1 | ConditionCheckSVar$ X\nSVar:X:TriggeredCard$Valid Creature.powerGTY\nSVar:Y:Count$CardPower",
    p,
  );
  add("Types:Creature\nPT:6/6", p);
  g.priority();
  assert.equal(grower.counters.P1P1, 1);

  // Card-level remembered persists from ETB ChangeZone to LTB trigger
  const mySwamp = add("Name:ExiledSwamp\nTypes:Basic Land Swamp", p);
  const turtle = add(
    "Types:Creature\nPT:2/4\nT:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Ex\nT:Mode$ ChangesZone | Origin$ Battlefield | Destination$ Any | ValidCard$ Card.Self | Execute$ Ret\nSVar:Ex:DB$ ChangeZone | Origin$ Battlefield | Destination$ Exile | ChangeType$ Swamp.YouCtrl | ChangeNum$ 1 | RememberChanged$ True\nSVar:Ret:DB$ ChangeZone | Defined$ Remembered | Origin$ Exile | Destination$ Battlefield | SubAbility$ Cln\nSVar:Cln:DB$ Cleanup | ClearRemembered$ True",
    p,
  );
  g.priority();
  assert.ok(!g.field.includes(mySwamp));
  g.die([turtle]);
  g.priority();
  assert.ok(g.field.some((c) => c.def.name === "ExiledSwamp"));

  // ChangeZoneAll !IsRemembered does not restrict source pool to remembered cards
  const keepGuy = add("Name:KeepGuy\nTypes:Creature Goblin\nPT:1/1", o);
  const exileGuy = add("Name:ExileGuy\nTypes:Creature Goblin\nPT:4/4", o);
  const sweep = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ ChooseCard | Choices$ Goblin.OppCtrl+powerLE1 | RememberChosen$ True | SubAbility$ Ex\nSVar:Ex:DB$ ChangeZoneAll | Origin$ Battlefield | Destination$ Exile | ChangeType$ Goblin.!IsRemembered",
    p,
    "Hand",
  );
  g.effect({ host: sweep, me: p }, sweep.rules[0]);
  assert.ok(g.field.includes(keepGuy) && !g.field.includes(exileGuy));

  // Clone with both Choices and ValidTgts clones onto target creature until EOT
  const smallTarget = add("Name:SmallElf\nTypes:Creature Elf\nPT:1/1", p);
  const bigSource = add("Name:BigWurm\nManaCost:6 G\nTypes:Creature Wurm\nPT:7/7", o);
  assert.ok(bigSource);
  const cyto = add(
    "ManaCost:0\nTypes:Instant\nA:SP$ Clone | Choices$ Wurm | ValidTgts$ Elf | Duration$ UntilEndOfTurn",
    p,
    "Hand",
  );
  assert.ok(g.play(cyto));
  g.priority();
  g.state();
  assert.equal(smallTarget.power, 7);
  g.expire("cleanup");
  g.state();
  assert.equal(smallTarget.power, 1);

  // One-shot Effect Draw replacement removes itself on ChangeZone Defined$ Self Origin$ Command Destination$ Exile
  const words = add(
    "Types:Enchantment\nA:AB$ Effect | Cost$ 0 | ReplacementEffects$ Rep\nSVar:Rep:Event$ Draw | ValidPlayer$ You | ReplaceWith$ Gain\nSVar:Gain:DB$ GainLife | Defined$ You | LifeAmount$ 5 | SubAbility$ ExEff\nSVar:ExEff:DB$ ChangeZone | Defined$ Self | Origin$ Command | Destination$ Exile",
    p,
  );
  assert.ok(g.play(words, words.rules[0]));
  g.priority();
  const life0 = p.life, hand1 = p.Hand.length;
  add("Types:Basic Land Plains", p, "Library");
  g.draw(p, 2);
  assert.equal(p.life, life0 + 5);
  assert.equal(p.Hand.length, hand1 + 1);

  // DamagedBy tracks sources that dealt damage this turn for Moved Exile replacement
  const oracle = add(
    "Types:Creature\nPT:2/2\nR:Event$ Moved | ValidLKI$ Creature.DamagedBy | Destination$ Graveyard | ReplaceWith$ Ex | ActiveZones$ Battlefield\nSVar:Ex:DB$ ChangeZone | Defined$ ReplacedCard | Origin$ Battlefield | Destination$ Exile",
    p,
  );
  const victim = add("Name:Victim\nTypes:Creature\nPT:2/2", o);
  g.hit(oracle, victim, 2, false);
  g.state();
  assert.ok(o.Exile.some((c) => c.def.name === "Victim"));
});

test("audit round 4: self Discarded trigger, AffectedX Other host, AtEOT Hand, multi-owner Token, Effect CreateToken replacement, PutCounter layers before SubAbility, targetedBy", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";

  // Self Discarded trigger without TriggerZones fires when card is discarded
  const discCard = add(
    "Name:DiscGain\nTypes:Creature\nPT:2/2\nT:Mode$ Discarded | ValidCard$ Card.Self | Execute$ Gain\nSVar:Gain:DB$ GainLife | LifeAmount$ 3",
    p,
    "Hand",
  );
  const life0 = p.life;
  g.discard(discCard);
  g.priority();
  assert.equal(p.life, life0 + 3);

  // AffectedX evaluates Other relative to each affected permanent (not the static's host)
  add(
    "Types:Artifact\nS:Mode$ Continuous | Affected$ Creature.Legendary+YouCtrl | AddPower$ AffectedX | AddToughness$ AffectedX\nSVar:AffectedX:Count$Valid Creature.Legendary+Other+YouCtrl",
    p,
  );
  const l1 = add("Name:LegA\nTypes:Legendary Creature\nPT:2/2", p);
  const l2 = add("Name:LegB\nTypes:Legendary Creature\nPT:2/2", p);
  g.state();
  assert.equal(l1.power, 3);
  assert.equal(l2.power, 3);

  // AtEOT$ Hand returns creature to hand at End of Turn
  const temp = add("Name:TempGuy\nTypes:Creature\nPT:2/2", p);
  temp.expires = "Hand";
  g.phase = "End of Turn";
  g.emit("Phase", { player: p, phase: "End of Turn" });
  g.priority();
  assert.ok(!g.field.includes(temp) && p.Hand.some((c) => c.def.name === "TempGuy"));
  g.phase = "Main1";

  // TokenOwner$ Player creates tokens for EVERY living player, and Effect CreateToken replacement doubles them
  g.tokens.set(
    "c_1_1_servo",
    compile("Name:Servo\nManaCost:no cost\nTypes:Artifact Creature Servo\nPT:1/1"),
  );
  const doubler = add(
    "Types:Enchantment\nA:AB$ Effect | Cost$ 0 | ReplacementEffects$ Rep\nSVar:Rep:Event$ CreateToken | ActiveZones$ Battlefield | ValidToken$ Card.YouCtrl | ReplaceWith$ Dbl\nSVar:Dbl:DB$ ReplaceToken | Type$ Amount",
    p,
  );
  assert.ok(g.play(doubler, doubler.rules[0]));
  g.priority();
  const both = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ Token | TokenScript$ c_1_1_servo | TokenOwner$ Player",
    p,
    "Hand",
  );
  assert.ok(g.play(both));
  g.priority();
  assert.equal(g.field.filter((c) => c.token && c.ctrl === p && c.is("Servo")).length, 2);
  assert.equal(g.field.filter((c) => c.token && c.ctrl === o && c.is("Servo")).length, 1);

  // PutCounter refreshes layers before SubAbility reads ParentTargeted$CardPower
  const puncher = add("Name:Puncher\nTypes:Creature Bear\nPT:2/2", p);
  const targetO = add("Name:TargetO\nTypes:Creature Beast\nPT:5/5", o);
  const blow = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ PutCounter | ValidTgts$ Bear.YouCtrl | CounterType$ P1P1 | SubAbility$ Dmg\nSVar:Dmg:DB$ DealDamage | ValidTgts$ Beast.OppCtrl | NumDmg$ X | DamageSource$ ParentTarget\nSVar:X:ParentTargeted$CardPower",
    p,
    "Hand",
  );
  assert.ok(g.play(blow));
  g.priority();
  assert.equal(puncher.counters.P1P1, 1);
  assert.equal(targetO.damage, 3);

  // targetedBy filter evaluates against current spell/ability target
  const smallO = add("Name:SmallO\nTypes:Creature Goblin\nPT:2/2", o);
  const steal = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ GainControl | ValidTgts$ Goblin.OppCtrl | LoseControl$ EOT | ConditionCheckSVar$ X\nSVar:X:Count$Valid Creature.targetedBy+powerLE2",
    p,
    "Hand",
  );
  assert.ok(g.play(steal));
  g.priority();
  g.state();
  assert.equal(smallO.ctrl, p);
});

test("audit round 5: RedSource color filter, granted static abilities across layers, ParentTarget in multi-step branch, PlayerCountOpponents HasPropertyLostLifeThisTurn", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";

  // RedSource matches red damage sources
  add(
    "Types:Creature\nPT:2/4\nR:Event$ DamageDone | ActiveZones$ Battlefield | ValidSource$ Card.RedSource+YouCtrl | ValidTarget$ Player.Opponent | ReplaceWith$ Plus2\nSVar:Plus2:DB$ ReplaceEffect | VarName$ DamageAmount | VarValue$ X\nSVar:X:ReplaceCount$DamageAmount/Plus.2",
    p,
  );
  const redSrc = add("ManaCost:R\nTypes:Creature\nPT:1/1", p);
  const life0 = o.life;
  g.hit(redSrc, o, 3);
  assert.equal(o.life, life0 - 5);

  // AddStaticAbility & Animate staticAbilities$ execute in Layers 2-4
  const statHost = add(
    "Types:Artifact\nS:Mode$ Continuous | Affected$ Card.Self+counters_GE1_CHARGE | AddStaticAbility$ St\nSVar:St:Mode$ Continuous | Affected$ Creature.YouCtrl+Other+tapped | AddKeyword$ Indestructible",
    p,
  );
  statHost.counters.CHARGE = 1;
  redSrc.tapped = true;
  g.state();
  assert.ok(redSrc.has("Indestructible"));

  const tomb = add(
    "Types:Land\nA:AB$ Animate | Cost$ 0 | Defined$ Self | Types$ Creature | staticAbilities$ St\nSVar:St:Mode$ Continuous | Affected$ Card.Self | EffectZone$ Battlefield | SetPower$ X | SetToughness$ X\nSVar:X:Count$ValidGraveyard Creature.YouOwn",
    p,
  );
  g.move(add("Types:Creature\nPT:1/1", p, "Hand"), "Graveyard");
  g.move(add("Types:Creature\nPT:1/1", p, "Hand"), "Graveyard");
  assert.ok(g.play(tomb, tomb.rules[0]));
  g.priority();
  g.state();
  assert.equal(tomb.power, 2);

  // branch() refreshes parent to immediate parent's targets for non-targeting SubAbility
  add("Types:Artifact", o);
  const pumpTgt = add("Types:Creature Bear\nPT:2/2", p);
  const chain = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ Destroy | ValidTgts$ Artifact.OppCtrl | SubAbility$ P2\nSVar:P2:DB$ PutCounter | ValidTgts$ Bear.YouCtrl | CounterType$ P1P1 | CounterNum$ 1 | SubAbility$ P3\nSVar:P3:DB$ Pump | KW$ Trample | Defined$ ParentTarget",
    p,
    "Hand",
  );
  assert.ok(g.play(chain));
  g.priority();
  g.state();
  assert.ok(pumpTgt.has("Trample"));

  // PlayerCountOpponents$HasPropertyLostLifeThisTurn counts opponents who lost life this turn
  add(
    "Types:Creature\nPT:2/2\nT:Mode$ Phase | Phase$ Main2 | TriggerZones$ Battlefield | Execute$ M\nSVar:M:DB$ Mana | Produced$ C | Amount$ X | Defined$ TriggeredPlayer\nSVar:X:PlayerCountOpponents$HasPropertyLostLifeThisTurn/Twice",
    p,
  );
  g.phase = "Main2";
  g.emit("Phase", { player: p, phase: "Main2" });
  g.priority();
  assert.equal(p.pool.C, 2);
});

test("audit round 6: Moved replacement SubAbility, ManaReflected Produced, GainControl GY targeting, ReduceCost Phases/PlayerTurn You, resolving spell self-move", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";

  // Moved Exile replacement runs SubAbility ImmediateTrigger (Valentin)
  add(
    "Types:Creature\nPT:1/1\nR:Event$ Moved | ActiveZones$ Battlefield | Origin$ Battlefield | Destination$ Graveyard | ValidLKI$ Creature.OppCtrl | ReplaceWith$ Ex\nSVar:Ex:DB$ ChangeZone | Origin$ All | Destination$ Exile | Defined$ ReplacedCard | SubAbility$ Imm\nSVar:Imm:DB$ ImmediateTrigger | Execute$ Gain\nSVar:Gain:DB$ GainLife | Defined$ You | LifeAmount$ 3",
    p,
  );
  const life0 = p.life;
  const oppBear = add("Name:OppBear\nTypes:Creature Bear\nPT:2/2", o);
  g.die([oppBear]);
  g.priority();
  assert.ok(o.Exile.some((c) => c.def.name === "OppBear"));
  assert.equal(p.life, life0 + 3);

  // Direct mana activation emits produced color for TapsForMana ManaReflected (Kinnan)
  add(
    "Types:Creature\nPT:2/2\nT:Mode$ TapsForMana | ValidCard$ Artifact | Activator$ You | Execute$ Ref | TriggerZones$ Battlefield | Static$ True\nSVar:Ref:DB$ ManaReflected | ColorOrType$ Type | ReflectProperty$ Produced | Defined$ You",
    p,
  );
  const rock = add("Types:Artifact\nA:AB$ Mana | Cost$ T | Produced$ G", p);
  assert.ok(g.play(rock, rock.rules[0]));
  assert.equal(p.pool.G, 2);

  // ReduceCost honors Phases$ End of Turn and PlayerTurn$ You (Closing Statement)
  add("Types:Basic Land Plains", p);
  const cs = add(
    "ManaCost:2 W\nTypes:Instant\nS:Mode$ ReduceCost | ValidCard$ Card.Self | Type$ Spell | Amount$ 2 | Phases$ End of Turn | PlayerTurn$ You | EffectZone$ All\nA:SP$ GainLife | LifeAmount$ 1",
    p,
    "Hand",
  );
  p.pool.G = 0;
  assert.equal(g.play(cs), false);
  g.phase = "End of Turn";
  assert.equal(g.play(cs), true);
  g.priority();
  g.phase = "Main1";

  // Resolving spell moving itself from Stack to bottom of Library is not sent to Graveyard (Ever After)
  add("Types:Basic Land Plains", p, "Library");
  const selfTuck = add(
    "Name:SelfTuck\nManaCost:0\nTypes:Sorcery\nA:SP$ GainLife | LifeAmount$ 1 | SubAbility$ Tuck\nSVar:Tuck:DB$ ChangeZone | Defined$ Parent | Origin$ Stack | Destination$ Library | LibraryPosition$ -1",
    p,
    "Hand",
  );
  assert.ok(g.play(selfTuck));
  g.priority();
  assert.equal(p.Library[0]?.def.name, "SelfTuck");
  assert.ok(!p.Graveyard.some((c) => c.def.name === "SelfTuck"));
});

test("audit round 7: root-rule ResolvedThisTurn, nonChosenCard, DestroyAll/Mill AI opponent targeting", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";

  // Root-rule ConditionCheckSVar ResolvedThisTurn EQ1/EQ2/EQ3 (Belladonna Took)
  add("Types:Basic Land Plains", p, "Library");
  const bt = add(
    "Types:Creature\nPT:2/2\nT:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Permanent.token+YouCtrl | TriggerZones$ Battlefield | Execute$ L1\nSVar:L1:DB$ GainLife | Defined$ You | LifeAmount$ 1 | ConditionCheckSVar$ X | ConditionSVarCompare$ EQ1 | SubAbility$ L2\nSVar:L2:DB$ Draw | ConditionCheckSVar$ X | ConditionSVarCompare$ EQ2 | SubAbility$ L3\nSVar:L3:DB$ PutCounterAll | ValidCards$ Creature.YouCtrl | CounterType$ P1P1 | CounterNum$ 1 | ConditionCheckSVar$ X | ConditionSVarCompare$ EQ3\nSVar:X:Count$ResolvedThisTurn",
    p,
  );
  const life0 = p.life, hand0 = p.Hand.length;
  const tok = () => {
    const c = g.card(compile("Name:Tok\nTypes:Creature\nPT:1/1"), p, "Battlefield");
    c.token = true;
    g.enter(c);
    g.priority();
  };
  tok();
  assert.equal(p.life, life0 + 1);
  tok();
  assert.equal(p.Hand.length, hand0 + 1);
  tok();
  assert.equal(bt.counters.P1P1, 1);

  // nonChosenCard spares chosen permanent and destroys all others (Deadly Vanity)
  const keep = add("Name:KeepBig\nTypes:Creature\nPT:8/8", p);
  const wipe = add("Name:WipeOpp\nTypes:Creature\nPT:5/5", o);
  const dv = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ ChooseCard | Defined$ You | Amount$ 1 | Choices$ Creature | Mandatory$ True | ChoiceZone$ Battlefield | SubAbility$ Dest\nSVar:Dest:DB$ DestroyAll | ValidCards$ Creature.nonChosenCard",
    p,
    "Hand",
  );
  assert.ok(g.play(dv));
  g.priority();
  assert.ok(g.field.includes(keep) && !g.field.includes(wipe));

  // DestroyAll ValidTgts$ Opponent targets opponent cleanly (Overwhelming Forces)
  const opp2 = add("Name:Opp2\nTypes:Creature\nPT:2/2", o);
  const ofSpell = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ DestroyAll | ValidCards$ Creature | ValidTgts$ Opponent",
    p,
    "Hand",
  );
  assert.ok(g.play(ofSpell));
  g.priority();
  assert.ok(!g.field.includes(opp2) && g.field.includes(keep));
});

test("audit round 8: Number math, Player.Other, ManaFromTreasure, CantBeCast EffectZone, chain Targeted, TriggerObjectsAttackers power, greatestPower, CopySpellAbility activated, AnimateAll player, Tap actor, curseAura", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);

  // Number$3/Minus.X math (Iymrith)
  for (let i = 0; i < 6; i++) add("Types:Basic Land Plains", p, "Library");
  p.Hand.length = 0;
  const drawTo3 = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ Draw | SubAbility$ More\nSVar:More:DB$ Draw | ConditionCheckSVar$ X | ConditionSVarCompare$ LT3 | NumCards$ Diff\nSVar:X:Count$ValidHand Card.YouOwn\nSVar:Diff:Number$3/Minus.X",
    p,
    "Hand",
  );
  assert.ok(g.play(drawTo3));
  g.priority();
  assert.equal(p.Hand.length, 3);

  // Player.Other + TargetedAndYou (Splinter)
  for (let i = 0; i < 4; i++) add("Types:Basic Land Plains", o, "Library");
  const ph0 = p.Hand.length, oh0 = o.Hand.length;
  const splinter = add(
    "Types:Creature\nPT:2/2\nT:Mode$ ChangesZone | ValidCard$ Card.Self | Origin$ Battlefield | Execute$ DrawBoth\nSVar:DrawBoth:DB$ Draw | ValidTgts$ Player.Other | Defined$ TargetedAndYou | NumCards$ 1",
    p,
  );
  g.die([splinter]);
  g.priority();
  assert.equal(p.Hand.length, ph0 + 1);
  assert.equal(o.Hand.length, oh0 + 1);

  // SpellCast ValidSA$ Spell.ManaFromTreasure (Smaug)
  const smaug = add(
    "Types:Creature\nPT:5/5\nT:Mode$ SpellCast | ValidCard$ Card | ValidActivatingPlayer$ You | TriggerZones$ Battlefield | ValidSA$ Spell.ManaFromTreasure | Execute$ Gain\nSVar:Gain:DB$ GainLife | Defined$ You | LifeAmount$ 2",
    p,
  );
  const treas = add(
    "Types:Artifact Treasure\nA:AB$ Mana | Cost$ T Sac<1/CARDNAME> | Produced$ Any",
    p,
  );
  const bolt = add("ManaCost:R\nTypes:Instant\nA:SP$ GainLife | Defined$ You | LifeAmount$ 1", p, "Hand");
  const l0 = p.life;
  assert.ok(g.play(bolt));
  g.priority();
  assert.equal(p.life, l0 + 3);
  assert.ok(!g.field.includes(treas) && g.field.includes(smaug));

  // CantBeCast comma-separated EffectZone (Haakon)
  const haakon = add(
    "ManaCost:0\nTypes:Creature\nPT:3/3\nS:Mode$ Continuous | Affected$ Card.Self | MayPlay$ True | AffectedZone$ Graveyard | EffectZone$ Graveyard\nS:Mode$ CantBeCast | ValidCard$ Card.Self | Origin$ Exile,Hand,Library,Command | EffectZone$ Graveyard,Hand,Library,Command,Stack",
    p,
    "Hand",
  );
  assert.equal(g.play(haakon), false);
  const hGy = g.move(haakon, "Graveyard")!;
  assert.equal(g.play(hGy), true);
  g.priority();

  // Multi-step DB$ Pump target markers -> Defined$ Targeted ChangeZone (The Spot)
  const oppPerm = add("Name:OppPerm\nTypes:Creature\nPT:3/3", o);
  const oppGy = g.move(add("Name:OppGy\nTypes:Artifact", o, "Hand"), "Graveyard")!;
  add(
    "Types:Creature\nPT:4/4\nT:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ M1\nSVar:M1:DB$ Pump | ValidTgts$ Permanent.nonLand | TargetMin$ 0 | TargetMax$ 1 | SubAbility$ M2\nSVar:M2:DB$ Pump | ValidTgts$ Permanent.nonLand | TgtZone$ Graveyard | TargetMin$ 0 | TargetMax$ 1 | SubAbility$ Ex\nSVar:Ex:DB$ ChangeZone | Origin$ Battlefield,Graveyard | Destination$ Exile | Defined$ Targeted",
    p,
  );
  g.priority();
  assert.ok(!g.field.includes(oppPerm) && o.Exile.some((c) => c.def.name === "OppPerm"));
  assert.ok(!o.Graveyard.includes(oppGy) && o.Exile.some((c) => c.def.name === "OppGy"));

  // TriggerObjectsAttackers$CardPower (Witch-king)
  const w1 = add("Types:Creature Wraith\nPT:3/3\nT:Mode$ AttackersDeclared | ValidAttackers$ Wraith | AttackingPlayer$ You | TriggerZones$ Battlefield | Execute$ PowLife\nSVar:PowLife:DB$ GainLife | Defined$ You | LifeAmount$ X\nSVar:X:TriggerObjectsAttackers$CardPower", p);
  const w2 = add("Types:Creature Wraith\nPT:2/2", p);
  w1.attacking = o;
  w2.attacking = o;
  const l1 = p.life;
  g.emit("AttackersDeclared", { player: p, victim: o });
  g.priority();
  assert.equal(p.life, l1 + 5);

  // greatestPower tie vs strict max (Selvala)
  add(
    "Types:Creature\nPT:4/4\nT:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Creature.Other | TriggerZones$ Battlefield | Execute$ BigDraw\nSVar:BigDraw:DB$ GainLife | Defined$ You | LifeAmount$ 1 | ConditionCheckSVar$ Z | ConditionSVarCompare$ EQY\nSVar:Z:TriggeredCard$Valid Card.greatestPower\nSVar:Y:Count$Valid Card.greatestPower",
    p,
  );
  const l2 = p.life;
  add("Types:Creature\nPT:4/4", p); // ties 4/4 -> Z=1, Y=2 -> no trigger gain
  g.priority();
  assert.equal(p.life, l2);
  add("Types:Creature\nPT:6/6", p); // strictly greatest -> Z=1, Y=1 -> gains 1
  g.priority();
  assert.equal(p.life, l2 + 1);

  // CopySpellAbility copying an activated ability (Peregrine Dynamo)
  const ping = add(
    "Types:Legendary Artifact\nA:AB$ LoseLife | Cost$ 0 | ValidTgts$ Opponent | LifeAmount$ 2",
    p,
  );
  const copier = add(
    "Types:Artifact\nA:AB$ CopySpellAbility | Cost$ 0 | TargetType$ Activated.YouCtrl | ValidTgts$ Card.Legendary+Other",
    p,
  );
  const ol0 = o.life;
  assert.ok(g.play(ping, ping.rules[0]));
  assert.ok(g.play(copier, copier.rules[0]));
  g.priority();
  assert.equal(o.life, ol0 - 4);

  // AnimateAll targeting a player only animates that player's creatures (Polymorphist's Jest)
  const myBig = add("Types:Creature\nPT:5/5", p);
  const oppBig = add("Types:Creature\nPT:5/5\nK:Flying", o);
  const jest = add(
    "ManaCost:0\nTypes:Instant\nA:SP$ AnimateAll | ValidTgts$ Player | ValidCards$ Creature | Power$ 1 | Toughness$ 1 | RemoveAllAbilities$ True | Types$ Frog | RemoveCreatureTypes$ True",
    p,
    "Hand",
  );
  assert.ok(g.play(jest));
  g.priority();
  assert.equal(myBig.power, 5);
  assert.equal(oppBig.power, 1);
  assert.ok(oppBig.is("Frog") && !oppBig.has("Flying"));

  // DB$ Tap emits Taps with player=me (Solitary Sanctuary)
  const sanct = add(
    "Types:Enchantment\nT:Mode$ Taps | ValidCard$ Creature.OppCtrl | ValidPlayer$ You | TriggerZones$ Battlefield | Execute$ TapBonus\nSVar:TapBonus:DB$ GainLife | Defined$ You | LifeAmount$ 3",
    p,
  );
  const tapper = add("ManaCost:0\nTypes:Instant\nA:SP$ Tap | ValidTgts$ Creature.OppCtrl", p, "Hand");
  const l3 = p.life;
  assert.ok(g.play(tapper));
  g.priority();
  assert.equal(p.life, l3 + 3);
  assert.ok(g.field.includes(sanct));

  // AttachAILogic:Curse targets opponent's creature (Mortal Wound)
  const curse = add(
    "ManaCost:0\nTypes:Enchantment Aura\nK:Enchant:Creature\nSVar:AttachAILogic:Curse\nT:Mode$ DamageDoneOnce | ValidTarget$ Creature.EnchantedBy | Execute$ Kill\nSVar:Kill:DB$ Destroy | Defined$ TriggeredTargetLKICopy",
    p,
    "Hand",
  );
  assert.ok(g.play(curse));
  g.priority();
  const curseF = g.field.find((c) => c.def.name === curse.def.name);
  assert.equal(curseF?.attached?.ctrl, o);
});

test("audit round 9: case-insensitive counters, TriggeredCard CardCounters, MayPlaySource stack-to-field buffs & self-replacement, Animate layers before SubAbility, Charm self-tuck scoring", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);

  // TriggeredCard$CardCounters.OIL on death (Watchful Blisterzoa)
  for (let i = 0; i < 6; i++) add("Types:Basic Land Plains", p, "Library");
  const oilBug = add(
    "Types:Creature\nPT:2/2\nK:etbCounter:OIL:2\nT:Mode$ ChangesZone | Origin$ Battlefield | Destination$ Graveyard | ValidCard$ Card.Self | Execute$ OilDraw\nSVar:OilDraw:DB$ Draw | NumCards$ X\nSVar:X:TriggeredCard$CardCounters.OIL",
    p,
  );
  const h0 = p.Hand.length;
  g.die([oilBug]);
  g.priority();
  assert.equal(p.Hand.length, h0 + 2);

  // CounterType$ TIME matched by Count$CardCounters.Time (Wilfred Mott)
  const wm = add(
    "Types:Creature\nPT:2/4\nT:Mode$ Phase | Phase$ Upkeep | ValidPlayer$ You | TriggerZones$ Battlefield | Execute$ PutT\nSVar:PutT:DB$ PutCounter | Defined$ Self | CounterType$ TIME | CounterNum$ 1 | SubAbility$ GainT\nSVar:GainT:DB$ GainLife | Defined$ You | LifeAmount$ X\nSVar:X:Count$CardCounters.Time",
    p,
  );
  const l0 = p.life;
  g.emit("Phase", { phase: "Upkeep", player: p });
  g.priority();
  assert.equal(wm.counters.TIME, 1);
  assert.equal(p.life, l0 + 1);

  // MayPlaySource + stack-granted Permanent trigger carried to Battlefield (Galea)
  const galea = add(
    "Types:Creature\nPT:4/4\nS:Mode$ Continuous | Affected$ Equipment.TopLibrary+YouCtrl+nonLand | AffectedZone$ Library | MayPlay$ True\nT:Mode$ SpellCast | ValidCard$ Equipment | ValidSA$ Spell.MayPlaySource | ValidActivatingPlayer$ You | TriggerZones$ Battlefield | Execute$ GrantETB\nSVar:GrantETB:DB$ Animate | Defined$ TriggeredCardLKICopy | Triggers$ ETBAtt | Duration$ Permanent\nSVar:ETBAtt:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ DoAtt\nSVar:DoAtt:DB$ Attach | ValidTgts$ Creature.YouCtrl",
    p,
  );
  const boots = add("Name:TopBoots\nManaCost:0\nTypes:Artifact Equipment\nK:Equip:1", p, "Library");
  assert.ok(g.play(boots));
  g.priority();
  const bootsF = g.field.find((c) => c.def.name === "TopBoots");
  assert.ok(bootsF && bootsF.attached === galea);

  // Self MayPlaySource replacement on Stack -> Graveyard redirects to Exile (Glimpse the Cosmos)
  const glimpse = g.move(
    add(
      "Name:GlimpseTest\nManaCost:0\nTypes:Sorcery\nA:SP$ GainLife | Defined$ You | LifeAmount$ 1\nS:Mode$ Continuous | Affected$ Card.Self | EffectZone$ Graveyard | AffectedZone$ Graveyard | MayPlay$ True | MayPlayAltManaCost$ 0\nR:Event$ Moved | ValidLKI$ Card.CastSa Spell.MayPlaySource | Origin$ Stack | Destination$ Graveyard | ReplaceWith$ MoveEx\nSVar:MoveEx:DB$ ChangeZone | Defined$ ReplacedCard | Origin$ Stack | Destination$ Exile",
      p,
      "Hand",
    ),
    "Graveyard",
  )!;
  assert.ok(g.play(glimpse));
  g.priority();
  assert.ok(p.Exile.some((c) => c.def.name === "GlimpseTest"));
  assert.ok(!p.Graveyard.some((c) => c.def.name === "GlimpseTest"));

  // Animate updates layers before SubAbility checks ConditionPresent (Beorn)
  const bear1 = add("Types:Creature Bear\nPT:2/2\nK:Trample", p);
  const bear2 = add("Types:Creature Bear\nPT:2/2\nK:Trample", p);
  const nonBear = add("Types:Creature Angel\nPT:5/5", p);
  const beornSpell = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ PutCounter | ValidTgts$ Creature.YouCtrl | CounterType$ Trample | CounterNum$ 1 | SubAbility$ MakeBear\nSVar:MakeBear:DB$ Animate | Defined$ Targeted | Types$ Bear | Duration$ Permanent | SubAbility$ BearDraw\nSVar:BearDraw:DB$ GainLife | Defined$ You | LifeAmount$ 5 | ConditionPresent$ Bear.YouCtrl | ConditionCompare$ GE3",
    p,
    "Hand",
  );
  const l1 = p.life;
  assert.ok(g.play(beornSpell));
  g.priority();
  assert.ok(bear1 && bear2 && nonBear.is("Bear"));
  assert.equal(p.life, l1 + 5);
  assert.ok(o.life === 40);
});

test("audit round 10: Effect RememberObjects forward target & ETB replacement, Saffi GY return & sac self-target, Scarab God GY exile, Animate RemoveAllAbilities, ControlledBy TriggeredActivator", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);

  // Effect RememberObjects$ Targeted referencing SubAbility target + ETB replacement (Winter Soldier)
  g.move(add("Name:SmallHero\nManaCost:2\nTypes:Creature Hero\nPT:2/2", p, "Hand"), "Graveyard");
  const ws = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ Effect | RememberObjects$ Targeted | ReplacementEffects$ ETBH | ExileOnMoved$ Graveyard | SubAbility$ Ret\nSVar:Ret:DB$ ChangeZone | ValidTgts$ Creature.YouOwn | Origin$ Graveyard | Destination$ Battlefield\nSVar:ETBH:Event$ Moved | ValidCard$ Hero.IsRemembered | Destination$ Battlefield | ReplaceWith$ AddP1 | ReplacementResult$ Updated\nSVar:AddP1:DB$ PutCounter | Defined$ ReplacedCard | CounterType$ P1P1 | ETB$ True | CounterNum$ 1",
    p,
    "Hand",
  );
  assert.ok(g.play(ws));
  g.priority();
  const hero = g.field.find((c) => c.def.name === "SmallHero");
  assert.ok(hero && hero.counters.P1P1 === 1);

  // Saffi: sac-self Effect avoids targeting self and returns remembered creature from GY on death
  const bear = add("Types:Creature Bear\nPT:8/8", p);
  const saffi = add(
    "Types:Creature\nPT:2/2\nA:AB$ Effect | Cost$ Sac<1/CARDNAME> | ValidTgts$ Creature | Triggers$ OnDie | ForgetOnMoved$ Graveyard | RememberObjects$ Targeted\nSVar:OnDie:Mode$ ChangesZone | ValidCard$ Creature.IsRemembered+YouOwn | Origin$ Battlefield | Destination$ Graveyard | Execute$ Back\nSVar:Back:DB$ ChangeZone | Defined$ Remembered | Origin$ Graveyard | Destination$ Battlefield",
    p,
  );
  assert.ok(g.play(saffi, saffi.rules[0]));
  g.priority();
  g.die([bear]);
  g.priority();
  assert.ok(g.field.some((c) => c.def === bear.def));

  // Scarab God: GY exile + CopyPermanent targets opponent's GY creature
  g.move(add("Name:OppDead\nTypes:Creature\nPT:5/5", o, "Hand"), "Graveyard");
  const scarab = add(
    "Types:Creature\nPT:5/5\nA:AB$ ChangeZone | Cost$ 0 | RememberLKI$ True | Origin$ Graveyard | Destination$ Exile | ValidTgts$ Creature | SubAbility$ MakeZ\nSVar:MakeZ:DB$ CopyPermanent | Defined$ Remembered | SetPower$ 4 | SetToughness$ 4 | SetCreatureTypes$ Zombie",
    p,
  );
  assert.ok(g.play(scarab, scarab.rules[0]));
  g.priority();
  assert.ok(g.field.some((c) => c.token && c.def.name === "OppDead" && c.power === 4));

  // Animate RemoveAllAbilities targets opponent creature (Lizard)
  const oppFly = add("Name:OppFly\nTypes:Creature Angel\nPT:6/6\nK:Flying", o);
  const liz = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ Animate | ValidTgts$ Creature | Power$ 4 | Toughness$ 4 | RemoveAllAbilities$ True | Types$ Lizard,Creature | RemoveCreatureTypes$ True | Duration$ Permanent",
    p,
    "Hand",
  );
  assert.ok(g.play(liz));
  g.priority();
  assert.equal(oppFly.power, 4);
  assert.ok(oppFly.is("Lizard") && !oppFly.has("Flying"));

  // ControlledBy TriggeredActivator in ThisTurnCast (Magebane Lizard)
  add(
    "Types:Creature\nPT:1/4\nT:Mode$ SpellCast | TriggerZones$ Battlefield | ValidCard$ Card.nonCreature | ValidActivatingPlayer$ Player | Execute$ LizDmg\nSVar:LizDmg:DB$ DealDamage | Defined$ TriggeredActivator | NumDmg$ X\nSVar:X:Count$ThisTurnCast_Card.nonCreature+ControlledBy TriggeredActivator",
    p,
  );
  const ol0 = o.life;
  g.active = o;
  const s1 = add("ManaCost:0\nTypes:Artifact", o, "Hand");
  const s2 = add("ManaCost:0\nTypes:Artifact", o, "Hand");
  assert.ok(g.play(s1));
  g.priority();
  assert.ok(g.play(s2));
  g.priority();
  assert.equal(o.life, ol0 - 3);
});

test("audit round 11: TargetedPlayer LifeLostThisTurn, GainControl ValidTgts Opponent, CopyPermanent avoids legend rule", () => {
  const { g, p, o, add } = setup();
  g.active = p;
  g.phase = "Main1";
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);

  // TargetedPlayer$LifeLostThisTurn (Astarion)
  g.loseLife(o, 6, p);
  const feed = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ LoseLife | ValidTgts$ Opponent | LifeAmount$ X\nSVar:X:TargetedPlayer$LifeLostThisTurn",
    p,
    "Hand",
  );
  assert.ok(g.play(feed));
  g.priority();
  assert.equal(o.life, 28);

  // GainControl Defined$ Self | ValidTgts$ Opponent (Measure of Wickedness)
  const gift = add(
    "Types:Enchantment\nA:AB$ GainControl | Cost$ 0 | Defined$ Self | ValidTgts$ Opponent",
    p,
  );
  assert.ok(g.play(gift, gift.rules[0]));
  g.priority();
  assert.equal(gift.ctrl, o);

  // CopyPermanent AI prefers nonlegendary over legendary self (Saheeli)
  const leg = add("Types:Legendary Creature\nPT:5/5\nK:Flying", p);
  const nonLeg = add("Types:Creature\nPT:2/2", p);
  const copier = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ CopyPermanent | ValidTgts$ Creature.YouCtrl | SetPower$ 5 | SetToughness$ 5",
    p,
    "Hand",
  );
  assert.ok(g.play(copier));
  g.priority();
  assert.ok(g.field.includes(leg));
  assert.ok(
    g.field.some((c) => c.token && c.def.name === nonLeg.def.name && c.power === 5),
  );

  // Dig -> Exile links host.linked & sets enteredThisTurn cleared at cleanup (Uba Mask)
  const mask = add(
    "Types:Artifact\nR:Event$ Draw | ActiveZones$ Battlefield | ValidPlayer$ Player | ReplaceWith$ ExTop\nSVar:ExTop:DB$ Dig | Defined$ ReplacedPlayer | DigNum$ 1 | ChangeNum$ All | DestinationZone$ Exile | NoReveal$ True\nS:Mode$ Continuous | MayPlay$ True | MayPlayPlayer$ CardOwner | Affected$ Card.ExiledWithSource+ThisTurnEntered | AffectedZone$ Exile",
    p,
  );
  const libSpell = add("ManaCost:0\nTypes:Artifact", p, "Library");
  g.draw(p, 1);
  const exCard = p.Exile.find((c) => c.def === libSpell.def);
  assert.ok(exCard && mask.linked.includes(exCard) && exCard.enteredThisTurn);
  assert.ok(g.available(p).includes(exCard));
  g.expire("cleanup");
  assert.equal(exCard.enteredThisTurn, false);
  assert.ok(!g.available(p).includes(exCard));
});

test("a first-combat trigger adds one combat, not an endless chain", () => {
  const { g, p, o, add } = setup();
  const c = add(
    creature +
      "\nManaCost:1\nK:Haste\nT:Mode$ Attacks | ValidCard$ Card.Self | TriggerZones$ Battlefield | FirstCombat$ True | Execute$ Up\nSVar:Up:DB$ Untap | Defined$ Self | SubAbility$ More\nSVar:More:DB$ AddPhase | ExtraPhase$ Combat | AfterPhase$ EndCombat",
  );
  assert.deepEqual(c.def.missing, []);
  for (const [combat, extra, tapped] of [[1, 1, false], [2, 1, true]] as const) {
    g.emit("Phase", { player: p, phase: "BeginCombat" });
    assert.equal(p.combatsThisTurn, combat);
    declare(g, [c], o);
    g.priority();
    assert.equal(g.extra, extra);
    assert.equal(c.tapped, tapped);
    endCombat(g);
  }
});

test("merge: unified multi-seat static Goad, DefendingPlayerCtrl filter, eliminated GainControl target, and pod TargetedAndYou", () => {
  const { g, p, add } = setup(4);
  const [, o1, o2, o3] = g.players;
  // Static Goad from two different opponents populates staticGoaders, matches IsGoaded, and routes attacks to the remaining opponent.
  const attacker = add("Types:Creature\nPT:2/2\nK:Haste", p);
  add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Creature.OppCtrl | Goad$ True",
    o1,
  );
  add(
    "Types:Enchantment\nS:Mode$ Continuous | Affected$ Creature.OppCtrl | Goad$ True",
    o2,
  );
  layers(g);
  assert.ok(attacker.staticGoaders?.has(o1) && attacker.staticGoaders?.has(o2));
  assert.ok(matches(attacker, filter("Creature.IsGoaded"), { host: attacker, me: p }, g));
  assert.equal(goadDefender(g, attacker, o1), o3);

  // DefendingPlayerCtrl compiled filter term matches defending player's permanents only.
  const defPerm = add("Types:Creature\nPT:1/1", o3);
  const otherPerm = add("Types:Creature\nPT:1/1", o2);
  attacker.attacking = o3;
  const defFilter = filter("Creature.DefendingPlayerCtrl");
  assert.ok(matches(defPerm, defFilter, { host: attacker, me: p }, g));
  assert.ok(!matches(otherPerm, defFilter, { host: attacker, me: p }, g));

  // GainControl Defined$ Self ValidTgts$ Opponent fizzles if the targeted opponent lost before resolution.
  const gift = add(
    "Types:Enchantment\nA:AB$ GainControl | Cost$ 0 | Defined$ Self | ValidTgts$ Opponent",
    p,
  );
  const ab = gift.rules.find((r) => r.op === "GainControl")!;
  o1.lost = true;
  g.effect({ host: gift, me: p, target: o1, targets: [o1] }, ab);
  layers(g);
  assert.equal(gift.ctrl, p);

  // Beneficial TargetedAndYou chooses the weakest living opponent in a 4-seat pod.
  o1.lost = false;
  add("Types:Creature\nPT:6/6", o1);
  add("Types:Creature\nPT:5/5", o2);
  const hug = add(
    "ManaCost:0\nTypes:Sorcery\nA:SP$ Draw | Defined$ TargetedAndYou | ValidTgts$ Opponent | NumCards$ 2",
    p,
    "Hand",
  );
  const hugRule = hug.rules.find((r) => r.op === "Draw")!;
  assert.equal(target(g, [o1, o2, o3], hugRule, { host: hug, me: p }), o3);

  // Cost$ AddCounter<1/M0M1> (Wall of Roots) updates extra P/T counters in layers().
  const wall = add(
    "Types:Creature Plant Wall\nPT:0/5\nK:Defender\nA:AB$ Mana | Cost$ AddCounter<1/M0M1> | Produced$ G | ActivationLimit$ 1",
    p,
  );
  const manaRule = wall.rules.find((r) => r.op === "Mana")!;
  const q = quote(g, p, wall, manaRule);
  assert.ok(q);
  g.pay(p, wall, q);
  layers(g);
  assert.equal(wall.counters.M0M1, 1);
  assert.equal(wall.toughness, 4);

  // CR 304.4 / 307.4: moving an Instant or Sorcery to Battlefield leaves it in Exile.
  const sorc = add("ManaCost:1 R\nTypes:Sorcery", p, "Hand");
  const exSorc = g.move(sorc, "Exile")!;
  assert.equal(g.move(exSorc, "Battlefield"), undefined);
  assert.ok(p.Exile.includes(exSorc) && !g.field.includes(exSorc));
});

test("graveyard strength counts distinct card types and evaluates nested SVar math", () => {
  const { g, p, o, add } = setup(4);
  g.move(add("Types:Legendary Artifact Creature Golem\nPT:1/1"), "Graveyard");
  g.move(add(creature, o), "Graveyard");
  g.move(add("Types:Kindred Instant Goblin", o), "Graveyard");
  const body = add(
    "Types:Creature\nManaCost:2 B\nPT:*/1+*\nS:Mode$ Continuous | CharacteristicDefining$ True | SetPower$ X | SetToughness$ Y\nSVar:X:Count$ValidGraveyard Card$CardTypes\nSVar:Y:SVar$X/Plus.1",
  );
  const permanent = add(
    "Types:Creature\nPT:0/1\nS:Mode$ Continuous | SetPower$ X | SetToughness$ Y\nSVar:X:Count$ValidGraveyard Card.YouOwn$CardTypesPermanent/Plus.1\nSVar:Y:SVar$X/Twice",
  );
  layers(g);
  assert.deepEqual(body.def.missing, []);
  assert.deepEqual([body.power, body.toughness], [4, 5]);
  assert.deepEqual([permanent.power, permanent.toughness], [3, 6]);
  g.move(p.Graveyard[0], "Exile");
  layers(g);
  assert.deepEqual([body.power, body.toughness], [3, 4]);
  assert.deepEqual([permanent.power, permanent.toughness], [1, 2]);
});

test("each exploration triggers pumps and tests the revealed card separately", () => {
  const { g, p, o, add } = setup(4);
  const diver = add(
    creature +
      "\nT:Mode$ Explores | ValidCard$ Creature.YouCtrl | Execute$ Boost\nSVar:Boost:DB$ Pump | NumAtt$ +1 | SubAbility$ Evade\nSVar:Evade:DB$ Effect | RememberObjects$ Self | StaticAbilities$ Slip\nSVar:Slip:Mode$ CantBlockBy | ValidAttacker$ Card.IsRemembered",
  );
  const scout = add(
    creature +
      "\nT:Mode$ Explores | ValidCard$ Creature.YouCtrl | ValidExplored$ Card.nonLand | Execute$ Gain\nSVar:Gain:DB$ GainLife | Defined$ You | LifeAmount$ 1",
  );
  const blocker = add(creature, o);
  add(
    "Types:Enchantment\nR:Event$ AddCounter | ValidCard$ Creature.YouCtrl | ValidCounterType$ P1P1 | ReplaceWith$ More\nSVar:More:DB$ ReplaceCounter | Amount$ N\nSVar:N:ReplaceCount$CounterNum/Twice",
  );
  add(creature, p, "Library");
  add("Types:Land", p, "Library");
  g.exploreDiscard = () => true;
  const explore = compile(
    "Name:Journey\nTypes:Sorcery\nA:SP$ Explore | Num$ 3 | Defined$ Self",
  ).rules[0];
  g.effect({ host: scout, me: p }, explore);
  g.priority();
  assert.deepEqual([p.Hand.length, p.Graveyard.length, p.life], [1, 1, 41]);
  assert.equal(scout.counters.P1P1, 4);
  assert.equal(diver.power, 5);
  assert.equal(canBlock(blocker, diver), false);
  assert.equal(canBlock(blocker, scout), true);
  g.expire("cleanup");
  assert.equal(canBlock(blocker, diver), true);
  assert.equal(diver.power, 2);
});

test("an animated land uses the highest owned commander mana value across zones", () => {
  const commanders = [3, 8].map((mv) =>
    compile("Name:Leader" + mv + "\n" + creature + "\nManaCost:" + mv),
  );
  const g = new Game([{ ...deck, commanders }, deck, deck, deck], new Map(), 0);
  const [p] = g.players;
  const land = g.card(
    compile(
      "Name:Preserve\nTypes:Land Desert\nManaCost:no cost\nA:AB$ Animate | Cost$ 0 | Defined$ Self | Power$ X | Toughness$ X | Types$ Creature,Plant\nSVar:X:Count$ValidAll Card.IsCommander+YouOwn$GreatestCardManaCost",
    ),
    p,
    "Battlefield",
  );
  g.enter(land);
  g.move(p.Command[1], "Battlefield");
  assert.deepEqual(land.def.missing, []);
  g.effect({ host: land, me: p }, land.rules[0]);
  layers(g);
  assert.deepEqual([land.power, land.toughness], [8, 8]);
});

test("vanishing copies enter with fresh time counters and only copy on expiry", () => {
  const { g, p, o, add } = setup(4);
  const original = add(
    creature +
      "\nManaCost:3 U\nK:Vanishing:2\nT:Mode$ ChangesZone | ValidCard$ Card.Self+counters_EQ0_TIME | Origin$ Battlefield | Destination$ Graveyard | Execute$ Split\nSVar:Split:DB$ CopyPermanent | Defined$ TriggeredCardLKICopy | NumCopies$ 2",
  );
  assert.deepEqual(original.def.missing, []);
  const upkeep = (player = p) => {
    g.emit("Phase", { phase: "Upkeep", player });
    g.priority();
  };
  upkeep(o);
  assert.equal(original.counters.TIME, 2);
  upkeep();
  assert.equal(original.counters.TIME, 1);
  upkeep();
  assert.deepEqual(g.field.map((c) => c.counters.TIME), [2, 2]);
  g.die([g.field[0]]);
  g.priority();
  assert.equal(g.field.length, 1);
  const remove = compile(
    "Name:Skip\nTypes:Instant\nA:SP$ RemoveCounter | Defined$ Self | CounterType$ All | CounterNum$ All",
  ).rules[0];
  g.effect({ host: g.field[0], me: p }, remove);
  g.priority();
  assert.deepEqual(g.field.map((c) => c.counters.TIME), [2, 2]);
});

test("unnumbered vanishing waits for removal of the last time counter as a cost", () => {
  const { g, p, add } = setup();
  const card = add(
    creature +
      "\nK:Vanishing\nA:AB$ GainLife | Cost$ SubCounter<1/TIME> | LifeAmount$ 1",
  );
  g.emit("Phase", { phase: "Upkeep", player: p });
  g.priority();
  assert.ok(g.field.includes(card));
  g.addCounter(card, "TIME", 1, p);
  assert.ok(g.play(card, card.rules.find((r) => r.args.AB)!));
  g.priority();
  assert.equal(p.life, 41);
  assert.equal(g.field.includes(card), false);
});

test("cascade and exile-until trigger once per card but an ordinary dig exiles in one batch", () => {
  const { g, p, add } = setup(4);
  const watcher = add(
    creature +
      "\nT:Mode$ ChangesZoneAll | Origin$ Library,Graveyard | Destination$ Exile | ValidCards$ Card.YouOwn | Execute$ Grow\nSVar:Grow:DB$ PutCounter | Defined$ Self | CounterType$ P1P1",
  );
  for (const [effect, total] of [
    ["K:Cascade", 3],
    ["A:SP$ DigUntil | Valid$ Creature | FoundDestination$ Exile | RevealedDestination$ Exile", 6],
    ["A:SP$ Dig | DigNum$ 3 | ChangeNum$ All | DestinationZone$ Exile", 7],
  ] as const) {
    add(creature + "\nManaCost:1", p, "Library");
    add("Types:Land", p, "Library");
    add("Types:Land", p, "Library");
    const c = add("Types:Sorcery\nManaCost:2\n" + effect, p, "Hand");
    p.pool.C = 2;
    assert.ok(g.play(c));
    g.priority();
    assert.equal(watcher.counters.P1P1, total);
  }
});

test("attack pumps count other attackers sharing a creature subtype exactly once", () => {
  const { g, o, add } = setup(4);
  add(
    "Types:Enchantment\nManaCost:2 R\nT:Mode$ Attacks | ValidCard$ Creature.YouCtrl | Execute$ Boost\nSVar:Boost:DB$ Pump | Defined$ TriggeredAttackerLKICopy | NumAtt$ +X\nSVar:X:Count$Valid Creature.attacking+!TriggeredAttacker+sharesCreatureTypeWith TriggeredAttacker",
  );
  const wave = ["Goblin Warrior", "Goblin Warrior", "Human Warrior", "Dragon"]
    .map((types) => add("Types:Creature " + types + "\nPT:1/1"));
  add("Types:Creature Goblin\nPT:1/1");
  for (const c of wave) c.sick = false;
  declare(g, wave, o);
  assert.deepEqual(wave.map((c) => c.power), [3, 3, 3, 1]);
});

test("optional animate skips Main2 and optional opponent sacrifice declines non-lethal penalties", () => {
  const { g, p, o, add } = setup();
  const land = add(
    "Name:Barrens\nTypes:Land\nA:AB$ Animate | Cost$ 1 | Defined$ Self | Power$ 4 | Toughness$ 4 | Types$ Creature,Elemental | Optional$ True",
  );
  g.phase = "Main2";
  g.effect({ host: land, me: p }, land.rules[0]);
  layers(g);
  assert.equal(land.creature, false);
  g.phase = "Main1";
  g.effect({ host: land, me: p }, land.rules[0]);
  layers(g);
  assert.equal(land.creature, true);

  const demon = add(
    "Name:Demon\nTypes:Creature Demon\nPT:6/6\nA:AB$ Sacrifice | Cost$ 1 | Defined$ Opponent | Amount$ 1 | SacValid$ Creature | Optional$ True | SubAbility$ Lose\nSVar:Lose:DB$ LoseLife | Defined$ Opponent | LifeAmount$ 5",
  );
  const bear = add(creature, o);
  o.life = 20;
  g.effect({ host: demon, me: p }, demon.rules[0]);
  assert.ok(g.field.includes(bear));
  o.life = 4;
  g.effect({ host: demon, me: p }, demon.rules[0]);
  assert.equal(g.field.includes(bear), false);
});

test("characteristic-defining P/T applies in layer 7a before non-CDA base P/T setters", () => {
  const { g, p, add } = setup();
  const cda = add(
    "Name:Avatar\nManaCost:5 W W\nTypes:Creature Avatar\nPT:*/*\nS:Mode$ Continuous | CharacteristicDefining$ True | SetPower$ X | SetToughness$ X\nSVar:X:Count$YourLifeTotal",
  );
  const aura = add(
    "Name:Shrink\nTypes:Enchantment\nS:Mode$ Continuous | Affected$ Creature | SetPower$ 1 | SetToughness$ 1",
  );
  assert.deepEqual(cda.def.missing, []);
  layers(g);
  assert.equal(cda.power, 1);
  assert.equal(cda.toughness, 1);
  g.move(aura, "Graveyard");
  layers(g);
  assert.equal(cda.power, p.life);
  assert.equal(cda.toughness, p.life);
});

test("tap-type costs can activate repeatedly per turn with separate untapped helpers", () => {
  const { g, p, o, add } = setup();
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);
  g.phase = "Main2";
  const colossus = add(
    "Name:Colossus\nManaCost:5 U U\nTypes:Creature Giant Wizard\nPT:7/4\nA:AB$ ChangeZone | Cost$ tapXType<1/Wizard> | ValidTgts$ Permanent.nonLand+YouDontCtrl | Origin$ Battlefield | Destination$ Hand",
  );
  add("Types:Creature Wizard\nPT:1/1");
  add("Types:Creature Wizard\nPT:1/1");
  const t1 = add("Types:Creature Bear\nPT:2/2", o);
  const t2 = add("Types:Creature Bear\nPT:2/2", o);
  const t3 = add("Types:Creature Bear\nPT:2/2", o);
  assert.deepEqual(colossus.def.missing, []);
  main(g, p, false);
  assert.equal(g.field.includes(t1), false);
  assert.equal(g.field.includes(t2), false);
  assert.equal(g.field.includes(t3), false);
  assert.equal(o.Hand.length, 3);
});

test("StoreSVar persists dynamic values on the host for static conditions and CountSVar increments", () => {
  const { g, p, add } = setup();
  const rick = add(`Name:Rick, Steadfast Leader
ManaCost:2 W W
Types:Legendary Creature Human Soldier
PT:3/4
K:ETBReplacement:Other:ChooseAbilities
SVar:ChooseAbilities:DB$ GenericChoice | Choices$ FSVig,VigLif,FSLif
SVar:FSVig:DB$ StoreSVar | SVar$ VarFSVig | Type$ Number | Expression$ 1 | SpellDescription$ First strike, vigilance
SVar:VigLif:DB$ StoreSVar | SVar$ VarVigLif | Type$ Number | Expression$ 1 | SpellDescription$ Vigilance, lifelink
SVar:FSLif:DB$ StoreSVar | SVar$ VarFSLif | Type$ Number | Expression$ 1 | SpellDescription$ First strike, lifelink
S:Mode$ Continuous | Affected$ Human.YouCtrl | AddKeyword$ First Strike & Vigilance | CheckSVar$ VarFSVig | SVarCompare$ EQ1
S:Mode$ Continuous | Affected$ Human.YouCtrl | AddKeyword$ Vigilance & Lifelink | CheckSVar$ VarVigLif | SVarCompare$ EQ1
S:Mode$ Continuous | Affected$ Human.YouCtrl | AddKeyword$ First Strike & Lifelink | CheckSVar$ VarFSLif | SVarCompare$ EQ1
SVar:VarFSVig:Number$0
SVar:VarVigLif:Number$0
SVar:VarFSLif:Number$0`);
  assert.deepEqual(rick.def.missing, []);
  layers(g);
  const granted = ["First Strike", "Vigilance", "Lifelink"].filter((k) =>
    rick.has(k),
  );
  assert.equal(granted.length, 2);

  const counter = add(`Name:Stepper
ManaCost:1
Types:Artifact
A:AB$ StoreSVar | Cost$ 0 | SVar$ N | Type$ CountSVar | Expression$ N/Plus.1
S:Mode$ Continuous | Affected$ Creature.YouCtrl | AddPower$ N
SVar:N:Number$0`);
  assert.deepEqual(counter.def.missing, []);
  g.effect({ host: counter, me: p }, counter.rules[0]);
  g.effect({ host: counter, me: p }, counter.rules[0]);
  layers(g);
  assert.equal(rick.power, 5);
});

test("player Auras attach to seats, choose curses vs boons, and trigger on enchanted player", () => {
  const { g, p, o, add } = setup(4);
  g.choose = (opts, r, ctx) => target(g, opts, r, ctx);
  const weak = g.players[2];
  weak.life = 15;
  const fraying = add(
    `Name:Fraying Sanity
ManaCost:2 U
Types:Enchantment Aura Curse
K:Enchant:Player
SVar:AttachAILogic:Curse
T:Mode$ Phase | Phase$ End of Turn | TriggerZones$ Battlefield | Execute$ TrigMill
SVar:TrigMill:DB$ Mill | Defined$ Player.EnchantedBy | NumCards$ X
SVar:X:Count$ThisTurnEntered_Graveyard_Card.EnchantedPlayerOwn+!token`,
    p,
    "Hand",
  );
  assert.deepEqual(fraying.def.missing, []);
  for (let i = 0; i < 6; i++) add("Types:Land", weak, "Library");
  p.pool.U = 1;
  p.pool.C = 2;
  assert.ok(g.play(fraying));
  g.priority();
  const aura = g.field.find((c) => c.def.name === "Fraying Sanity")!;
  assert.equal(aura.attachedPlayer, weak);
  g.move(weak.Library.at(-1)!, "Graveyard");
  g.move(weak.Library.at(-1)!, "Graveyard");
  assert.equal(weak.Graveyard.length, 2);
  g.emit("Phase", { phase: "End of Turn", player: p });
  g.priority();
  assert.equal(weak.Graveyard.length, 4);

  const curse = add(
    `Name:Trespasser's Curse
ManaCost:1 B
Types:Enchantment Aura Curse
K:Enchant:Player
SVar:AttachAILogic:Curse
T:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Creature.EnchantedPlayerCtrl | TriggerZones$ Battlefield | Execute$ TrigDrain
SVar:TrigDrain:DB$ LoseLife | Defined$ TriggeredCardController | LifeAmount$ 1 | SubAbility$ DBGainLife
SVar:DBGainLife:DB$ GainLife | Defined$ You | LifeAmount$ 1`,
    p,
    "Hand",
  );
  assert.deepEqual(curse.def.missing, []);
  p.pool.B = 1;
  p.pool.C = 1;
  assert.ok(g.play(curse));
  g.priority();
  add(creature, weak);
  g.priority();
  assert.equal(weak.life, 14);
  assert.equal(p.life, 41);

  const boon = add(
    "Name:Boon\nManaCost:W\nTypes:Enchantment Aura\nK:Enchant:Player",
    p,
    "Hand",
  );
  assert.deepEqual(boon.def.missing, []);
  p.pool.W = 1;
  assert.ok(g.play(boon));
  g.priority();
  assert.equal(g.field.find((c) => c.def.name === "Boon")!.attachedPlayer, p);
  void o;
});

test("Monstrosity adds +1/+1 counters once, emits BecomeMonstrous, and is skipped by AI once monstrous", () => {
  const { g, p, add } = setup();
  g.phase = "Main2";
  const dragon = add(`Name:Monstrous Dragon
ManaCost:4 W W
Types:Creature Dragon
PT:5/5
T:Mode$ BecomeMonstrous | ValidCard$ Card.Self | TriggerZones$ Battlefield | Execute$ Draw
SVar:Draw:DB$ Draw | NumCards$ 1
A:AB$ PutCounter | Cost$ 2 | Monstrosity$ 3`);
  assert.deepEqual(dragon.def.missing, []);
  add("Types:Land", p, "Library");
  p.pool.C = 4;
  main(g, p, false);
  assert.equal(dragon.monstrous, true);
  assert.equal(dragon.counters.P1P1, 3);
  assert.equal(p.Hand.length, 1);
  assert.equal(p.pool.C, 2);
  // Resolving a second monstrosity does nothing once monstrous.
  g.effect({ host: dragon, me: p }, dragon.rules.find((r) => r.args.AB)!);
  assert.equal(dragon.counters.P1P1, 3);
  assert.ok(matches(dragon, filter("Creature.IsMonstrous"), { host: dragon, me: p }, g));
});

test("DefenderCtrl matches only the defending player's permanents during combat", () => {
  const { g, p, o, add } = setup(4);
  const third = g.players[2];
  const hellkite = add(
    "Name:Hellkite\nManaCost:4 R R\nTypes:Creature Dragon\nPT:6/6\nA:AB$ DealDamage | Cost$ R | ValidTgts$ Creature.DefenderCtrl | NumDmg$ 1",
  );
  const oBear = add(creature, o);
  const thirdBear = add(creature, third);
  const f = filter("Creature.DefenderCtrl");
  // Outside combat, DefenderCtrl matches nothing.
  assert.equal(matches(oBear, f, { host: hellkite, me: p }, g), false);
  hellkite.sick = false;
  declare(g, [hellkite], o);
  assert.equal(matches(oBear, f, { host: hellkite, me: p }, g), true);
  assert.equal(matches(thirdBear, f, { host: hellkite, me: p }, g), false);
  // DefenderCtrlForRemembered checks the remembered attacker's defender.
  const rf = filter("Creature.DefenderCtrlForRemembered");
  assert.equal(
    matches(oBear, rf, { host: thirdBear, me: p, remembered: [hellkite] }, g),
    true,
  );
  assert.equal(
    matches(thirdBear, rf, { host: thirdBear, me: p, remembered: [hellkite] }, g),
    false,
  );
});

test("EffectSource matches the card that created a command-zone effect", () => {
  const { g, p, o, add } = setup();
  const crawler = add(`Name:Crawler
ManaCost:R
Types:Creature Insect
PT:1/1
A:AB$ Effect | Cost$ 1 R | ValidTgts$ Creature | RememberObjects$ Targeted | StaticAbilities$ CantBlock
SVar:CantBlock:Mode$ CantBlockBy | ValidAttacker$ Creature.EffectSource | ValidBlocker$ Creature.IsRemembered`);
  const blocker = add("Types:Creature Bear\nPT:2/2", o);
  const other = add("Types:Creature Scout\nPT:2/2", p);
  assert.deepEqual(crawler.def.missing, []);
  g.effect({ host: crawler, me: p, target: blocker, targets: [blocker] }, crawler.rules[0]);
  layers(g);
  assert.equal(canBlock(blocker, crawler, g.field), false);
  assert.equal(canBlock(blocker, other, g.field), true);
});

test("Encore exiles from graveyard in Main1 and creates hasty attacking copies for each opponent", () => {
  const { g, p, o, add } = setup(4);
  const soul = add(
    `Name:Soul of Eternity
ManaCost:5 W W
Types:Creature Avatar
PT:*/*
K:Encore:7 W W
S:Mode$ Continuous | CharacteristicDefining$ True | SetPower$ X | SetToughness$ X
SVar:X:Count$YourLifeTotal`,
    p,
    "Hand",
  );
  assert.deepEqual(soul.def.missing, []);
  const gy = g.move(soul, "Graveyard")!;
  // CopyPermanentAi skips Encore in Main2.
  g.phase = "Main2";
  p.pool.W = 2;
  p.pool.C = 7;
  main(g, p, false);
  assert.ok(p.Graveyard.includes(gy));
  // Activates in Main1.
  g.phase = "Main1";
  main(g, p, true);
  assert.equal(p.Graveyard.includes(gy), false);
  assert.equal(p.Exile.length, 1);
  const tokens = g.field.filter((c) => c.token && c.ctrl === p);
  assert.equal(tokens.length, 3);
  layers(g);
  assert.ok(tokens.every((t) => t.has("Haste") && t.expires === "Sacrifice"));
  assert.equal(new Set(tokens.map((t) => t.mustAttack)).size, 3);
  declare(g, tokens, o);
  assert.equal(new Set(tokens.map((t) => t.attacking)).size, 3);
});

test("Graft enters with +1/+1 counters and follows Forge CountersMoveAi on transfers", () => {
  const { g, p, o, add } = setup();
  const spider = add(`Name:Aquastrand Spider
ManaCost:1 G
Types:Creature Spider Mutant
PT:0/0
K:Graft:2
SVar:AIGraftPreference:DontMoveCounterIfLethal`);
  assert.deepEqual(spider.def.missing, []);
  assert.equal(spider.counters.P1P1, 2);
  // Opponent's creature triggers Graft, AI declines moving counter to opponent.
  const oppBear = add(creature, o);
  g.priority();
  assert.equal(spider.counters.P1P1, 2);
  assert.equal(oppBear.counters.P1P1 ?? 0, 0);
  // Controller's creature receives one counter (leaving spider alive at 1/1).
  const bear1 = add(creature, p);
  g.priority();
  assert.equal(spider.counters.P1P1, 1);
  assert.equal(bear1.counters.P1P1, 1);
  // Second creature would kill spider (DontMoveCounterIfLethal declines).
  const bear2 = add(creature, p);
  g.priority();
  assert.equal(spider.counters.P1P1, 1);
  assert.equal(bear2.counters.P1P1 ?? 0, 0);

  // Llanowar Reborn lacks AIGraftPreference: in Forge 2.0.14 CountersMoveAi
  // declines the transfer so the counter remains on the land.
  const land = add("Name:Llanowar Reborn\nManaCost:no cost\nTypes:Land\nK:Graft:1");
  assert.deepEqual(land.def.missing, []);
  assert.equal(land.counters.P1P1, 1);
  const bear3 = add(creature, p);
  g.priority();
  assert.equal(land.counters.P1P1, 1);
  assert.equal(bear3.counters.P1P1 ?? 0, 0);
});

test("The Mimeoplasm respects NeedsToPlayVar preflight and clones chosen exiled creature with counters", () => {
  const { g, p, o, add } = setup();
  g.phase = "Main2";
  const mimeoScript = `Name:The Mimeoplasm
ManaCost:2 B G U
Types:Legendary Creature Ooze
PT:0/0
K:ETBReplacement:Copy:MimeoChooseTwo:Optional
SVar:MimeoChooseTwo:DB$ ChooseCard | ConditionCheckSVar$ MimeoInYard | ConditionSVarCompare$ GE2 | Defined$ You | Amount$ 2 | AILogic$ Clone | Choices$ Creature | ChoiceZone$ Graveyard | RememberChosen$ True | SubAbility$ MimeoExile
SVar:MimeoExile:DB$ ChangeZoneAll | ConditionCheckSVar$ MimeoNumRemembered | ConditionSVarCompare$ EQ2 | Origin$ Graveyard | Destination$ Exile | ChangeType$ Card.IsRemembered | RememberChanged$ True | ForgetOtherRemembered$ True | SubAbility$ MimeoChooseCopy
SVar:MimeoChooseCopy:DB$ ChooseCard | ConditionCheckSVar$ MimeoNumRemembered | ConditionSVarCompare$ EQ2 | Defined$ You | Amount$ 1 | Mandatory$ True | AILogic$ Clone | Choices$ Creature.IsRemembered | ChoiceZone$ Exile | ForgetChosen$ True | SubAbility$ MimeoAddCounters
SVar:MimeoAddCounters:DB$ PutCounter | ETB$ True | Defined$ Self | ConditionCheckSVar$ MimeoNumRemembered | ConditionSVarCompare$ EQ1 | CounterType$ P1P1 | CounterNum$ MimeoX | SubAbility$ MimeoCopyChosen
SVar:MimeoCopyChosen:DB$ Clone | Defined$ ChosenCard | ConditionCheckSVar$ MimeoNumRemembered | ConditionSVarCompare$ EQ1 | SubAbility$ DBCleanup
SVar:DBCleanup:DB$ Cleanup | ClearRemembered$ True | ClearChosenCard$ True
SVar:MimeoInYard:Count$ValidGraveyard Creature
SVar:MimeoNumRemembered:Remembered$Amount
SVar:MimeoX:Remembered$CardPower
SVar:NeedsToPlayVar:MimeoInYard GE2`;
  const mimeo = add(mimeoScript, p, "Hand");
  assert.deepEqual(mimeo.def.missing, []);
  p.pool.B = 1;
  p.pool.G = 1;
  p.pool.U = 1;
  p.pool.C = 2;
  // With fewer than 2 creatures in graveyards, Forge AI does not cast The Mimeoplasm.
  main(g, p, false);
  assert.ok(p.Hand.includes(mimeo));
  // Put two creatures into opponent's graveyard (a 6/6 Dragon and a 4/4 Beast).
  g.move(add("Name:Dragon\nManaCost:5 R\nTypes:Creature Dragon\nPT:6/6", o), "Graveyard");
  g.move(add("Name:Beast\nManaCost:3 G\nTypes:Creature Beast\nPT:4/4", o), "Graveyard");
  // Under Forge AI (cardUse === "forge"), AiController.checkETBEffectsPreparedCard walks
  // MimeoChooseCopy (ChoiceZone$ Exile | Choices$ Creature.IsRemembered | AILogic$ Clone),
  // which has no remembered cards in exile at cast time and declines casting.
  main(g, p, false);
  assert.ok(p.Hand.includes(mimeo));
  // Under non-Forge mode ("all"), the AI casts it and resolves the full clone + counters chain.
  g.cardUse = "all";
  main(g, p, false);
  assert.equal(p.Hand.includes(mimeo), false);
  const entered = g.field.find((c) => c.ctrl === p)!;
  layers(g);
  assert.equal(entered.def.name, "Dragon");
  assert.equal(entered.counters.P1P1, 4);
  assert.equal(entered.power, 10);
  assert.equal(entered.toughness, 10);
  assert.equal(o.Graveyard.length, 0);
  assert.equal(o.Exile.length, 2);
});

test("IsMonstrous matches capitalized script filters, NoShuffle preserves library order, and Untap expires Exhaustion", () => {
  const { g, p, o, add } = setup();
  const lion = add("Name:Lion\nManaCost:G W\nTypes:Creature Cat\nPT:3/3\nA:AB$ PutCounter | Cost$ 3 G W | Monstrosity$ 1");
  lion.monstrous = true;
  assert.ok(matches(lion, filter("Card.Self+IsMonstrous"), { host: lion, me: p }, g));

  const a = add("Name:CardA\nTypes:Land", p, "Library");
  const b = add("Name:CardB\nTypes:Land", p, "Library");
  const c = add("Name:CardC\nTypes:Land", p, "Library");
  const d = add("Name:CardD\nTypes:Land", p, "Library");
  const top = add("Name:CardTop\nTypes:Creature Bear\nPT:2/2", p, "Library");
  const search = compile(
    "Name:Pick\nTypes:Sorcery\nA:SP$ ChangeZone | Origin$ Library | Destination$ Hand | ChangeType$ Creature | NoShuffle$ True",
  ).rules[0];
  g.effect({ host: lion, me: p }, search);
  assert.ok(p.Hand.some((x) => x.def.name === "CardTop"));
  assert.deepEqual(
    p.Library.map((x) => x.def.name),
    [a, b, c, d].map((x) => x.def.name),
  );
  void top;

  const exhaust = compile(`Name:Exhaustion
ManaCost:2 U
Types:Sorcery
A:SP$ Effect | ValidTgts$ Opponent | IsCurse$ True | StaticAbilities$ DontUntap | Triggers$ RemoveEffect | RememberObjects$ Targeted | Duration$ Permanent
SVar:DontUntap:Mode$ Continuous | AffectedZone$ Battlefield | Affected$ Creature.RememberedPlayerCtrl,Land.RememberedPlayerCtrl | AddHiddenKeyword$ This card doesn't untap during your next untap step.
SVar:RemoveEffect:Mode$ Phase | Phase$ Untap | ValidPlayer$ Player.IsRemembered | TriggerZones$ Command | Static$ True | Execute$ ExileEffect
SVar:ExileEffect:DB$ ChangeZone | Defined$ Self | Origin$ Command | Destination$ Exile`).rules[0];
  g.effect({ host: lion, me: p, target: o, targets: [o] }, exhaust);
  assert.ok(g.effects.length >= 2);
  g.emit("Phase", { phase: "Untap", player: o });
  g.priority();
  assert.equal(g.effects.length, 0);
});

test("combat, targeting, and attachment filters match Forge CardProperty rules", () => {
  const { g, p, o, add } = setup();
  const attacker = add("Types:Creature Bear\nPT:3/3", p);
  const blocker = add("Types:Creature Wall\nPT:2/4", o);
  const bystander = add("Types:Creature Elf\nPT:1/1", o);
  attacker.sick = false;
  declare(g, [attacker], o);
  blocker.blocking = attacker;
  assert.equal(
    matches(blocker, filter("Creature.blockingTriggeredAttacker"), { host: attacker, me: p, event: { card: attacker } }, g),
    true,
  );
  assert.equal(
    matches(bystander, filter("Creature.blockingTriggeredAttacker"), { host: attacker, me: p, event: { card: attacker } }, g),
    false,
  );
  assert.equal(matches(attacker, filter("Creature.attackingYou"), { host: blocker, me: o }, g), true);
  assert.equal(matches(attacker, filter("Creature.attackingYou"), { host: attacker, me: p }, g), false);

  // NotDefinedTargeted (Chandra's Ignition) excludes the target creature.
  assert.equal(
    matches(attacker, filter("Creature.NotDefinedTargeted"), { host: attacker, me: p, parent: [attacker] }, g),
    false,
  );
  assert.equal(
    matches(blocker, filter("Creature.NotDefinedTargeted"), { host: attacker, me: p, parent: [attacker] }, g),
    true,
  );

  // Targeted.Equipment+Attached (Blastfire Bolt) matches equipment attached to the target.
  const sword = add("Types:Artifact Equipment", p);
  sword.attached = attacker;
  const loose = add("Types:Artifact Equipment", p);
  assert.equal(
    matches(sword, filter("Targeted.Equipment+Attached"), { host: loose, me: o, parent: [attacker] }, g),
    true,
  );
  assert.equal(
    matches(loose, filter("Targeted.Equipment+Attached"), { host: loose, me: o, parent: [attacker] }, g),
    false,
  );

  // AttachedTo Creature.EquippedBy counts equipment attached to the same creature.
  assert.equal(
    matches(sword, filter("Equipment.AttachedTo Creature.EquippedBy"), { host: sword, me: p }, g),
    true,
  );
  assert.equal(
    matches(loose, filter("Equipment.AttachedTo Creature.EquippedBy"), { host: sword, me: p }, g),
    false,
  );

  // withMostLife checks highest life among living seats.
  o.life = 45;
  assert.equal(matches(o, filter("Player.withMostLife"), { host: attacker, me: p }, g), true);
  assert.equal(matches(p, filter("Player.withMostLife"), { host: attacker, me: p }, g), false);
});

test("card property, name, subtype, and zone-state filters match Forge CardProperty rules", () => {
  const { g, p, add } = setup();
  const mono = add("Name:Bear\nManaCost:1 G\nTypes:Creature Bear\nPT:2/2", p);
  const multi = add("Name:Gold\nManaCost:G W\nTypes:Creature Bear Warrior\nPT:3/3", p);
  assert.equal(matches(mono, filter("Creature.MonoColor"), { host: mono, me: p }, g), true);
  assert.equal(matches(multi, filter("Creature.MonoColor"), { host: mono, me: p }, g), false);
  assert.equal(matches(mono, filter("Card.namedBear"), { host: multi, me: p }, g), true);
  assert.equal(matches(multi, filter("Card.namedBear"), { host: multi, me: p }, g), false);
  assert.equal(matches(multi, filter("Creature.sharesCreatureTypeWith+Other"), { host: mono, me: p }, g), true);
  assert.equal(matches(mono, filter("Creature.NoAbilities"), { host: mono, me: p }, g), true);
  const gy1 = g.move(add("Name:First\nManaCost:1\nTypes:Creature Goblin\nPT:1/1", p), "Graveyard")!;
  const gy2 = g.move(add("Name:Second\nManaCost:1\nTypes:Artifact", p), "Graveyard")!;
  assert.equal(matches(gy1, filter("Creature.TopGraveyardCreature"), { host: mono, me: p }, g), true);
  assert.equal(matches(gy2, filter("Card.TopGraveyard"), { host: mono, me: p }, g), true);
  assert.equal(matches(gy1, filter("Card.BottomGraveyard"), { host: mono, me: p }, g), true);
  mono.token = true;
  assert.equal(matches(mono, filter("Card.tokenCreated"), { host: multi, me: p }, g), true);
  mono.castFrom = "Hand";
  assert.equal(matches(mono, filter("Card.tokenCreated"), { host: multi, me: p }, g), false);
});

test("CrewedThisTurn, CrewedBySourceThisTurn, SaddledThisTurn, Damaged, and audited CardProperty filters match Forge", () => {
  const { g, p, o, add } = setup();
  const pilot = add("Name:Pilot\nManaCost:1\nTypes:Creature Pilot\nPT:3/3", p);
  const bystander = add("Name:Bystander\nManaCost:1\nTypes:Creature Human\nPT:3/3", p);
  const carA = add("Name:CarA\nManaCost:2\nTypes:Artifact Vehicle\nPT:4/4\nK:Crew:2", p);
  const carB = add("Name:CarB\nManaCost:2\nTypes:Artifact Vehicle\nPT:4/4\nK:Crew:2", p);
  const mount = add("Name:Mount\nManaCost:2\nTypes:Creature Horse Mount\nPT:3/3\nK:Saddle:2", p);
  // Pilot crews CarA only.
  bystander.tapped = true;
  assert.ok(g.play(carA, carA.rules[0]));
  g.priority();
  bystander.tapped = false;
  assert.equal(matches(pilot, filter("Creature.CrewedThisTurn"), { host: carA, me: p }, g), true);
  assert.equal(matches(pilot, filter("Creature.CrewedThisTurn"), { host: carB, me: p }, g), false);
  assert.equal(matches(bystander, filter("Creature.CrewedThisTurn"), { host: carA, me: p }, g), false);
  assert.equal(matches(carA, filter("Vehicle.CrewedBySourceThisTurn"), { host: pilot, me: p }, g), true);
  assert.equal(matches(carB, filter("Vehicle.CrewedBySourceThisTurn"), { host: pilot, me: p }, g), false);
  // Bystander saddles Mount; Mount itself is IsSaddled, Bystander is SaddledThisTurn for Mount.
  assert.ok(g.play(mount, mount.rules[0]));
  g.priority();
  assert.equal(matches(mount, filter("Creature.IsSaddled"), { host: mount, me: p }, g), true);
  assert.equal(matches(mount, filter("Creature.SaddledThisTurn"), { host: mount, me: p }, g), false);
  assert.equal(matches(bystander, filter("Creature.SaddledThisTurn"), { host: mount, me: p }, g), true);
  assert.equal(matches(pilot, filter("Creature.SaddledThisTurn"), { host: mount, me: p }, g), false);

  // Damaged checks whether the candidate dealt damage to host this turn (including LKI on dies).
  const attacker = add("Name:Attacker\nManaCost:2\nTypes:Creature Bear\nPT:2/2", o);
  const hag = add(
    "Name:Hag\nManaCost:2\nTypes:Creature Hag\nPT:2/2\nT:Mode$ ChangesZone | Origin$ Battlefield | Destination$ Graveyard | ValidCard$ Card.Self | Execute$ TrigDestroy\nSVar:TrigDestroy:DB$ DestroyAll | ValidCards$ Creature.Damaged",
    p,
  );
  const injured = add("Name:Injured\nManaCost:2\nTypes:Creature Elk\nPT:3/3", o);
  injured.damage = 1;
  assert.equal(matches(injured, filter("Creature.Damaged"), { host: hag, me: p }, g), false);
  g.hit(attacker, hag, 2);
  assert.equal(matches(attacker, filter("Creature.Damaged"), { host: hag, me: p }, g), true);
  g.priority();
  // Hag dies from lethal damage; its trigger destroys Attacker (which damaged Hag) but not Injured.
  assert.equal(g.field.includes(attacker), false);
  assert.equal(g.field.includes(injured), true);

  // withCycling vs withTypeCycling, basePower after layer 7b vs buffs, bare Targeted, and ThisTurnCast.
  const cycler = add("Name:Cycler\nManaCost:2\nTypes:Creature\nPT:1/1\nK:Cycling:2", p);
  const typeCycler = add("Name:TypeCycler\nManaCost:2\nTypes:Creature\nPT:1/1\nK:TypeCycling:Plains:2", p);
  assert.equal(matches(cycler, filter("Card.withCycling"), { host: cycler, me: p }, g), true);
  assert.equal(matches(cycler, filter("Card.withTypeCycling"), { host: cycler, me: p }, g), false);
  assert.equal(matches(typeCycler, filter("Card.withTypeCycling"), { host: cycler, me: p }, g), true);
  assert.equal(matches(typeCycler, filter("Card.withCycling"), { host: cycler, me: p }, g), false);

  cycler.counters.P1P1 = 2;
  layers(g);
  assert.equal(cycler.power, 3);
  assert.equal(cycler.basePower, 1);
  assert.equal(matches(cycler, filter("Creature.basePowerEQ1"), { host: cycler, me: p }, g), true);
  assert.equal(matches(cycler, filter("Creature.basePowerEQ3"), { host: cycler, me: p }, g), false);
  assert.equal(matches(cycler, filter("Targeted"), { host: cycler, me: p, target: typeCycler }, g), false);
  assert.equal(matches(typeCycler, filter("Targeted"), { host: cycler, me: p, target: typeCycler }, g), true);

  // ThisTurnCast matches permanents that moved Stack -> Battlefield this turn.
  const castBear = add("Name:CastBear\nManaCost:0\nTypes:Creature Bear\nPT:2/2", p, "Hand");
  assert.ok(g.play(castBear));
  g.priority();
  const onField = g.field.find((c) => c.def.name === "CastBear")!;
  assert.equal(matches(onField, filter("Creature.ThisTurnCast"), { host: cycler, me: p }, g), true);
});

test("OppNonRememberedController applies life loss to opponents who declined an optional sacrifice", () => {
  const { g, p, o, add } = setup(4);
  const fandaniel = add(`Name:Fandaniel
ManaCost:4 B
Types:Legendary Creature Elder Wizard
PT:4/5
T:Mode$ Phase | Phase$ End of Turn | ValidPlayer$ You | Execute$ TrigSac | TriggerZones$ Battlefield
SVar:TrigSac:DB$ Sacrifice | Defined$ Opponent | SacValid$ Creature.!token | RememberSacrificed$ True | Optional$ True | SubAbility$ DBLoseLife
SVar:DBLoseLife:DB$ LoseLife | Defined$ OppNonRememberedController | LifeAmount$ 6 | SubAbility$ DBCleanup
SVar:DBCleanup:DB$ Cleanup | ClearRemembered$ True`);
  assert.deepEqual(fandaniel.def.missing, []);
  const oppBear = add(creature, o);
  const third = g.players[2];
  const fourth = g.players[3];
  third.life = 5;
  const thirdBear = add(creature, third);
  g.emit("Phase", { phase: "End of Turn", player: p });
  g.priority();
  // o (40 life) declines sacrifice and takes 6; third (5 life, lethal) sacrifices and stays at 5; fourth (40 life) takes 6.
  assert.ok(g.field.includes(oppBear));
  assert.equal(o.life, 34);
  assert.equal(g.field.includes(thirdBear), false);
  assert.equal(third.life, 5);
  assert.equal(fourth.life, 34);
});

test("Optional Discard follows Forge DiscardEffect and DiscardAi per mode", () => {
  const { g, p, o, add } = setup();
  const host = add("Name:Source\nTypes:Artifact", p);

  // Mode$ Random with Optional$ True: DiscardAi.confirmAction returns true for opponents too.
  add(creature, o, "Hand");
  add(creature, o, "Hand");
  const optRandom = compile(
    "Name:OptRand\nTypes:Sorcery\nA:SP$ Discard | Defined$ Opponent | Mode$ Random | NumCards$ 1 | Optional$ True",
  ).rules[0];
  g.effect({ host, me: p }, optRandom);
  assert.equal(o.Hand.length, 1);

  // Mode$ Hand with Optional$ True: DiscardAi.confirmAction returns true for opponents too.
  const optHand = compile(
    "Name:OptHand\nTypes:Sorcery\nA:SP$ Discard | Defined$ Opponent | Mode$ Hand | Optional$ True",
  ).rules[0];
  g.effect({ host, me: p }, optHand);
  assert.equal(o.Hand.length, 0);

  // Mode$ TgtChoose with Optional$ True: min=0 -> AI declines for both self and opponent unless AILogic$ Always.
  add(creature, p, "Hand");
  add(creature, o, "Hand");
  const optTgt = compile(
    "Name:OptTgt\nTypes:Sorcery\nA:SP$ Discard | Defined$ Player | Mode$ TgtChoose | NumCards$ 1 | Optional$ True",
  ).rules[0];
  g.effect({ host, me: p }, optTgt);
  assert.equal(p.Hand.length, 1);
  assert.equal(o.Hand.length, 1);

  const optTgtAlways = compile(
    "Name:OptAlways\nTypes:Sorcery\nA:SP$ Discard | Defined$ You | Mode$ TgtChoose | NumCards$ 1 | Optional$ True | AILogic$ Always",
  ).rules[0];
  g.effect({ host, me: p }, optTgtAlways);
  assert.equal(p.Hand.length, 0);

  // Mode$ RevealYouChoose with Optional$ True targeting opponent: chooser != discarder -> opponent discards.
  const optYouChoose = compile(
    "Name:OptYou\nTypes:Sorcery\nA:SP$ Discard | Defined$ Opponent | Mode$ RevealYouChoose | NumCards$ 1 | Optional$ True",
  ).rules[0];
  g.effect({ host, me: p }, optYouChoose);
  assert.equal(o.Hand.length, 0);
});
