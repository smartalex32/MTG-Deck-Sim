import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../../src/sim/compile.ts";
import { coverage } from "../../src/sim/deck.ts";

test("forward references, die tables, costs and linked abilities compile into data", () => {
  const c = compile(`Name:Survey
Types:Sorcery
ManaCost:2 U/B X
A:SP$ RollDice | Sides$ 6 | ResultSubAbilities$ 1-4:Low,Else:High
SVar:Low:DB$ Draw | NumCards$ 1
SVar:High:DB$ Draw | NumCards$ N | SubAbility$ Low
SVar:N:Count$Valid Creature.YouCtrl`);
  assert.equal(c.cost.x, 1);
  assert.equal(c.cost.mana.pips[0].mask, 6);
  assert.equal(c.rules[0].rolls[1].run.next, c.rules[0].rolls[0].run);
  assert.equal(c.rules[0].rolls[0].hi, 4);
  assert.ok(c.blocks.includes("count Valid"));
});
test("diagnostics count a name once per deck card and bound cycles", () => {
  const c = compile(
    "Name:Clock\nTypes:Creature\nPT:2/3\nK:Uncharted\nA:AB$ Future | SubAbility$ Again\nSVar:Again:DB$ Future | SubAbility$ Again",
  );
  const d = {
    name: "test",
    main: [c, c],
    commanders: [],
    commander: false,
    identity: 0,
  };
  const report = coverage([d, d]);
  assert.equal(report.totals.partial, 2);
  assert.deepEqual(
    report.ranked.find(([key]) => key === "fx Future"),
    ["fx Future", 2],
  );
  assert.ok(c.missing.includes("reference Again"));
});

test("compile reports unsupported filter properties and parameters as missing instead of full", () => {
  const silver = compile(
    "Name:Silver\nManaCost:1\nTypes:Instant\nA:SP$ Destroy | ValidTgts$ Permanent.BorderColorSilver",
  );
  assert.ok(silver.missing.includes("filter BorderColorSilver"));
  const kickedMana = compile(
    "Name:Druid\nManaCost:1 G\nTypes:Creature Elf\nPT:0/2\nA:AB$ Mana | Cost$ T | Produced$ G | Amount$ 2 | RestrictValid$ Spell.Kicked",
  );
  assert.ok(kickedMana.missing.includes("filter Kicked"));
  const nat = compile(
    "Name:Crit\nManaCost:1 R\nTypes:Instant\nA:SP$ RollDice | Sides$ 20 | Natural$ True",
  );
  assert.ok(nat.missing.includes("param Natural"));
  const numFilter = compile(
    "Name:Ghoul\nManaCost:3 B\nTypes:Creature Zombie\nPT:3/1\nS:Mode$ Continuous | AddPower$ X\nSVar:X:Count$ValidGraveyard Creature.Above",
  );
  assert.ok(numFilter.missing.includes("filter Above"));
});
