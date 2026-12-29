import assert from "node:assert/strict";
import { test } from "node:test";
import { activation, castPlay, chooseAction, chooseAttacks, counterspell, resolvedStep } from "../../src/game/bot.ts";
import { choicesFor } from "../../src/game/choices.ts";
import { manaCapacity, manaSources } from "../../src/game/mana.ts";
import { effectivePT, hasKeyword } from "../../src/game/text.ts";
import type { GameCard, GameState, TargetRef } from "../../src/game/types.ts";
import { viewFor } from "../../src/game/view.ts";
import { castTargets } from "../../src/screens/table/targeting.ts";
import { C, card, checkInvariants, lands, must, put, refused, table } from "./helpers.ts";

const at = ({ id }: GameCard) => ({ kind: "card", id } as const);
const foe = { kind: "seat", seat: 1 } as const;
const spell = (state: GameState, text: string, cost = "{0}", type = "Sorcery", seat = 0) =>
  put(state, seat, card({ name: `Test ${Object.keys(state.cards).length}`, type, cost, text }), "hand");

function plan(state: GameState, card: GameCard) {
  const view = viewFor(state, card.owner);
  const sources = manaSources(view, card.owner);
  const action = castPlay(view, card.owner, view.cards[card.id], sources, manaCapacity(view.players[card.owner].mana, sources))?.action;
  return action?.type === "cast" ? action : null;
}

function resolve(state: GameState) {
  const top = state.stack.at(-1)!;
  must(state, top.controller, { type: "resolve", item: top.id });
  if (state.players[top.controller].kind === "bot") for (let i = 0; i < 20; i++) {
    const step = resolvedStep(viewFor(state, top.controller), top.controller);
    if (!step) break;
    must(state, top.controller, step);
  }
  checkInvariants(state);
}

function cast(state: GameState, card: GameCard, ...targets: TargetRef[]) {
  must(state, card.owner, { type: "cast", card: card.id, targets, free: true });
  resolve(state);
}

test("a known condition gates its whole sentence and an unknown one never becomes a bot step", () => {
  for (const kind of ["bot", "human"] as const) {
    const state = table("duel", { kinds: [kind] });
    const bear = put(state, 1, C.bear);
    const clause = "If you control a Swamp, destroy all creatures.";
    cast(state, spell(state, clause));
    cast(state, spell(state, "If a creature died this turn, draw a card and destroy all creatures."));
    cast(state, spell(state, "Destroy all creatures and draw a card unless an opponent pays {2}."));
    assert.equal(bear.zone, "battlefield");
    put(state, 0, C.swamp);
    cast(state, spell(state, clause));
    assert.equal(bear.zone, "graveyard");
  }
});

test("a free cast charges alternate life only when its condition is known to hold", () => {
  const state = table("duel");
  const cost = "you may pay 4 life rather than pay this spell's mana cost.";
  const before = state.players[0].life;
  cast(state, spell(state, "If you control a Swamp, " + cost));
  cast(state, spell(state, "If a creature died this turn, " + cost));
  assert.equal(state.players[0].life, before);
  put(state, 0, C.swamp);
  cast(state, spell(state, "If you control a Swamp, " + cost));
  assert.equal(state.players[0].life, before - 4);
});

test("casting spends the selected permanent once, before resolution, and rejects invalid costs", () => {
  for (const [what, data] of [["a creature", C.bear], ["a land", C.forest], ["an artifact", C.solRing]] as const) {
    const state = table();
    const s = spell(state, `As an additional cost to cast this spell, sacrifice ${what}.\nDraw three cards.`);
    assert.equal(plan(state, s), null);
    assert.match(refused(state, 0, { type: "cast", card: s.id }), /sacrifice/);
    const victim = put(state, 0, data);
    const other = put(state, 0, data);
    assert.ok(plan(state, s)?.paymentCard);
    refused(state, 0, { type: "cast", card: s.id, paymentCard: put(state, 1, data).id });
    must(state, 0, { type: "cast", card: s.id, paymentCard: victim.id });
    assert.deepEqual([victim.zone, other.zone, s.zone], ["graveyard", "battlefield", "stack"]);
    resolve(state);
  }
  const state = table();
  const treasure = put(state, 0, card({ name: "Treasure", type: "Artifact", text: "{T}, Sacrifice this artifact: Add one mana of any color." }));
  const s = spell(state, "As an additional cost to cast this spell, sacrifice an artifact.\nDraw two cards.", "{1}");
  assert.equal(plan(state, s), null);
  refused(state, 0, { type: "cast", card: s.id, paymentCard: treasure.id });
  assert.equal(treasure.zone, "battlefield");
});

