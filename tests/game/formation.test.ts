import assert from "node:assert/strict";
import { test } from "node:test";
import { activation, chooseAttacks, resolvedStep } from "../../src/game/bot.ts";
import { cannotAttack, previewCombat } from "../../src/game/combat.ts";
import { abilityEffect, landcycling } from "../../src/game/effects.ts";
import { castCost, manaSources } from "../../src/game/mana.ts";
import { effectivePT, hasKeyword } from "../../src/game/text.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, lands, must, put, refused, table } from "./helpers.ts";

test("defender permission and toughness damage apply on both sides of combat without changing power", () => {
  const state = table();
  const wall = put(state, 0, card({ name: "Wall", type: "Creature — Wall", pt: "0/5", text: "Defender" }));
  const foe = put(state, 1, C.centaur);
  assert.ok(cannotAttack(state, wall));
  const source = put(state, 0, card({ name: "Formation", type: "Enchantment", text: "Each creature you control assigns combat damage equal to its toughness rather than its power.\nCreatures you control can attack as though they didn't have defender." }));
  assert.equal(cannotAttack(state, wall), null);
  assert.ok(!hasKeyword(state, put(state, 0, C.elf), "defender"));
  assert.equal(effectivePT(state, wall)?.power, 0);
  assert.ok(chooseAttacks(viewFor(state, 0), 0, "normal").some((a) => a.card === wall.id));
  const block = () => previewCombat(state, { attacks: [{ card: foe.id, target: { kind: "seat", seat: 0 } }], blocks: [{ blocker: wall.id, attacker: foe.id }] });
  assert.deepEqual(block().deaths, [foe.id]);
  put(state, 1, C.pacifism, "battlefield", { attachedTo: wall.id });
  assert.ok(cannotAttack(state, wall));
  source.phasedOut = true;
  assert.deepEqual(block().deaths, []);
});

test("mana checks land thresholds and scales with defenders and source counters", () => {
  const state = table();
  const land = put(state, 0, card({ name: "Vault", type: "Land", text: "{T}: Add {C}{C}. Activate only if you control five or more lands." }));
  const ramp = put(state, 0, card({ name: "Ramp", type: "Creature", text: "Defender\n{T}: Add {G} for each creature you control with defender." }));
  const rock = put(state, 0, card({ name: "Battery", type: "Artifact", text: "{T}: Add {C} for each charge counter on this artifact." }), "battlefield", { counters: { Charge: 3 } });
  const units = (id: string) => manaSources(state, 0).find((s) => s.card === id)?.options[0].units.length;
  lands(state, 0, C.forest, 3);
  assert.equal(units(land.id), undefined);
  assert.equal(units(rock.id), 3);
  assert.equal(units(ramp.id), 1);
  put(state, 0, C.forest);
  assert.equal(units(land.id), 2);
  land.phasedOut = true;
  assert.equal(units(land.id), undefined);
});

test("zone discounts, opposing creatures and undaunted reduce only generic costs", () => {
  const state = table();
  put(state, 0, card({ name: "Reclaim", type: "Artifact", text: "Spells you cast from your graveyard or from exile cost {2} less to cast." }));
  const data = card({ name: "Less", cost: "{4}{W}", type: "Creature", text: "Undaunted\nThis spell costs {1} less to cast for each creature your opponents control." });
  put(state, 0, C.bear);
  put(state, 1, C.bear);
  const spell = put(state, 0, data, "hand");
  assert.equal(castCost(state, spell)?.generic, 2);
  const exiled = put(state, 0, data, "exile");
  assert.equal(castCost(state, exiled)?.generic, 0);
  assert.equal(castCost(state, exiled)?.pips.length, 1);
});

test("landcycling discards, searches only matching cards and shuffles without drawing", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  for (const id of [...state.players[0].hand]) must(state, 0, { type: "move", cards: [id], to: "graveyard" });
  const cycle = put(state, 0, card({ name: "Pathfinder", type: "Creature", text: "Plainscycling {1}" }), "hand");
  put(state, 0, C.forest);
  const land = put(state, 0, C.plains, "library");
  const view = viewFor(state, 0);
  const action = activation(view, 0, manaSources(view, 0))!;
  assert.equal(action.type, "activate");
  must(state, 0, action);
  assert.equal(cycle.zone, "graveyard");
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  for (let i = 0; i < 4; i++) {
    must(state, 0, resolvedStep(viewFor(state, 0), 0)!);
    assert.equal(!!viewFor(state, 1).cards[land.id], i === 1);
  }
  assert.deepEqual(state.players[0].hand, [land.id]);
  assert.equal(state.searching, null);
  assert.match(refused(state, 0, action), /hand/);
  assert.equal(landcycling("Landcycling—Pay 2 life."), null);
  assert.match(abilityEffect("Basic landcycling {2}"), /basic land card/);
});
