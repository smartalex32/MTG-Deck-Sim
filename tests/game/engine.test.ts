import assert from "node:assert/strict";
import { test } from "node:test";
import { apply, applyInPlace, commanderReturnable, createGame, FREE_CAST_HINT, suggestedOutcome, thresholdNotices } from "../../src/game/engine.ts";
import { opponentsOf } from "../../src/game/presets.ts";
import type { Action, GameState } from "../../src/game/types.ts";
import { C, card, checkInvariants, COMMANDER_DECKS, deck, DUEL_DECKS, lands, must, put, refused, table } from "./helpers.ts";

/** Read through a function, so an earlier null check does not narrow it. */
const outcome = (state: GameState) => state.outcome;
const last = (state: GameState) => state.log[state.log.length - 1].text;
const castAndResolve = (state: GameState, action: Parameters<typeof must>[2]) => { must(state, 0, action); return must(state, 0, { type: "resolve", item: state.stack[state.stack.length - 1].id }); };

test("presets set life, thresholds, teams and seat limits", () => {
  const two = table("2hg");
  assert.deepEqual(two.players.map((p) => [p.life, p.team]), [[60, 0], [60, 0], [60, 1], [60, 1]]);
  assert.equal(two.rules.poison, 15);
  assert.equal(table("3hg").rules.poison, 20);
  assert.equal(table("duel").rules.commanderDamage, 0);
  assert.throws(() => createGame({ id: "x", preset: "pinnacle", seed: 1, organizer: 0, players: [{ name: "A", kind: "human", deck: DUEL_DECKS[0] }] }), /Pinnacle needs/);
  assert.deepEqual(opponentsOf(table("pinnacle"), 0), [2, 3]);
});

test("London mulligan: one is free in multiplayer, none in a duel", () => {
  const start = (seats: number) => createGame({ id: "m", preset: seats === 2 ? "duel" : "ffa", seed: 4, organizer: 0, players: Array.from({ length: seats }, (_, i) => ({ name: `P${i}`, kind: "human" as const, deck: DUEL_DECKS[i] })) });
  const duel = start(2);
  must(duel, 0, { type: "mulligan" });
  assert.match(refused(duel, 0, { type: "keep", bottom: [] }), /Choose a card/);
  must(duel, 0, { type: "keep", bottom: duel.players[0].hand.slice(0, 1) });
  assert.equal(duel.players[0].hand.length, 6);
  assert.equal(duel.status, "mulligan");
  const four = start(4);
  must(four, 0, { type: "mulligan" });
  must(four, 0, { type: "keep", bottom: [] });
  assert.equal(four.players[0].hand.length, 7);
  checkInvariants(duel);
});

test("only the first player of a two-player game skips the draw", () => {
  const duel = table("duel");
  assert.equal(duel.phase, "main1");
  assert.equal(duel.players[0].hand.length, 7);
  must(duel, 0, { type: "endTurn" });
  assert.equal(duel.active, 1);
  assert.equal(duel.players[1].hand.length, 8);
  assert.equal(table("ffa").players[0].hand.length, 8);
});

test("apply never changes its input", () => {
  const state = table("duel");
  const before = JSON.stringify(state);
  const land = put(state, 0, C.mountain, "hand");
  const snapshot = JSON.stringify(state);
  const result = apply(state, 0, { type: "playLand", card: land.id });
  assert.ok(result.ok);
  assert.equal(JSON.stringify(state), snapshot);
  assert.notEqual(JSON.stringify(result.state), before);
});

test("lands: soft limit, unconditional tapped entry, two-faced cards", () => {
  const state = table("duel");
  must(state, 0, { type: "playLand", card: put(state, 0, C.gate, "hand").id });
  assert.equal(state.cards[state.players[0].battlefield[0]].tapped, true);
  const shock = put(state, 0, C.shock, "hand");
  must(state, 0, { type: "playLand", card: shock.id });
  assert.match(last(state), /extra land/);
  // Untapped for 2 life, once its player says so.
  assert.equal(shock.tapped, true);
  must(state, 0, { type: "answerTrigger", id: state.waiting![0].id });
  assert.equal(shock.tapped, false);
  assert.equal(state.players[0].life, 18);
  const spellLand = put(state, 0, C.mdfc, "hand");
  must(state, 0, { type: "playLand", card: spellLand.id });
  assert.equal(spellLand.face, 1);
  assert.match(refused(state, 0, { type: "playLand", card: put(state, 0, C.bear, "hand").id }), /not a land/);
  assert.match(refused(state, 1, { type: "playLand", card: put(state, 1, C.forest, "hand").id }), /your own turn/);
});