test("discarding excludes the spell and the bot weighs life against a spare card", () => {
  const state = table();
  must(state, 0, { type: "move", cards: [...state.players[0].hand], to: "library" });
  const s = spell(state, "As an additional cost to cast this spell, discard a card.\nDraw two cards.");
  assert.equal(plan(state, s), null);
  refused(state, 0, { type: "cast", card: s.id, paymentCard: s.id });
  const spare = put(state, 0, C.forest, "hand");
  must(state, 0, plan(state, s)!);
  assert.equal(spare.zone, "graveyard");
  resolve(state);
  const either = spell(state, "As an additional cost to cast this spell, discard a card or pay 3 life.\nDraw two cards.");
  assert.ok(plan(state, either)?.payLife);
  state.players[0].life = 2;
  refused(state, 0, { type: "cast", card: either.id, payLife: true });
  const payment = plan(state, either)!;
  assert.ok(payment.paymentCard);
  must(state, 0, payment);
  assert.equal(state.cards[payment.paymentCard].zone, "graveyard");
  assert.equal(state.players[0].life, 2);
});

test("life for X buys the smallest profitable sweep and leaves a larger friendly creature", () => {
  const state = table("duel", { kinds: ["bot"] });
  const s = spell(state, "As an additional cost to cast this spell, pay X life.\nAll creatures get -X/-X until end of turn.");
  const kept = put(state, 0, C.wurm);
  assert.equal(plan(state, s), null);
  const hit = put(state, 1, C.centaur);
  const action = plan(state, s)!;
  assert.equal(action.x, 3);
  must(state, 0, action);
  resolve(state);
  assert.equal(state.players[0].life, 17);
  assert.equal(effectivePT(state, hit)?.toughness, 0);
  assert.equal(effectivePT(state, kept)?.toughness, 3);
});

test("filtered counters check the spell, value cheap removal, and give the rider to the caster", () => {
  for (const [filter, creature] of [["noncreature", false], ["enchantment, instant, or sorcery", false], ["creature", true]] as const) {
    for (const body of [false, true]) {
      const state = table();
      const victim = put(state, 0, C.wurm);
      spell(state, `Counter target ${filter} spell. Its controller creates a 2/2 blue Bird creature token with flying.`, "{0}", "Instant");
      const threat = put(state, 1, body ? C.wurm : C.doomBlade, "hand");
      must(state, 1, { type: "cast", card: threat.id, free: true, targets: body ? [] : [at(victim)] });
      const counter = counterspell(viewFor(state, 0), 0);
      assert.equal(!!counter, creature === body, filter);
      if (!counter) continue;
      must(state, 0, counter);
      resolve(state);
      assert.equal(threat.zone, "graveyard");
      assert.equal(state.players[1].battlefield.length, 1);
      assert.equal(state.cards[state.players[1].battlefield[0]].isToken, true);
    }
  }
});

const delayedMana = "Counter target spell. At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value.";

test("a counter banks the spell's mana value including X for its caster’s next main phase, once", () => {
  for (const seat of [0, 1]) {
    const state = table("duel", { kinds: ["bot", "bot"] });
    const me = state.players[seat];
    for (const x of [3, 4]) {
      const counter = spell(state, delayedMana, "{0}", "Instant", seat);
      const threat = spell(state, "Draw X cards.", "{X}{X}{U}", "Instant", 1 - seat);
      must(state, 1 - seat, { type: "cast", card: threat.id, x, free: true });
      const answer = counterspell(viewFor(state, seat), seat);
      assert.equal(answer?.type === "cast" && answer.card, counter.id);
      must(state, seat, answer!);
      resolve(state);
      assert.equal(threat.zone, "graveyard");
    }
    assert.equal(me.nextMainMana, 16);
    assert.equal(me.mana.C, 0);
    must(state, 0, { type: "setPhase", phase: "main2" });
    if (seat === 1) {
      assert.equal(me.mana.C, 0);
      must(state, 0, { type: "endTurn" });
    }
    assert.equal(me.mana.C, 16);
    assert.equal(me.nextMainMana, undefined);
    must(state, seat, { type: "nextPhase" });
    assert.equal(me.mana.C, 0);
  }
});

