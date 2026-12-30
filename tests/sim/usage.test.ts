import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../../src/sim/compile.ts";
import { play } from "../../src/sim/play.ts";
// @ts-expect-error Offline Node diagnostics live outside the TypeScript app.
import * as audit from "../../scripts/script-usage.mjs";
// @ts-expect-error Offline Node diagnostics live outside the TypeScript app.
import { findings } from "../../scripts/script-usage-static.mjs";

const { observeUsage, parseUsage, sample, summary } = audit;

test("usage links nested stack entries and only counts explicit public events", () => {
  const def = compile(`Name:Scout, First
Types:Creature Scout
PT:2/1
ManaCost:1 G
A:AB$ Dig | Cost$ 1 | DigNum$ 2
A:AB$ Untap | Cost$ 1 | ValidTgts$ Permanent | TargetMin$ 0
T:Mode$ Attacks | ValidCard$ Card.Self | Execute$ X
SVar:X:DB$ Token | TokenAmount$ 2 | TokenScript$ soldier`);
  const cards = parseUsage(
    [
      "Add To Stack: Ai(1)-One cast Scout, First",
      "Resolve Stack: Scout, First - Creature 2 / 1",
      "Add To Stack: Ai(1)-One activated Scout, First",
      "Add To Stack: Ai(1)-One activated Scout, First targeting [Scout, First (11)]",
      "Resolve Stack: Untap target permanent.",
      "Resolve Stack: Ai(1)-One scried 2.",
      "Resolve Stack: Ai(1)-One looks at the top two cards of their library.",
      "Combat: Ai(1)-One assigned Scout, First (11) and Bear (12) to attack Ai(2)-Two.",
      "Ai(1)-One assigned Wolf (13) to attack Ai(3)-Three.",
      "Combat: Ai(2)-Two assigned Bird Token (H7) to block Wolf (13).",
      "Add To Stack: Ai(1)-One triggered Scout, First",
      "Resolve Stack: Create two tokens and put a +1/+1 counter on each.",
      "Damage: Scout, First (11) deals 3 combat damage to Ai(2)-Two.",
      "Zone Change: Scout, First (11) was put into Exile from Battlefield.",
    ].join("\n"),
    new Map([[def.name, def]]),
    ["Uncast"],
  );
  assert.equal(cards.get("Uncast").size, 0);
  assert.equal(cards.get("Bear").get("attack"), 1);
  assert.equal(cards.get("Wolf").get("attack"), 1);
  assert.equal(cards.get("Bird Token").get("block"), 1);
  assert.deepEqual(Object.fromEntries(cards.get(def.name)), {
    cast: 1,
    activated: 2,
    "activated targeted": 1,
    "activated targets namesake": 1,
    "activated 1 Dig": 1,
    "activated 2 Untap": 1,
    attack: 1,
    triggered: 1,
    "triggered 1 Attacks Token": 1,
    damage: 3,
    "to Exile": 1,
  });
});

test("usage preserves ambiguity and separates visible and available games", () => {
  const def = compile(`Name:Watcher
Types:Enchantment
ManaCost:1
T:Mode$ LifeGained | Execute$ X
T:Mode$ LifeLost | Execute$ X
SVar:X:DB$ Draw | NumCards$ 1`);
  const events = parseUsage(
    "Add To Stack: Ai(1)-One triggered Watcher\nResolve Stack: Draw one.",
    new Map([[def.name, def]]),
  ).get(def.name);
  assert.equal(events.get("triggered ?"), 1);
  const seen = [[1, events]];
  assert.equal(sample(seen, "triggered").rate, 1);
  assert.equal(
    sample(
      seen,
      "triggered",
      new Map([
        [1, 1],
        [2, 1],
      ]),
    ).rate,
    0.5,
  );
  assert.ok(sample(seen, "attack").ci[1] > 0);
  assert.equal(sample([], "attack").rate, null);
  assert.equal(
    summary([
      { key: "triggered", available: [1, 10], perGame: [2, 1] },
      { key: "tokens made", available: [1, 10], perGame: [null, 200] },
    ]).agreement,
    1 - 1 / 3,
  );
});

