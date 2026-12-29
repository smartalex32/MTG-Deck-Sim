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