test("ambiguous mana values and other delayed rewards stay manual", () => {
  for (const multi of [true, false]) {
    const state = table();
    const counter = spell(state, multi ? delayedMana : delayedMana.replace("{C}", "{U}"), "{0}", "Instant");
    const target = put(state, 1, multi ? C.mdfc : C.wurm, "hand");
    must(state, 1, { type: "cast", card: target.id, free: true });
    assert.equal(counterspell(viewFor(state, 0), 0), null);
    cast(state, counter, { kind: "stack", id: state.stack[0].id });
    assert.equal(target.zone, "stack");
    assert.equal(state.players[0].nextMainMana, undefined);
  }
});

test("a tax gives the controller the choice to pay, and a bot saves it for a tapped-out opponent", () => {
  for (const pay of [true, false, null]) {
    const state = table();
    if (pay !== null) lands(state, 1, C.forest, 2);
    const spellOnStack = put(state, 1, C.wurm, "hand");
    must(state, 1, { type: "cast", card: spellOnStack.id, free: true });
    const tax = spell(state, "Counter target spell unless its controller pays {2}.", "{0}", "Instant");
    assert.equal(!!counterspell(viewFor(state, 0), 0), pay === null);
    cast(state, tax, { kind: "stack", id: state.stack[0].id });
    if (pay !== null) {
      const choice = state.waiting![0];
      assert.equal(choice.seat, 1);
      refused(state, 1, { type: "resolve", item: state.stack[0].id });
      must(state, 1, { type: "answerTrigger", id: choice.id, skip: !pay });
    }
    assert.equal(spellOnStack.zone, pay ? "stack" : "graveyard");
    if (pay) assert.ok(state.players[1].battlefield.every((id) => state.cards[id].tapped));
  }
});

test("free commander spells need a commander on the battlefield", () => {
  const state = table();
  const s = spell(state, "If you control a commander, you may cast this spell without paying its mana cost.\nCounter target noncreature spell.", "{2}{U}", "Instant");
  must(state, 1, { type: "cast", card: put(state, 1, C.divination, "hand").id, free: true });
  assert.equal(counterspell(viewFor(state, 0), 0), null);
  put(state, 0, C.rhys, "battlefield", { isCommander: true });
  const action = counterspell(viewFor(state, 0), 0);
  assert.ok(action?.type === "cast" && action.free && action.card === s.id);
  must(state, 0, action);
  resolve(state);
  assert.equal(state.stack.length, 0);
});

test("protection responds to removal without redirecting it to a different creature", () => {
  const state = table("duel", { kinds: ["bot", "bot"] });
  const victim = put(state, 0, C.wurm);
  const other = put(state, 0, C.bear);
  const trick = spell(state, "Permanents you control gain hexproof and indestructible until end of turn.", "{0}", "Instant");
  assert.equal(plan(state, trick), null);
  must(state, 1, { type: "cast", card: put(state, 1, C.doomBlade, "hand").id, free: true, targets: [at(victim)] });
  const protect = chooseAction(viewFor(state, 0), 0, () => 0);
  assert.ok(protect?.type === "cast" && protect.card === trick.id);
  must(state, 0, protect);
  resolve(state);
  assert.ok(hasKeyword(state, victim, "hexproof"));
  resolve(state);
  assert.deepEqual([victim.zone, other.zone], ["battlefield", "battlefield"]);
});