test("casting pays, uses the stack and resolves to the right zone", () => {
  const state = table("duel");
  const bear = put(state, 0, C.bear, "hand");
  const error = refused(state, 0, { type: "cast", card: bear.id });
  assert.ok(error.includes(FREE_CAST_HINT));
  lands(state, 0, C.forest, 2);
  must(state, 0, { type: "cast", card: bear.id });
  assert.equal(bear.zone, "stack");
  assert.equal(state.players[0].battlefield.filter((id) => state.cards[id].tapped).length, 2);
  assert.match(refused(state, 0, { type: "endTurn" }), /stack/);
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(bear.zone, "battlefield");
  const bolt = put(state, 0, C.bolt, "hand");
  castAndResolve(state, { type: "cast", card: bolt.id, free: true, targets: [{ kind: "seat", seat: 1 }] });
  assert.equal(bolt.zone, "graveyard");
  assert.equal(state.resolved?.targets.length, 1);
  checkInvariants(state);
});

test("X spells, entering with counters, loyalty and auras", () => {
  const state = table("duel");
  lands(state, 0, C.forest, 5);
  const hydra = put(state, 0, C.hydra, "hand");
  castAndResolve(state, { type: "cast", card: hydra.id, x: 4 });
  assert.equal(hydra.counters["+1/+1"], 4);
  const walker = put(state, 0, C.walker, "hand");
  castAndResolve(state, { type: "cast", card: walker.id, free: true });
  assert.equal(walker.counters.Loyalty, 3);
  must(state, 0, { type: "activate", card: walker.id, text: "+1: Draw a card." });
  assert.equal(walker.counters.Loyalty, 4);
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  const aura = put(state, 0, C.pacifism, "hand");
  castAndResolve(state, { type: "cast", card: aura.id, free: true, targets: [{ kind: "card", id: hydra.id }] });
  assert.equal(aura.attachedTo, hydra.id);
  must(state, 0, { type: "move", cards: [hydra.id], to: "hand" });
  assert.equal(aura.zone, "graveyard");
  assert.deepEqual(hydra.counters, {});
  checkInvariants(state);
});

test("equipment pays its equip cost and attaches", () => {
  const state = table("duel");
  const bear = put(state, 0, C.bear);
  const blade = put(state, 0, C.greaves);
  const action: Action = { type: "activate", card: blade.id, text: "Equip {1}", targets: [{ kind: "card", id: bear.id }] };
  assert.match(refused(state, 0, action), /Not enough mana/);
  const [forest] = lands(state, 0, C.forest, 1);
  castAndResolve(state, action);
  assert.equal(forest.tapped, true);
  assert.equal(blade.attachedTo, bear.id);
  must(state, 0, { type: "move", cards: [bear.id], to: "graveyard" });
  assert.equal(blade.attachedTo, null);
  assert.equal(blade.zone, "battlefield");
});

test("commander tax grows only with casts from the command zone", () => {
  const state = table("ffa");
  const commander = state.cards[state.players[0].command[0]];
  lands(state, 0, C.mountain, 6);
  castAndResolve(state, { type: "cast", card: commander.id });
  assert.equal(commander.commanderCasts, 1);
  must(state, 0, { type: "move", cards: [commander.id], to: "graveyard" });
  assert.deepEqual(commanderReturnable(state, 0), [commander.id]);
  must(state, 0, { type: "move", cards: [commander.id], to: "command" });
  must(state, 0, { type: "untapAll" });
  must(state, 0, { type: "cast", card: commander.id });
  assert.equal(state.players[0].battlefield.filter((id) => state.cards[id].tapped).length, 6);
});

