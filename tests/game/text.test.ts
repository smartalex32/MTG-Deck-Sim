import assert from "node:assert/strict";
import { test } from "node:test";
import { counterName } from "../../src/game/counter-names.ts";
import { abilityEffect, effectLabel, parseEffects, suggestedActions } from "../../src/game/effects.ts";
import { effectivePT, entersTapped, hasKeyword, normalize, triggers } from "../../src/game/text.ts";
import type { CardDef } from "../../src/game/types.ts";
import { C, card, must, put, table } from "./helpers.ts";

test("power and toughness: counters, pumps, attachments, anthems and stars", () => {
  const state = table("duel");
  const goblin = put(state, 0, C.goblin);
  const bear = put(state, 0, C.bear);
  const pt = (c: typeof goblin) => { const v = effectivePT(state, c)!; return `${v.power}/${v.toughness}`; };
  put(state, 0, C.anthem);
  const chief = put(state, 0, C.chieftain);
  assert.deepEqual([pt(goblin), pt(bear), pt(chief)], ["4/3", "3/3", "3/3"]);
  assert.deepEqual([hasKeyword(state, goblin, "haste"), hasKeyword(state, bear, "haste")], [true, false]);
  put(state, 0, C.greaves, "battlefield", { attachedTo: bear.id });
  bear.counters = { "+1/+1": 2, "-1/-1": 1, "+0/+2": 1, Flying: 1 };
  bear.pumpP = 3;
  assert.equal(pt(bear), "9/6");
  assert.equal(hasKeyword(state, bear, "flying"), true);
  assert.equal(pt(put(state, 1, C.goblin)), "2/1");
  const star = put(state, 0, card({ name: "Crusader", cost: "{W}", type: "Creature — Knight", text: "Crusader's power and toughness are each equal to the number of creatures you control.", pt: "*/*" }));
  assert.equal(pt(star), "5/5");
  const riddle = put(state, 1, card({ name: "Riddle", cost: "{W}", type: "Creature — Knight", text: "Riddle's power is equal to the phase of the moon.", pt: "*/3" }));
  assert.equal(effectivePT(state, riddle)?.power, null);
  assert.equal(effectivePT(state, put(state, 0, C.forest)), null);
  const granted = put(state, 0, card({ name: "Mask", cost: "{1}", type: "Artifact — Equipment", text: "Equipped creature gets +1/+1 for each artifact you control and has trample and lifelink.\nEquip {2}" }), "battlefield", { attachedTo: goblin.id });
  assert.equal(pt(goblin), "6/5");
  assert.ok(granted && hasKeyword(state, goblin, "lifelink"));
});

test("enters tapped only when the text says so without a condition", () => {
  const land = (text: string) => card({ name: "Test Land", type: "Land", text }).faces[0];
  assert.deepEqual([
    land("This land enters tapped."), land("Test Land enters the battlefield tapped."), land("This land enters tapped unless you control a basic land."),
    land("As Test Land enters, you may pay 2 life. If you don't, it enters tapped."), land("{T}: Add {G}."),
  ].map(entersTapped), [true, true, false, false, false]);
});

test("trigger reminders know whose they are and what happened", () => {
  const state = table("ffa");
  const mk = (name: string, text: string, seat = 0) => put(state, seat, card({ name, cost: "{1}", type: "Enchantment", text }));
  const mine = mk("Mine", "At the beginning of your upkeep, draw a card.");
  mk("Theirs", "At the beginning of your upkeep, draw a card.", 1);
  const each = mk("Each", "At the beginning of each player's upkeep, that player loses 1 life.", 1);
  const ids = (moment: Parameters<typeof triggers>[1], subject?: string) => triggers(state, moment, subject).map((t) => t.cardId);
  assert.deepEqual(ids("upkeep"), [mine.id, each.id]);
  const land = put(state, 0, C.forest);
  const fall = mk("Fall", "Landfall — Whenever a land you control enters, you gain 1 life.");
  assert.deepEqual(ids("landfall", land.id), [fall.id]);
  const soul = mk("Soul", "Whenever another creature you control enters, you gain 1 life.");
  const sage = put(state, 0, C.sage);
  assert.deepEqual(ids("enters", sage.id).sort(), [soul.id, sage.id].sort());
  assert.deepEqual(ids("enters", put(state, 1, C.bear).id), []);
  const caster = mk("Caster", "Whenever you cast an instant or sorcery spell, scry 1.");
  must(state, 0, { type: "cast", card: put(state, 0, C.bolt, "hand").id, free: true });
  assert.deepEqual(ids("cast"), [caster.id]);
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  const whisperer = card({ name: "Whisperer", cost: "{G}", type: "Creature — Elf", text: "Whenever you cast a creature spell, draw a card.", pt: "2/3" });
  const cast = put(state, 0, whisperer, "hand").id;
  must(state, 0, { type: "cast", card: cast, free: true });
  assert.equal(ids("cast").includes(cast), false, "a spell does not see itself being cast");
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  const raider = put(state, 0, card({ name: "Raider", cost: "{R}", type: "Creature — Orc", text: "Whenever Raider attacks, draw a card.", pt: "2/2" }));
  must(state, 0, { type: "declareAttackers", attacks: [{ card: raider.id, target: { kind: "seat", seat: 1 } }] });
  assert.deepEqual(ids("attack"), [raider.id]);
  const martyr = put(state, 0, card({ name: "Martyr", cost: "{W}", type: "Creature — Human", text: "When this creature dies, draw a card.", pt: "1/1" }), "graveyard");
  assert.deepEqual(ids("dies", martyr.id), [martyr.id]);
});