test("a combat trick saves a blocker only when its damage would be lethal", () => {
  for (const attacker of [C.elf, C.wurm]) {
    const state = table();
    const a = put(state, 0, attacker);
    const b = put(state, 1, C.centaur);
    spell(state, "Until end of turn, target creature gets +1/+0 and gains indestructible.", "{0}", "Instant", 1);
    must(state, 0, { type: "declareAttackers", attacks: [{ card: a.id, target: foe }] });
    must(state, 1, { type: "declareBlockers", blocks: [{ attacker: a.id, blocker: b.id }] });
    const response = chooseAction(viewFor(state, 1), 1, () => 0);
    assert.equal(response?.type === "cast", attacker === C.wurm);
    if (response?.type === "cast") {
      must(state, 1, response);
      resolve(state);
      assert.ok(hasKeyword(state, b, "indestructible"));
    }
  }
});

test("reanimation targets either graveyard, pays the card's mana value and never substitutes a lost target", () => {
  for (const kind of ["bot", "human"] as const) {
    const state = table("duel", { kinds: [kind] });
    const s = spell(state, "Put target creature card from a graveyard onto the battlefield under your control. You lose life equal to that card's mana value.");
    put(state, 1, C.forest, "graveyard");
    assert.equal(plan(state, s), null);
    put(state, 0, C.elf, "graveyard");
    const wurm = put(state, 1, C.wurm, "graveyard");
    const action = plan(state, s)!;
    assert.deepEqual(action.targets, [at(wurm)]);
    must(state, 0, action);
    resolve(state);
    assert.deepEqual([wurm.zone, wurm.controller, state.players[0].life], ["battlefield", 0, 14]);
    const again = spell(state, "Return target creature card from your graveyard to the battlefield.");
    const other = put(state, 0, C.bear, "graveyard");
    must(state, 0, { type: "cast", card: again.id, targets: [at(other)] });
    must(state, 0, { type: "move", cards: [other.id], to: "exile" });
    resolve(state);
    assert.equal(state.players[0].graveyard.filter((id) => state.cards[id].defId === C.elf.id).length, 1);
  }
});

test("returning all or up to two cards respects type, owner and the selected set", () => {
  for (const what of ["creature", "land"]) {
    const state = table();
    const data = what === "land" ? C.forest : C.bear;
    const own = Array.from({ length: 3 }, () => put(state, 0, data, "graveyard"));
    const other = put(state, 1, data, "graveyard");
    const blank = put(state, 0, C.bolt, "graveyard");
    const s = spell(state, `Return up to two target ${what} cards from your graveyard to the battlefield tapped.`);
    const choice = castTargets(viewFor(state, 0), 0, state.defs[s.defId], 0)!;
    assert.equal(choice.max, 2);
    assert.ok(choice.fits(at(own[0])) && !choice.fits(at(other)) && !choice.fits(at(blank)));
    assert.equal(plan(state, s)?.targets?.length, 2);
    cast(state, s, at(own[0]), at(own[2]));
    assert.deepEqual(own.map((c) => c.tapped), [true, false, true]);
    assert.equal(own[1].zone, "graveyard");
    cast(state, spell(state, `Return all ${what} cards from your graveyard to the battlefield.`));
    assert.equal(own[1].zone, "battlefield");
    assert.deepEqual([other.zone, blank.zone], ["graveyard", "graveyard"]);
  }
});

test("control Auras release their host and cannot take a hexproof creature", () => {
  const state = table();
  const aura = () => spell(state, "Enchant creature\nYou control enchanted creature.", "{0}", "Enchantment — Aura");
  const body = put(state, 1, C.wurm);
  const s = aura();
  assert.deepEqual(plan(state, s)?.targets, [at(body)]);
  cast(state, s, at(body));
  assert.equal(body.controller, 0);
  must(state, 0, { type: "move", cards: [s.id], to: "graveyard" });
  assert.equal(body.controller, 1);
  must(state, 1, { type: "grant", cards: [body.id], keywords: ["hexproof"] });
  const next = aura();
  assert.equal(plan(state, next), null);
  cast(state, next, at(body));
  assert.deepEqual([next.zone, body.controller], ["graveyard", 1]);
});

