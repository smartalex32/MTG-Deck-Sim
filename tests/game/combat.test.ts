import assert from "node:assert/strict";
import { test } from "node:test";
import { canBlock, cannotAttack, cannotBlock, previewCombat } from "../../src/game/combat.ts";
import type { GameCard, GameState } from "../../src/game/types.ts";
import { C, card, checkInvariants, must, put, refused, table } from "./helpers.ts";

const creature = (text: string, pt: string, more: { cost?: string; type?: string } = {}) => card({ name: `${text.replace(/,/g, "") || "Vanilla"} ${pt} ${more.cost ?? ""}`, cost: more.cost ?? "{1}{G}", type: more.type ?? "Creature — Test", text, pt });

test("damage table: one attacker against its blockers", () => {
  // attacker, blockers -> [who dies: A or blocker index], life lost by defender, life gained by attacker
  const cases: [string, string, [string, string][], string[], number, number][] = [
    ["", "3/3", [], [], 3, 0],
    ["", "3/3", [["", "2/2"]], ["0"], 0, 0],
    ["", "3/3", [["", "3/3"]], ["A", "0"], 0, 0],
    ["First strike", "3/1", [["", "3/3"]], ["0"], 0, 0],
    ["Double strike", "2/2", [["", "2/4"]], ["A", "0"], 0, 0],
    ["Double strike", "2/2", [], [], 4, 0],
    ["Trample", "5/5", [["", "2/2"]], ["0"], 3, 0],
    ["Trample, deathtouch", "5/5", [["", "4/4"]], ["0"], 4, 0],
    ["Double strike, trample", "3/3", [["", "2/2"]], ["0"], 4, 0],
    ["Deathtouch", "2/2", [["", "5/5"], ["", "6/6"]], ["A", "0", "1"], 0, 0],
    ["Lifelink", "4/4", [["", "1/1"]], ["0"], 0, 4],
    ["", "4/4", [["", "2/2"], ["", "2/2"], ["", "3/3"]], ["A", "0", "1"], 0, 0],
    ["Indestructible", "2/2", [["", "5/5"]], [], 0, 0],
    ["", "4/4", [["Indestructible", "1/1"]], [], 0, 0],
    ["", "4/4", [["First strike, deathtouch", "1/1"]], ["A"], 0, 0],
    ["Wither", "2/2", [["Indestructible", "1/2"]], ["0"], 0, 0],
  ];
  for (const [text, pt, blockers, deaths, damage, gain] of cases) {
    const state = table("duel");
    const attacker = put(state, 0, creature(text, pt));
    const defenders = blockers.map(([t, size]) => put(state, 1, creature(t, size)));
    const preview = previewCombat(state, { attacks: [{ card: attacker.id, target: { kind: "seat", seat: 1 } }], blocks: defenders.map((d) => ({ blocker: d.id, attacker: attacker.id })) });
    const named = preview.deaths.map((id) => (id === attacker.id ? "A" : String(defenders.findIndex((d) => d.id === id)))).sort();
    const label = `${text} ${pt} vs ${JSON.stringify(blockers)}`;
    assert.deepEqual(named, [...deaths].sort(), label);
    assert.equal(preview.damageToPlayers.reduce((n, d) => n + d.amount, 0), damage, label);
    assert.equal(preview.lifegain.reduce((n, d) => n + d.amount, 0), gain, label);
  }
});

test("blocking rules", () => {
  const state = table("duel");
  const at = (spec: ReturnType<typeof card>) => put(state, 0, spec);
  const by = (spec: ReturnType<typeof card>) => put(state, 1, spec);
  const ground = by(creature("", "2/2"));
  const flyer = by(C.drake);
  const spider = by(C.spider);
  const rats = by(C.rats);
  const robot = by(creature("", "1/1", { cost: "{1}", type: "Artifact Creature — Robot" }));
  put(state, 1, C.swamp);
  const table_: [ReturnType<typeof card>, GameCard, boolean][] = [
    [C.angel, ground, false], [C.angel, flyer, true], [C.angel, spider, true], [C.knight, rats, false], [C.knight, ground, true],
    [creature("Fear", "2/2"), ground, false], [creature("Fear", "2/2"), rats, true], [creature("Fear", "2/2"), robot, true],
    [creature("Intimidate", "2/2"), ground, true], [creature("Intimidate", "2/2"), flyer, false], [creature("Shadow", "2/2"), ground, false], [creature("Skulk", "1/1"), ground, false],
    [creature("Horsemanship", "2/2"), ground, false], [creature("Swampwalk", "2/2"), ground, false], [creature("Islandwalk", "2/2"), ground, true], [creature("This creature can't be blocked.", "2/2"), ground, false],
    [creature("Protection from creatures", "2/2"), ground, false], [creature("This creature can't be blocked by creatures with power 2 or less.", "2/2"), ground, false],
  ];
  for (const [spec, blocker, expected] of table_) assert.equal(canBlock(state, blocker, at(spec)), expected, `${spec.name} blocked by ${state.defs[blocker.defId].name}`);
  ground.tapped = true;
  assert.match(cannotBlock(state, ground, at(C.bear)) ?? "", /tapped/);
});

const attack = (state: GameState, cards: GameCard[], seat = 1) => must(state, 0, { type: "declareAttackers", attacks: cards.map((c) => ({ card: c.id, target: { kind: "seat", seat } })) });