test("the usage observer leaves seeded records unchanged and attributes effects to the host", () => {
  const field = compile(
    "Name:Field\nTypes:Basic Land Plains\nManaCost:no cost",
  );
  const bear = compile(`Name:Scout
Types:Creature Bear
ManaCost:1
PT:2/2
T:Mode$ ChangesZone | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ Grow
SVar:Grow:DB$ PutCounter | Defined$ Self | CounterType$ P1P1 | CounterNum$ 2`);
  const decks = Array(4).fill({
    name: "A",
    commander: true,
    identity: 1,
    commanders: [],
    main: Array.from({ length: 99 }, (_, i) => (i % 2 ? field : bear)),
  });
  const observer = observeUsage([]);
  const a = play(decks, new Map(), 73);
  const b = play(decks, new Map(), 73, undefined, false, "forge", observer);
  assert.deepEqual(b.record, a.record);
  const events = observer.cards.get("Scout");
  assert.ok(events.get("triggered") > 0);
  assert.equal(events.get("counters placed"), 2 * events.get("triggered"));
});

test("the static audit catches silent misses on accepted rules and rejects unobserved events", () => {
  const def = compile(`Name:Test
Types:Creature
ManaCost:1
PT:1/1
T:Mode$ Phase | Phase$ Upkeep | Execute$ X
SVar:X:DB$ Draw | Defined$ Self | NumCards$ 1 | Natural$ True
S:Mode$ Continuous | Affected$ Creature.BogusFilter | AddPower$ 1 | CheckSVar$ 0 | SVarCompare$ GE1`);
  assert.deepEqual(def.missing, []);
  const issues = findings(def, new Set(["Creature"]));
  for (const issue of [
    "defined player Self",
    "review parameter Natural",
    "filter BogusFilter",
    "condition CheckSVar",
  ])
    assert.ok(issues.includes(issue), issue);
  const badPhase = compile(
    "Name:Test\nTypes:Creature\nManaCost:1\nPT:1/1\nT:Mode$ Phase | Phase$ Cleanup | Execute$ X\nSVar:X:DB$ Draw | NumCards$ 1",
  );
  assert.ok(findings(badPhase, new Set()).includes("phase Cleanup"));
  const absent = compile(
    "Name:Test\nTypes:Creature\nManaCost:1\nPT:1/1\nT:Mode$ NeverEmitted | Execute$ X\nSVar:X:DB$ Draw | NumCards$ 1",
  );
  assert.ok(findings(absent, new Set()).includes("event NeverEmitted"));
  const compiled = compile(`Name:SearchAndEquip
Types:Artifact
ManaCost:2
S:Mode$ ReduceCost | ValidCard$ Card | ValidSpell$ Activated.Equip | Activator$ You | Amount$ 1
A:AB$ Mana | Cost$ T | Produced$ C | RestrictValid$ Spell.Artifact,Activated
A:AB$ ChangeZone | Cost$ T | Origin$ Library | Destination$ Hand | ChangeType$ Land.Basic | ShuffleNonMandatory$ True`);
  assert.deepEqual(compiled.missing, []);
  assert.deepEqual(findings(compiled, new Set(["Artifact", "Land", "Basic"])), []);
});

test("keyword reminders cannot impersonate a printed noncreature trigger", () => {
  const def = compile(`Name:Teacher
Types:Creature
ManaCost:1
PT:2/2
K:Prowess
K:Ward:2
T:Mode$ SpellCast | ValidCard$ Card.nonCreature | Execute$ X | TriggerDescription$ Whenever you cast a noncreature spell, draw a card.
SVar:X:DB$ Draw | NumCards$ 1`);
  const events = parseUsage(
    [
      "Add To Stack: Ai(1)-One triggered Teacher",
      "Resolve Stack: Prowess (Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.)",
      "Add To Stack: Ai(1)-One triggered Teacher",
      "Resolve Stack: Ward {2} (Whenever this permanent becomes the target of a spell, ...)",
    ].join("\n"),
    new Map([[def.name, def]]),
  ).get(def.name);
  assert.equal(events.get("triggered 1 SpellCast Pump"), 1);
  assert.equal(events.get("triggered Ward"), 1);
  assert.equal(events.get("triggered 2 SpellCast Draw"), undefined);
});

test("unidentified announcements preclude a claim of zero Java uses", () => {
  assert.equal(audit.usageGroup(0, 4, 1), "frequency");
  assert.equal(audit.usageGroup(0, 1, 1), null);
  assert.equal(audit.usageGroup(0, 1), "Java never uses");
  assert.equal(audit.usageGroup(2, 0), "never fires");
});