test("the chosen X limits both the control spell and the table's target picker", () => {
  const state = table();
  const s = spell(state, "Gain control of target creature with mana value X or less.", "{X}");
  const big = put(state, 1, C.wurm);
  lands(state, 0, C.forest, 2);
  assert.equal(plan(state, s), null);
  const body = put(state, 1, C.bear);
  const filter = castTargets(viewFor(state, 0), 0, state.defs[s.defId], 0, false, 2)!;
  assert.ok(!filter.fits(at(big)) && filter.fits(at(body)));
  must(state, 0, plan(state, s)!);
  resolve(state);
  assert.deepEqual([body.controller, big.controller], [0, 1]);
});

test("temporary exile is tied to that stay on the battlefield and in exile", () => {
  for (const type of ["Creature", "Artifact", "Enchantment"]) {
    const state = table("duel", { kinds: ["bot"] });
    const victim = put(state, 1, C.wurm);
    const jail = spell(state, `When this ${type.toLowerCase()} enters, exile target nonland permanent an opponent controls until this ${type.toLowerCase()} leaves the battlefield.`, "{0}", type);
    cast(state, jail);
    assert.equal(victim.zone, "exile", type);
    if (type === "Artifact") {
      must(state, 1, { type: "move", cards: [victim.id], to: "hand" });
      must(state, 1, { type: "move", cards: [victim.id], to: "exile" });
    }
    must(state, 0, { type: "move", cards: [jail.id], to: "hand" });
    assert.equal(victim.zone, type === "Artifact" ? "exile" : "battlefield");
    assert.equal(victim.controller, 1);
    checkInvariants(state);
  }
});

test("copy tokens use printed characteristics and X limits a library search", () => {
  const state = table();
  const s = spell(state, "Create a token that's a copy of target artifact or creature you control.");
  put(state, 1, C.wurm);
  assert.equal(plan(state, s), null);
  const body = put(state, 0, C.bear, "battlefield", { counters: { "+1/+1": 3 } });
  cast(state, s, at(body));
  const made = state.cards[state.players[0].battlefield[1]];
  assert.ok(made.isToken && made.defId === body.defId);
  assert.deepEqual(made.counters, {});
  const search = spell(state, "Search your library for a creature card with mana value X or less, put it onto the battlefield, then shuffle.", "{X}");
  const small = put(state, 0, C.bear, "library");
  const big = put(state, 0, C.wurm, "library");
  lands(state, 0, C.forest, 2);
  must(state, 0, plan(state, search)!);
  resolve(state);
  const choice = state.waiting?.[0];
  if (choice) {
    const options = choicesFor(state, choice);
    assert.ok(options.includes(small.id) && !options.includes(big.id));
  } else {
    const view = viewFor(state, 0);
    must(state, 0, resolvedStep(view, 0)!);
    const action = resolvedStep(viewFor(state, 0), 0);
    assert.ok(action?.type === "move" && action.cards.every((id) => state.defs[state.cards[id].defId].cmc <= 2));
  }
});

test("only the chooser inspects a hand, only eligible cards can be discarded, and the log stays private", () => {
  const state = table("ffa", { seats: 3, rules: { consent: "ask" } });
  const inspect = spell(state, "Target player reveals their hand. You choose a nonland card from it. That player discards that card. You lose 2 life.");
  const secret = put(state, 1, card({ name: "Private Memory", type: "Instant" }), "hand");
  const land = put(state, 1, C.forest, "hand");
  cast(state, inspect, foe);
  const ask = state.waiting![0];
  assert.equal(ask.how, "showHand");
  assert.equal(chooseAction(viewFor(state, 0), 0, () => 0), null);
  assert.ok(!viewFor(state, 0).cards[secret.id]);
  must(state, 1, { type: "answerTrigger", id: ask.id });
  const choice = state.waiting![0];
  assert.ok(viewFor(state, 0).cards[secret.id]);
  for (const seat of [2, null]) {
    const other = viewFor(state, seat);
    assert.ok(!other.cards[secret.id] && !other.waiting?.[0].privateHand);
    assert.ok(!JSON.stringify(other).includes(secret.id));
  }
  refused(state, 0, { type: "answerTrigger", id: choice.id, targets: [at(land)] });
  must(state, 0, { type: "answerTrigger", id: choice.id, targets: [at(secret)] });
  assert.equal(secret.zone, "graveyard");
  assert.equal(state.players[0].life, 38);
  assert.ok(!viewFor(state, 0).cards[land.id]);
  assert.ok(!JSON.stringify(state.log).includes("Private Memory"));
});