test("common effects are understood, the rest is reported", () => {
  const read = (text: string, x = 0) => { const { modes } = parseEffects(normalize(text, ["Spell"]), x); return [modes.flatMap((m) => m.effects).map(effectLabel).join("; "), modes.flatMap((m) => m.unknown).length]; };
  const cases: [string, string, number][] = [
    ["Draw two cards, then discard a card.", "Draw 2; Discard 1", 0],
    ["Target player draws two cards and loses 2 life.", "Target player: draw 2; Target player: lose 2 life", 0],
    ["Each opponent loses 2 life and you gain 2 life.", "Each opponent: lose 2 life; Gain 2 life", 0],
    ["Spell deals 3 damage to any target.", "3 damage", 0],
    ["Destroy all creatures. They can't be regenerated.", "Destroy all", 0],
    ["Exile target creature. Its controller gains life equal to its power.", "Exile target", 1],
    ["Return target nonland permanent to its owner's hand.", "Return to hand target", 0],
    ["Create three 1/1 white Soldier creature tokens with vigilance.", "Create 3 Soldier tokens", 0],
    ["Create a tapped Treasure token.", "Create 1 Treasure token", 0],
    ["Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.", "Search library", 0],
    ["Search your library for a card, put that card into your hand, then shuffle.", "Search library", 0],
    ["Surveil 2, then draw a card.", "Surveil 2; Draw 1", 0],
    ["Put two +1/+1 counters on target creature you control.", "Add 2 +1/+1 counters", 0],
    ["Target creature gets +3/+3 until end of turn.", "+3/+3 until end of turn", 0],
    ["Return target creature card from your graveyard to the battlefield.", "Return from graveyard to battlefield", 0],
    ["Proliferate.", "Proliferate", 0], ["Take an extra turn after this one.", "", 1],
    ["Choose one —\n• Destroy target artifact.\n• Spell deals 2 damage to target creature.", "Destroy target; 2 damage", 0],
  ];
  for (const [text, labels, unknown] of cases) assert.deepEqual(read(text), [labels, unknown], text);
  assert.equal(read("Spell deals X damage to target creature.", 5)[0], "5 damage");
  assert.equal(abilityEffect("Whenever this creature attacks, draw a card."), "draw a card.");
});

test("quick chips become ordinary actions", () => {
  const state = table("ffa");
  const [chip] = suggestedActions(C.fodder as CardDef, "resolve", { seat: 0 });
  assert.equal(chip.label, "Create 2 Goblin tokens");
  must(state, 0, chip.actions[0]);
  const token = state.cards[state.players[0].battlefield[0]];
  assert.match(token.defId, /goblin-token-id/);
  assert.deepEqual(effectivePT(state, token), { power: 1, toughness: 1 });
  assert.equal(suggestedActions(C.bolt as CardDef, "resolve", { seat: 0 })[0].needs, "target");
  const aimed = suggestedActions(C.bolt as CardDef, "resolve", { seat: 0, table: state, targets: [{ kind: "seat", seat: 2 }] })[0];
  assert.deepEqual(aimed, { label: "3 damage", needs: null, actions: [{ type: "life", seat: 2, delta: -3 }] });
  assert.deepEqual(suggestedActions(C.sage as CardDef, "enters", { seat: 0 })[0].actions, [{ type: "draw", count: 1 }]);
  assert.deepEqual(suggestedActions(C.doomBlade as CardDef, "resolve", { seat: 0 })[0].needs, "card");
});

test("one spelling per counter", () => {
  assert.deepEqual(["loyalty", " FIRST STRIKE ", "my thing"].map(counterName), ["Loyalty", "First strike", "my thing"]);
});