test("a full combat: taps, waits for blocks, applies the preview and logs it", () => {
  const state = table("duel");
  const bear = put(state, 0, C.bear);
  const angel = put(state, 0, C.angel);
  const wall = put(state, 1, C.centaur);
  attack(state, [bear, angel]);
  assert.deepEqual([bear.tapped, angel.tapped, state.phase, state.combatStep], [true, false, "combat", "blockers"]);
  assert.match(refused(state, 0, { type: "combatDamage" }), /Waiting for Bob/);
  assert.match(refused(state, 1, { type: "declareBlockers", blocks: [{ blocker: wall.id, attacker: angel.id }] }), /flying/);
  must(state, 1, { type: "declareBlockers", blocks: [{ blocker: wall.id, attacker: bear.id }] });
  assert.equal(state.combatStep, "damage");
  must(state, 0, { type: "combatDamage" });
  assert.deepEqual([bear.zone, wall.zone, wall.damage, state.players[1].life, state.combatStep], ["graveyard", "battlefield", 2, 16, null]);
  assert.ok(state.log.some((l) => l.text === "Grizzly Bears dies"));
  assert.match(refused(state, 0, { type: "declareAttackers", attacks: [] }), /over/);
  must(state, 0, { type: "setPhase", phase: "combat" });
  assert.equal(state.combatStep, "attackers");
  checkInvariants(state);
});

test("changing your mind untaps, sickness and defenders are respected", () => {
  const state = table("duel");
  const a = put(state, 0, C.bear);
  const b = put(state, 0, C.centaur);
  put(state, 1, C.bear);
  attack(state, [a, b]);
  attack(state, [b]);
  assert.deepEqual([a.tapped, a.attacking, b.tapped], [false, null, true]);
  const fresh = put(state, 0, C.bear, "battlefield", { sinceTurn: state.turn });
  assert.match(cannotAttack(state, fresh) ?? "", /haste/);
  must(state, 0, { type: "counters", card: fresh.id, name: "haste", delta: 1 });
  assert.equal(cannotAttack(state, fresh), null);
  assert.match(cannotAttack(state, put(state, 0, creature("Defender", "0/4"))) ?? "", /can't attack/);
  const enchanted = put(state, 0, C.bear);
  put(state, 1, C.pacifism, "battlefield", { attachedTo: enchanted.id });
  assert.match(cannotAttack(state, enchanted) ?? "", /can't attack/);
});

test("menace needs two blockers; a blocked attacker stays blocked", () => {
  const state = table("duel");
  const brute = put(state, 0, C.boar);
  const one = put(state, 1, C.bear);
  const two = put(state, 1, C.bear);
  attack(state, [brute]);
  assert.match(refused(state, 1, { type: "declareBlockers", blocks: [{ blocker: one.id, attacker: brute.id }] }), /two or more/);
  must(state, 1, { type: "declareBlockers", blocks: [one, two].map((c) => ({ blocker: c.id, attacker: brute.id })) });
  must(state, 1, { type: "move", cards: [one.id, two.id], to: "graveyard" });
  must(state, 0, { type: "combatDamage" });
  assert.equal(state.players[1].life, 20);
});

test("commander damage, poison and planeswalkers", () => {
  const state = table("ffa");
  const boss = put(state, 0, C.krenko, "battlefield", { isCommander: true });
  const infect = put(state, 0, creature("Infect", "3/3"));
  const toxic = put(state, 0, creature("Toxic 2", "1/1"));
  const walker = put(state, 1, C.walker, "battlefield", { counters: { Loyalty: 3 } });
  const biter = put(state, 0, C.centaur);
  must(state, 0, { type: "declareAttackers", attacks: [...[boss, infect, toxic].map((c) => ({ card: c.id, target: { kind: "seat" as const, seat: 1 } })), { card: biter.id, target: { kind: "card", id: walker.id } }] });
  assert.equal(state.combatStep, "damage", "nobody can block, so nobody has to answer");
  must(state, 0, { type: "combatDamage" });
  const bob = state.players[1];
  assert.deepEqual([bob.life, bob.poison, bob.commanderDamage["0:Krenko, Test Boss"]], [36, 5, 3]);
  assert.equal(walker.zone, "graveyard");
});

test("only opponents can be attacked; teammates may block for each other", () => {
  const ring = table("pinnacle");
  const bear = put(ring, 0, C.bear);
  assert.match(refused(ring, 0, { type: "declareAttackers", attacks: [{ card: bear.id, target: { kind: "seat", seat: 1 } }] }), /cannot attack Bob/);
  attack(ring, [bear], 2);
  const giants = table("2hg");
  const mine = put(giants, 0, C.bear);
  const partner = put(giants, 1, C.bear);
  const guard = put(giants, 3, C.centaur);
  assert.match(refused(giants, 0, { type: "declareAttackers", attacks: [{ card: mine.id, target: { kind: "seat", seat: 1 } }] }), /cannot attack/);
  attack(giants, [mine], 2);
  must(giants, 1, { type: "declareAttackers", attacks: [{ card: partner.id, target: { kind: "seat", seat: 3 } }] });
  assert.deepEqual([giants.blocksDone, giants.combatStep], [[2], "blockers"]);
  must(giants, 3, { type: "declareBlockers", blocks: [{ blocker: guard.id, attacker: mine.id }] });
  must(giants, 1, { type: "combatDamage" });
  assert.deepEqual([mine.zone, giants.players[2].life, giants.players[3].life], ["graveyard", 58, 58]);
});

test("the organizer can move combat on for someone who left", () => {
  const state = table("ffa");
  const bear = put(state, 0, C.bear);
  put(state, 1, C.bear);
  attack(state, [bear]);
  assert.match(refused(state, 0, { type: "declareBlockers", blocks: [] }), /Nobody/);
  state.players[1].connected = false;
  must(state, 0, { type: "declareBlockers", blocks: [] });
  must(state, 0, { type: "combatDamage" });
  assert.equal(state.players[1].life, 38);
});