test("the target's controller gets the life or optional basic land, even after the target leaves", () => {
  const state = table("duel", { kinds: ["bot"] });
  const victim = put(state, 1, C.centaur, "battlefield", { pumpP: 2 });
  cast(state, spell(state, "Exile target creature. Its controller gains life equal to its power."), at(victim));
  assert.deepEqual([victim.zone, state.players[1].life], ["exile", 25]);
  const target = put(state, 1, C.bear);
  cast(state, spell(state, "Destroy target permanent an opponent controls. Its controller may search their library for a basic land card, put it onto the battlefield, then shuffle."), at(target));
  assert.equal(target.zone, "graveyard");
  const ask = state.waiting![0];
  assert.equal(ask.seat, 1);
  assert.equal(ask.how, "seek");
  const before = [...state.players[1].library];
  must(state, 1, { type: "answerTrigger", id: ask.id, skip: true });
  assert.deepEqual(state.players[1].library, before);
});

test("extra turns come first, then play resumes with the regular next player", () => {
  const state = table("ffa", { seats: 3 });
  cast(state, spell(state, "Target player takes an extra turn after this one."), { kind: "seat", seat: 2 });
  cast(state, spell(state, "Take an extra turn after this one."));
  for (const seat of [0, 2, 1]) {
    must(state, state.active, { type: "endTurn" });
    assert.equal(state.active, seat);
  }
  assert.equal(state.round, 1);
  assert.equal(state.extraTurns, undefined);
});

test("an attack can bring a creature from hand before blocks, even when the original attacker flies over", () => {
  const state = table("duel", { kinds: ["bot"] });
  const lead = put(state, 0, card({ name: "Nara of the Hills", type: "Legendary Creature", pt: "2/2", text: "Flying\nWhenever Nara attacks an opponent, you may put an Angel, Demon, or Dragon creature card from your hand onto the battlefield tapped and attacking that opponent." }));
  const ground = put(state, 1, C.centaur);
  const rider = put(state, 0, card({ name: "Rider", type: "Creature — Demon", pt: "6/6", text: "Whenever this creature attacks, draw a card." }), "hand");
  const bear = put(state, 0, C.bear, "hand");
  must(state, 0, { type: "declareAttackers", attacks: [{ card: lead.id, target: foe }] });
  const ask = state.waiting![0];
  refused(state, 0, { type: "answerTrigger", id: ask.id, targets: [at(bear)] });
  must(state, 0, chooseAction(viewFor(state, 0), 0, () => 0)!);
  assert.deepEqual([rider.tapped, rider.attacking, state.combatStep], [true, foe, "blockers"]);
  must(state, 1, { type: "declareBlockers", blocks: [{ blocker: ground.id, attacker: rider.id }] });
  assert.notEqual(chooseAction(viewFor(state, 0), 0, () => 0)?.type, "activate");
});

test("haste equipment gives a new creature an attack this turn", () => {
  const state = table();
  const body = put(state, 0, C.wurm, "battlefield", { sinceTurn: state.turn });
  put(state, 0, card({ name: "Rush Boots", type: "Artifact — Equipment", text: "Equipped creature has haste and shroud.\nEquip {0}" }));
  assert.deepEqual(chooseAttacks(viewFor(state, 0), 0, "normal"), []);
  must(state, 0, activation(viewFor(state, 0), 0, [])!);
  resolve(state);
  assert.deepEqual(chooseAttacks(viewFor(state, 0), 0, "normal"), [{ card: body.id, target: foe }]);
});

test("an unrelated activated ability cannot suppress cast triggers and extra counters apply per placement", () => {
  const state = table();
  const grower = put(state, 0, card({ name: "Grower", type: "Creature", pt: "1/1", text: "Whenever you cast a creature spell, put a +1/+1 counter on this creature." }));
  put(state, 1, card({ name: "Defense", type: "Land", text: "{T}: Prevent all damage that would be dealt to target creature this turn." }));
  cast(state, put(state, 0, C.bear, "hand"));
  assert.equal(grower.counters["+1/+1"], 1);
  put(state, 0, card({ name: "Increase", type: "Enchantment", text: "If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead." }));
  cast(state, put(state, 0, C.elf, "hand"));
  assert.equal(grower.counters["+1/+1"], 3);
});

