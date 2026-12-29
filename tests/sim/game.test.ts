import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../../src/sim/compile.ts";
import { Game } from "../../src/sim/game.ts";
import { damage, declare, endCombat } from "../../src/sim/combat.ts";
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