test("the stack resolves last in, first out, and holds block it", () => {
  const state = table("ffa");
  for (const spell of [C.bolt, C.divination]) must(state, 1, { type: "cast", card: put(state, 1, spell, "hand").id, free: true });
  const [first, second] = state.stack;
  assert.match(refused(state, 1, { type: "resolve", item: first.id }), /top/);
  assert.match(refused(state, 2, { type: "resolve", item: second.id }), /Bob resolves/);
  must(state, 2, { type: "respond", item: second.id, response: "hold" });
  assert.match(refused(state, 1, { type: "resolve", item: second.id }), /Cid asked to wait/);
  must(state, 2, { type: "respond", item: second.id, response: "release" });
  must(state, 1, { type: "resolve", item: second.id });
  must(state, 2, { type: "respond", item: first.id, response: "hold" });
  must(state, 0, { type: "resolve", item: first.id });
  assert.equal(state.log[state.log.length - 1].kind, "override");
});

test("copies and tokens stop existing off the battlefield", () => {
  const state = table("duel");
  const bear = put(state, 0, C.bear);
  must(state, 0, { type: "copyCard", card: bear.id, count: 2 });
  const copies = state.players[0].battlefield.filter((id) => state.cards[id].isToken);
  assert.equal(copies.length, 2);
  must(state, 0, { type: "move", cards: copies, to: "hand" });
  assert.equal(copies.some((id) => state.cards[id]), false);
  checkInvariants(state);
});