test("the bot takes a winning fight but skips it when the only available fight loses its own creature", () => {
  const state = table("duel", { kinds: ["bot"] });
  const s = spell(state, "Target creature you control fights target creature you don't control.");
  put(state, 0, C.elf);
  const foe = put(state, 1, C.centaur);
  assert.equal(plan(state, s), null);
  const mine = put(state, 0, C.wurm);
  must(state, 0, plan(state, s)!);
  resolve(state);
  assert.deepEqual([mine.damage, foe.damage], [3, 6]);
});

test("a toughness boost saves a creature in combat only if it can survive the damage", () => {
  for (const attacker of [C.centaur, C.wurm, C.rats]) {
    const state = table();
    const a = put(state, 0, attacker);
    const b = put(state, 1, C.bear);
    spell(state, "Target creature you control gets +2/+2 and gains hexproof until end of turn.", "{0}", "Instant", 1);
    must(state, 0, { type: "declareAttackers", attacks: [{ card: a.id, target: foe }] });
    must(state, 1, { type: "declareBlockers", blocks: [{ attacker: a.id, blocker: b.id }] });
    const response = chooseAction(viewFor(state, 1), 1, () => 0);
    assert.equal(response?.type === "cast", attacker === C.centaur);
  }
});

test("a variable counter tax uses the smallest X the opponent cannot pay", () => {
  const state = table();
  lands(state, 0, C.island, 4);
  lands(state, 1, C.forest, 1);
  const s = spell(state, "Counter target spell unless its controller pays {X}.", "{X}{U}", "Instant");
  must(state, 1, { type: "cast", card: put(state, 1, C.wurm, "hand").id, free: true });
  const action = counterspell(viewFor(state, 0), 0);
  assert.ok(action?.type === "cast" && action.card === s.id && action.x === 2);
  must(state, 0, action);
  resolve(state);
  assert.equal(state.stack.length, 0);
});

test("a split exile and return trigger releases the card exactly once", () => {
  const state = table("duel", { kinds: ["bot"] });
  const body = put(state, 1, C.bear);
  const jail = spell(state, "When this enchantment enters, exile another target nonland permanent.\nWhen this enchantment leaves the battlefield, return the exiled card to the battlefield under its owner's control.", "{0}", "Enchantment");
  cast(state, jail);
  assert.equal(body.zone, "exile");
  must(state, 0, { type: "move", cards: [jail.id], to: "graveyard" });
  assert.equal(body.zone, "battlefield");
  assert.equal(state.waiting, undefined);
  checkInvariants(state);
});

test("comma-separated exclusions never let a land count as a creature", () => {
  const state = table("duel", { kinds: ["bot"] });
  const land = put(state, 1, C.forest);
  put(state, 1, C.rats);
  const removal = spell(state, "Destroy target nonartifact, nonblack creature.");
  assert.equal(plan(state, removal), null);
  assert.equal(land.zone, "battlefield");
});

test("temporary exile ends when its source is swept away or its player leaves the game", () => {
  for (const end of ["sweep", "leave"]) {
    const state = table("ffa", { seats: 3, kinds: ["human"] });
    const victim = put(state, 1, C.wurm);
    const jail = put(state, 0, card({ name: "Jail", type: "Enchantment", text: "When this enchantment enters, exile target nonland permanent an opponent controls until this enchantment leaves the battlefield." }));
    must(state, 0, { type: "move", cards: [victim.id], to: "exile", until: jail.id });
    const other = put(state, 1, C.bear);
    if (end === "sweep") cast(state, spell(state, "Destroy all nonland permanents."));
    else {
      must(state, 0, { type: "concede" });
      must(state, 0, { type: "removeMyCards" });
    }
    // What comes back was not there when everything was destroyed.
    assert.equal(victim.zone, "battlefield", end);
    assert.equal(other.zone, end === "sweep" ? "graveyard" : "battlefield");
    checkInvariants(state);
  }
});