test("end of turn clears damage and pumps, untaps the next player, empties mana", () => {
  const state = table("duel");
  const bear = put(state, 0, C.bear);
  const theirs = put(state, 1, C.bear, "battlefield", { tapped: true });
  const stunned = put(state, 1, C.bear, "battlefield", { tapped: true, counters: { Stun: 1 } });
  must(state, 0, { type: "damageCard", card: bear.id, amount: 1 });
  must(state, 0, { type: "pump", card: bear.id, power: 3, toughness: 3 });
  must(state, 0, { type: "mana", color: "R", delta: 2 });
  must(state, 0, { type: "nextPhase" });
  assert.equal(state.players[0].mana.R, 0);
  must(state, 0, { type: "endTurn" });
  assert.deepEqual([bear.damage, bear.pumpP, theirs.tapped, stunned.tapped, stunned.counters.Stun], [0, 0, false, true, undefined]);
  assert.match(refused(state, 0, { type: "endTurn" }), /Bob's turn/);
});

test("turns stop at upkeep only when somebody has to choose something there", () => {
  const state = table("duel");
  must(state, 0, { type: "endTurn" });
  assert.equal(state.phase, "main1");
  const arena = put(state, 0, C.arena);
  const before = [state.players[0].hand.length, state.players[0].life];
  must(state, 1, { type: "endTurn" });
  assert.equal(state.phase, "main1");
  assert.deepEqual([state.players[0].hand.length, state.players[0].life], [before[0] + 2, before[1] - 1]);
  must(state, 0, { type: "move", cards: [arena.id], to: "exile" });
  put(state, 0, card({ name: "Study", type: "Enchantment", text: "At the beginning of your upkeep, you may draw a card." }));
  must(state, 0, { type: "endTurn" });
  must(state, 1, { type: "endTurn" });
  assert.equal(state.phase, "upkeep");
  const hand = state.players[0].hand.length;
  must(state, 0, { type: "nextPhase" });
  assert.equal(state.phase, "main1");
  must(state, 0, { type: "setPhase", phase: "upkeep" });
  must(state, 0, { type: "setPhase", phase: "main1" });
  assert.equal(state.players[0].hand.length, hand + 1);
});

test("without automatic steps the player does everything", () => {
  const state = table("duel", { rules: { autoSteps: false } });
  assert.equal(state.phase, "untap");
  must(state, 0, { type: "setPhase", phase: "main1" });
  assert.equal(state.players[0].hand.length, 7);
  must(state, 0, { type: "cast", card: put(state, 0, C.wurm, "hand").id });
  assert.equal(state.stack.length, 1);
});

test("scry, surveil and search move exactly the seen cards", () => {
  const state = table("duel");
  must(state, 0, { type: "lookTop", count: 3 });
  const [a, b, c] = state.players[0].library;
  assert.match(refused(state, 0, { type: "arrange", top: [a, b], bottom: [], graveyard: [], hand: [] }), /every card/);
  assert.match(refused(state, 0, { type: "arrange", top: [a, a, b], bottom: [], graveyard: [], hand: [] }), /not valid|every card/);
  must(state, 0, { type: "arrange", top: [b], bottom: [a], graveyard: [c], hand: [] });
  assert.equal(state.cards[c].zone, "graveyard");
  assert.equal(state.players[0].library.includes(a), false, "ids change");
  must(state, 0, { type: "search", open: true });
  const found = state.players[0].library[20];
  must(state, 0, { type: "move", cards: [found], to: "battlefield", tapped: true });
  must(state, 0, { type: "shuffle" });
  assert.equal(state.searching, null);
  assert.match(refused(state, 0, { type: "move", cards: [state.players[0].library[0]], to: "hand" }), /hidden/);
  checkInvariants(state);
});

test("giant teams share turn, life, poison and commander damage", () => {
  const state = table("2hg");
  must(state, 1, { type: "life", seat: 0, delta: -5 });
  assert.deepEqual(state.players.map((p) => p.life), [55, 55, 60, 60]);
  must(state, 0, { type: "poison", seat: 2, delta: 15 });
  assert.equal(state.players[3].poison, 15);
  assert.deepEqual(thresholdNotices(state).map((n) => [n.seat, n.kind, n.level]), [[2, "poison", "lost"]]);
  const key = `0:${COMMANDER_DECKS[0].commanders[0].card.name}`;
  must(state, 0, { type: "commanderDamage", seat: 3, key, delta: 15 });
  assert.equal(state.players[2].commanderDamage[key], 15);
  must(state, 1, { type: "endTurn" });
  assert.equal(state.active, 2);
  assert.equal(state.players.every((p) => !p.eliminated), true);
});

test("a teammate can be out while the team plays on", () => {
  const state = table("2hg");
  must(state, 0, { type: "concede" });
  must(state, 0, { type: "removeMyCards" });
  assert.equal(state.status, "playing");
  assert.equal(state.active, 1);
  must(state, 1, { type: "endTurn" });
  must(state, 2, { type: "endTurn" });
  assert.equal(state.active, 1);
  for (const seat of [2, 3]) { must(state, seat, { type: "concede" }); must(state, seat, { type: "removeMyCards" }); }
  assert.deepEqual(state.outcome?.seats, [0, 1]);
});

test("removing cards keeps other people's cards and releases control", () => {
  const state = table("ffa");
  const lent = put(state, 1, C.bear);
  const stolen = put(state, 2, C.angel);
  must(state, 0, { type: "giveControl", card: lent.id, to: 0 });
  must(state, 0, { type: "giveControl", card: stolen.id, to: 1 });
  const aura = put(state, 1, C.pacifism, "battlefield", { attachedTo: stolen.id });
  must(state, 1, { type: "concede" });
  assert.match(refused(state, 1, { type: "draw", count: 1 }), /Remove your cards/);
  must(state, 1, { type: "removeMyCards" });
  assert.equal(state.cards[lent.id], undefined);
  assert.equal(state.cards[aura.id], undefined);
  assert.equal(stolen.controller, 2);
  assert.equal(Object.values(state.cards).some((c) => c.owner === 1), false);
  assert.match(refused(state, 1, { type: "chat", text: "hi" }), /watching/);
  checkInvariants(state);
});

test("pinnacle: win when both original opponents are out, together is a draw, reopen undoes it", () => {
  const out = (state: GameState, seat: number) => { must(state, seat, { type: "concede" }); must(state, seat, { type: "removeMyCards" }); };
  const state = table("pinnacle");
  out(state, 2);
  assert.equal(outcome(state), null);
  out(state, 3);
  assert.deepEqual(outcome(state)?.seats, [0]);
  assert.match(refused(state, 0, { type: "draw", count: 1 }), /over/);
  must(state, 0, { type: "reopen" });
  assert.equal(state.status, "playing");
  const tie = table("pinnacle");
  // 0 needs 2 and 3; 4 needs 1 and 2.
  for (const seat of [1, 3, 2]) must(tie, seat, { type: "concede" });
  assert.equal(suggestedOutcome(tie)?.kind, "draw");
  for (const seat of [1, 2]) must(tie, seat, { type: "removeMyCards" });
  assert.equal(outcome(tie), null);
  must(tie, 3, { type: "removeMyCards" });
  assert.deepEqual([outcome(tie)?.kind, outcome(tie)?.seats], ["draw", [0, 4]]);
});

test("thresholds are announced but never eliminate", () => {
  const state = table("duel", { decks: [deck("Tiny", [[C.island, 7]]), DUEL_DECKS[1]] });
  must(state, 0, { type: "draw", count: 1 });
  must(state, 0, { type: "life", seat: 0, delta: -25 });
  assert.deepEqual(thresholdNotices(state).map((n) => n.kind), ["life", "library"]);
  assert.equal(state.players[0].eliminated, false);
  assert.ok(state.log.some((l) => l.kind === "notice" && /empty library/.test(l.text)));
});

test("moving a host and its aura token together keeps zones sound", () => {
  const state = table("duel");
  const bear = put(state, 0, C.bear);
  const role = put(state, 0, card({ name: "Cursed Role", type: "Token Enchantment — Aura Role", text: "Enchant creature" }), "battlefield", { isToken: true, attachedTo: bear.id });
  must(state, 0, { type: "move", cards: [bear.id, role.id], to: "exile" });
  checkInvariants(state);
  assert.equal(state.players[0].exile.length, 1);
});

test("flashback, adventure and transform", () => {
  const state = table("duel");
  const flash = put(state, 0, card({ name: "Think Twice", cost: "{1}{U}", type: "Instant", text: "Draw a card.\nFlashback {2}{U}" }), "graveyard");
  lands(state, 0, C.island, 3);
  castAndResolve(state, { type: "cast", card: flash.id });
  assert.equal(flash.zone, "exile");
  const adventurer = put(state, 0, card({ name: "Bonecrusher", cost: "{2}{R}", type: "Creature — Giant", pt: "4/3", layout: "adventure", back: { name: "Stomp", cost: "{1}{R}", type: "Instant — Adventure", text: "Stomp deals 2 damage to any target." } }), "hand");
  castAndResolve(state, { type: "cast", card: adventurer.id, face: 1, free: true });
  assert.equal(adventurer.zone, "exile");
  castAndResolve(state, { type: "cast", card: adventurer.id, free: true });
  assert.equal(adventurer.zone, "battlefield");
  const flipper = put(state, 0, card({ name: "Village", cost: "{G}", type: "Creature — Human", pt: "1/1", layout: "transform", back: { name: "Planes Back", type: "Planeswalker — X", loyalty: "4" } }));
  assert.match(refused(state, 0, { type: "cast", card: put(state, 0, card({ name: "Village", cost: "{G}", type: "Creature", pt: "1/1", layout: "transform", back: { name: "Back", type: "Creature", pt: "3/3" } }), "hand").id, face: 1 }), /cannot be cast/);
  must(state, 0, { type: "flip", card: flipper.id });
  assert.equal(flipper.counters.Loyalty, 4);
});

test("refused actions leave the state untouched", () => {
  const state = table("ffa");
  const bear = put(state, 1, C.bear);
  const before = JSON.stringify(state);
  for (const action of [{ type: "tap", cards: [bear.id, "nope"], tapped: true }, { type: "attach", card: bear.id, to: bear.id }, { type: "cast", card: state.players[0].hand[0], targets: [{ kind: "card", id: "gone" }] }]) applyInPlace(state, 0, action as never);
  assert.equal(JSON.stringify(state), before);
});
