// What the engine reads and does by itself: triggers, Sagas, rounds and effects nobody has to decide on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { playBotStep } from "../../src/game/bot.ts";
import { suggestedActions } from "../../src/game/effects.ts";
import { applyInPlace, finishedSagas } from "../../src/game/engine.ts";
import { createSession, parseSaved } from "../../src/game/session.ts";
import { hasKeyword, triggers } from "../../src/game/text.ts";
import type { Action, GameState, Seat, TargetRef } from "../../src/game/types.ts";
import { viewFor } from "../../src/game/view.ts";
import type { CardData } from "../../src/cards/types.ts";
import { C, card, checkInvariants, lands, must, put, refused, table } from "./helpers.ts";

const half = () => 0.5;
const at = (id: string): TargetRef => ({ kind: "card", id });
const who = (seat: Seat): TargetRef => ({ kind: "seat", seat });
const spell = (text: string, type = "Sorcery") => card({ name: "Some Spell", cost: "{1}", type, text });

/** Casts and resolves, and returns whether the table did it all. */
function resolve(state: GameState, data: CardData, targets: TargetRef[] = [], between = () => {}, x = 0): boolean {
  must(state, 0, { type: "cast", card: put(state, 0, data, "hand").id, free: true, targets, x });
  between();
  must(state, 0, { type: "resolve", item: state.stack.at(-1)!.id });
  return state.resolved?.applied === true;
}
const turnOf = (state: GameState, seat: Seat) => { do must(state, state.active, { type: "endTurn" }); while (state.active !== seat); };

test("attacks or blocks: both set it off, choices included", () => {
  const state = table("duel");
  const text = "Vigilance\nWhenever this creature attacks or blocks, choose one —\n• Draw a card.\n• You gain 3 life.\nWard {2}";
  const beast = put(state, 1, card({ name: "Beast", type: "Creature — Beast", text, pt: "6/6" }));
  const bear = put(state, 0, C.bear);
  must(state, 0, { type: "declareAttackers", attacks: [{ card: bear.id, target: { kind: "seat", seat: 1 } }] });
  assert.deepEqual(triggers(state, "block"), []);
  must(state, 1, { type: "declareBlockers", blocks: [{ blocker: beast.id, attacker: bear.id }] });
  const [found] = triggers(state, "block", beast.id);
  assert.equal(found.text, "Whenever this creature attacks or blocks, choose one —\n• Draw a card.\n• You gain 3 life.");
  assert.deepEqual(suggestedActions(state.defs[beast.defId], "block", { seat: 1, table: state, text: found.text }).map((chip) => chip.label), ["Draw 1", "Gain 3 life"]);
  assert.deepEqual(triggers(state, "attack", bear.id), []);
  beast.attacking = { kind: "seat", seat: 0 };
  assert.equal(triggers(state, "attack", beast.id).length, 1);
});

test("a bot takes its block trigger before damage", () => {
  const state = table("duel", { kinds: ["human", "bot"] });
  put(state, 1, card({ name: "Watcher", type: "Creature — Beast", text: "Whenever this creature attacks or blocks, you gain 3 life.", pt: "6/6" }));
  must(state, 0, { type: "declareAttackers", attacks: [{ card: put(state, 0, C.goblin).id, target: { kind: "seat", seat: 1 } }] });
  for (let i = 0; i < 10 && playBotStep(state, applyInPlace, half); i++);
  assert.equal(state.players[1].life, 23);
  assert.equal(state.stack.length, 0);
});

test("cast triggers look at where the spell came from", () => {
  const state = table("duel");
  const mk = (text: string) => put(state, 0, card({ name: `Watch ${text.length}`, type: "Enchantment", text })).id;
  const grave = mk("Whenever a player casts a spell from a graveyard, draw a card.");
  const exile = mk("Whenever you cast a spell from exile, draw a card.");
  const elsewhere = mk("Whenever you cast a spell from anywhere other than your hand, draw a card.");
  const any = mk("Whenever you cast a spell, draw a card.");
  const big = mk("Whenever you cast a spell with mana value 5 or greater, draw a card.");
  const from = (zone: "hand" | "graveyard" | "exile", data = C.bear) => {
    must(state, 0, { type: "cast", card: put(state, 0, data, zone).id, free: true });
    const ids = triggers(state, "cast").map((t) => t.cardId);
    must(state, 0, { type: "resolve", item: state.stack[0].id });
    return ids;
  };
  assert.deepEqual(from("hand"), [any]);
  assert.deepEqual(from("graveyard"), [grave, elsewhere, any]);
  assert.deepEqual(from("exile"), [exile, elsewhere, any]);
  assert.deepEqual(from("hand", C.wurm), [any, big]);
});

test("that player is whose step it is, or who cast the spell", () => {
  const state = table("ffa");
  const vortex = put(state, 0, card({ name: "Vortex", type: "Enchantment", text: "At the beginning of each player's upkeep, Vortex deals 2 damage to that player." }));
  const eidolon = put(state, 0, card({ name: "Eidolon", type: "Enchantment Creature — Spirit", pt: "2/2", text: "Whenever a player casts a spell with mana value 3 or less, that player loses 3 life and you gain 1 life." }));
  const chips = (moment: "upkeep" | "cast", id: string) => {
    const [found] = triggers(state, moment).filter((t) => t.cardId === id);
    return suggestedActions(state.defs[state.cards[id].defId], moment, { seat: 0, table: state, text: found.text, player: found.player });
  };
  const { life } = state.players[1];
  must(state, 0, { type: "setPhase", phase: "end" });
  Object.assign(state, { active: 1, phase: "upkeep" });
  assert.deepEqual(chips("upkeep", vortex.id), [{ label: "2 damage to Bob", actions: [{ type: "life", seat: 1, delta: -2 }], needs: null }]);
  Object.assign(state, { active: 0, phase: "end" });
  // Nobody has to choose anything about it, so it happens as the turn begins, and once.
  must(state, 0, { type: "endTurn" });
  assert.deepEqual([state.active, state.phase, state.players[1].life], [1, "main1", life - 2]);
  must(state, 1, { type: "setPhase", phase: "upkeep" });
  assert.equal(state.players[1].life, life - 2);
  must(state, 2, { type: "cast", card: put(state, 2, C.bolt, "hand").id, free: true });
  assert.deepEqual(chips("cast", eidolon.id).map((chip) => [chip.label, chip.actions]), [["Cid: lose 3 life", [{ type: "life", seat: 2, delta: -3 }]], ["Gain 1 life", [{ type: "life", seat: 0, delta: 1 }]]]);
  // Without a trigger it is the target, and unknown means asking.
  const hex = spell("Target player draws a card. That player loses 2 life.");
  assert.deepEqual(suggestedActions(hex, "resolve", { seat: 0, table: state, targets: [who(3)] })[1].actions, [{ type: "life", seat: 3, delta: -2 }]);
  assert.equal(suggestedActions(hex, "resolve", { seat: 0, table: state })[1].needs, "player");
});

test("a bot's trigger reaches that player on their own turn", () => {
  const state = table("ffa", { kinds: ["human", "bot", "human", "human"] });
  put(state, 1, card({ name: "Vortex", type: "Enchantment", text: "At the beginning of each player's upkeep, choose one —\n• Vortex deals 2 damage to that player.\n• You lose 9 life." }));
  turnOf(state, 0);
  const { life } = state.players[0];
  for (let i = 0; i < 10 && playBotStep(state, applyInPlace, half); i++);
  assert.deepEqual([state.players[0].life, state.active, state.phase], [life - 2, 0, "upkeep"]);
});

const SAGA = card({ name: "Old Tale", type: "Enchantment — Saga", text: "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI, II — You gain 1 life.\nIII — Draw a card." });
const KUMANO = card({
  name: "Kumano Faces Kakkazan", cost: "{R}", type: "Enchantment — Saga", layout: "transform",
  text: "(As this Saga enters and after your draw step, add a lore counter.)\nI — Kumano Faces Kakkazan deals 1 damage to each opponent and each planeswalker they control.\nII — When you next cast a creature spell this turn, that creature enters with an additional +1/+1 counter on it.\nIII — Exile this Saga, then return it to the battlefield transformed under your control.",
  back: { name: "Etching of Kumano", type: "Enchantment Creature — Human Shaman", text: "Haste", pt: "2/2" },
});

test("a Saga stops at its last chapter and is done once that has resolved", () => {
  const state = table("duel");
  resolve(state, SAGA);
  const id = state.players[0].battlefield[0];
  const chapter = () => triggers(state, "chapter", id).map((t) => t.effect);
  assert.deepEqual([chapter(), finishedSagas(state, 0)], [["you gain 1 life."], []]);
  turnOf(state, 0);
  assert.deepEqual([chapter(), finishedSagas(state, 0)], [["you gain 1 life."], []]);
  turnOf(state, 0);
  assert.deepEqual([chapter(), finishedSagas(state, 0)], [["draw a card."], [id]]);
  must(state, 0, { type: "activate", card: id, text: triggers(state, "chapter", id)[0].text, free: true });
  assert.deepEqual(finishedSagas(state, 0), [], "its chapter is still on the stack");
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(state.resolved?.applied, true);
  turnOf(state, 0);
  assert.equal(state.cards[id].counters.Lore, 3);
  assert.deepEqual(finishedSagas(state, 0), [id]);
});

test("a Saga that transforms comes back as its other side, without lore", () => {
  const state = table("duel");
  const saga = put(state, 0, KUMANO, "battlefield", { counters: { Lore: 3 } });
  assert.deepEqual(triggers(state, "cast"), []);
  const [last] = triggers(state, "chapter");
  assert.match(last.text, /^III — Exile this Saga/);
  const [chip] = suggestedActions(KUMANO, "chapter", { seat: 0, table: state, cardId: saga.id, text: last.text });
  assert.equal(chip.label, "Transform");
  for (const action of chip.actions) must(state, 0, action);
  const back = state.cards[state.players[0].battlefield[0]];
  assert.deepEqual([back.face, back.counters, hasKeyword(state, back, "haste"), finishedSagas(state, 0)], [1, {}, true, []]);
  assert.match(refused(state, 0, { type: "move", cards: [put(state, 0, C.bear, "hand").id], to: "battlefield", face: 1 }), /no such side/);
});

test("naming a side never tells what someone's face-down card is", () => {
  const state = table("duel");
  must(state, 1, { type: "move", cards: [put(state, 1, C.mdfc, "hand").id], to: "exile", faceDown: true });
  const [id] = state.players[1].exile;
  assert.match(refused(state, 0, { type: "move", cards: [id], to: "battlefield", face: 1 }), /cannot see/);
});

test("bots read their Sagas and give them up", () => {
  const state = table("duel", { kinds: ["bot", "human"] });
  state.players[0].hand = [];
  const saga = put(state, 0, SAGA, "battlefield", { counters: { Lore: 1 } });
  const { life } = state.players[0];
  const run = () => { for (let i = 0; i < 60 && state.active === 0 && playBotStep(state, applyInPlace, half); i++); };
  for (let turn = 0; turn < 3; turn++) { run(); if (state.active === 1) must(state, 1, { type: "endTurn" }); }
  assert.deepEqual([state.players[0].life, saga.zone], [life + 2, "graveyard"]);
  const other = table("duel", { kinds: ["bot", "human"] });
  other.players[0].hand = [];
  put(other, 0, KUMANO, "battlefield", { counters: { Lore: 3 } });
  for (let i = 0; i < 10 && other.active === 0; i++) playBotStep(other, applyInPlace, half);
  assert.equal(other.cards[other.players[0].battlefield[0]].face, 1);
});

test("rounds go on counting when players leave", () => {
  const state = table("ffa");
  assert.deepEqual([state.round, state.first], [1, 0]);
  turnOf(state, 3);
  assert.equal(state.round, 1);
  must(state, 0, { type: "concede" });
  must(state, 3, { type: "endTurn" });
  assert.deepEqual([state.active, state.round], [1, 2]);
  must(state, 1, { type: "concede" }); // the turn passes to the next player, in the same round
  assert.deepEqual([state.active, state.round], [2, 2]);
  turnOf(state, 3);
  assert.equal(state.round, 2);
  must(state, 3, { type: "endTurn" });
  assert.equal(state.round, 3);
  assert.equal(viewFor(state, null).round, 3);

  const teams = table("2hg");
  must(teams, 0, { type: "endTurn" });
  must(teams, 0, { type: "concede" });
  assert.equal(teams.round, 1);
  must(teams, 2, { type: "endTurn" });
  assert.deepEqual([teams.active, teams.round], [1, 2]);

  const old = table("ffa");
  delete old.round;
  delete old.first;
  const session = createSession(parseSaved(JSON.stringify(old))!);
  assert.ok(session.dispatch(0, { type: "endTurn" }).ok);
  assert.equal(session.state.round, undefined);
});

test("one clear effect happens as the spell resolves", () => {
  const state = table("duel");
  const wurm = put(state, 1, C.wurm);
  assert.ok(resolve(state, C.bolt, [at(wurm.id)]));
  assert.equal(wurm.damage, 3);
  assert.ok(resolve(state, C.bolt, [who(1)]));
  assert.equal(state.players[1].life, 17);
  assert.ok(resolve(state, C.fireball, [who(1)], undefined, 4));
  assert.equal(state.players[1].life, 13);
  assert.ok(resolve(state, C.doomBlade, [at(wurm.id)]));
  assert.equal(wurm.zone, "graveyard");
  const hand = state.players[0].hand.length;
  assert.ok(resolve(state, C.divination));
  assert.equal(state.players[0].hand.length, hand + 2);
  assert.ok(resolve(state, C.sage));
  assert.equal(state.players[0].hand.length, hand + 3);
  assert.ok(resolve(state, C.fodder));
  assert.ok(state.log.some((entry) => /creates 2 Goblin tokens/.test(entry.text)));
  must(state, 1, { type: "cast", card: put(state, 1, C.angel, "hand").id, free: true });
  const target = state.stack[0];
  assert.ok(resolve(state, C.counterspell, [{ kind: "stack", id: target.id }]));
  assert.deepEqual([state.stack.length, state.cards[target.cardId!].zone], [0, "graveyard"]);
  must(state, 0, { type: "playLand", card: put(state, 0, card({ name: "Cove", type: "Land", text: "This land enters tapped.\nWhen this land enters, you gain 1 life.\n{T}: Add {W} or {U}." }), "hand").id });
  assert.equal(state.players[0].life, 21);
  const walker = put(state, 0, C.walker, "battlefield", { counters: { Loyalty: 3 } });
  must(state, 0, { type: "activate", card: walker.id, text: "+1: Draw a card." });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.equal(state.players[0].hand.length, hand + 4);
  checkInvariants(state);
});

test("anything a player has to judge stays with the player", () => {
  const manual = (data: CardData, targets: (state: GameState) => TargetRef[] = () => [], setup: (state: GameState) => void = () => {}, between: (state: GameState) => void = () => {}) => {
    const state = table("duel");
    setup(state);
    const seats = () => JSON.stringify(state.players.map(({ life, hand, battlefield }) => [life, hand.length, battlefield.length]));
    const chosen = targets(state);
    let before = "";
    const applied = resolve(state, data, chosen, () => { between(state); before = seats(); });
    if (data.faces[0].typeLine !== "Creature") assert.equal(seats(), before, data.faces[0].oracleText);
    assert.equal(applied, false, data.faces[0].oracleText);
  };
  for (const text of [
    "You may draw a card.", "Draw two cards, then discard a card.", "Scry 2.", "Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.", "Proliferate.",
    "Choose one —\n• Draw a card.\n• You gain 3 life.", "Draw a card. If a creature died this turn, you gain 2 life.", "Take an extra turn after this one if a creature died this turn.",
    "Kicker {2}\nDraw a card.", "Draw a card.\nStorm", "Create a 1/1 white Spirit creature token with \"When this token dies, draw a card.\"",
    "Some Spell deals 3 damage to any target.", // no target was chosen
  ]) manual(spell(text));
  const bear = (state: GameState) => [at(put(state, 1, C.bear).id)];
  manual(spell("Target creature gets +2/+2 and gains your choice of flying or trample until end of turn."), bear);
  manual(spell("Tap target creature. It gets +1/+1 until end of turn."), bear);
  manual(spell("Destroy target artifact and target creature."), (state) => [...bear(state), at(put(state, 1, C.solRing).id)]);
  manual(C.doomBlade, (state) => [at(put(state, 1, C.rats).id)]); // black: not a legal target
  manual(C.doomBlade, bear, undefined, (state) => must(state, 1, { type: "move", cards: [state.players[1].battlefield[0]], to: "hand" }));
  manual(C.doomBlade, bear, undefined, (state) => must(state, 1, { type: "counters", card: state.players[1].battlefield[0], name: "Hexproof", delta: 1 }));
  manual(C.doomBlade, (state) => [at(put(state, 1, card({ name: "God", type: "Creature — God", text: "Indestructible", pt: "5/5" })).id)]);
  manual(C.doomBlade, bear, (state) => put(state, 1, card({ name: "Rest", type: "Enchantment", text: "If a card would be put into a graveyard from anywhere, exile it instead." })));
  manual(C.divination, undefined, (state) => { state.rules.autoSteps = false; });
  manual(spell("This creature enters with a hat.\nWhen this creature enters, destroy target creature.", "Creature"));
});

test("destroying everything spares what is indestructible", () => {
  const state = table("duel");
  const bear = put(state, 1, C.bear);
  const god = put(state, 1, card({ name: "God", type: "Creature — God", text: "Indestructible", pt: "5/5" }));
  assert.ok(resolve(state, C.wrath));
  assert.deepEqual([bear.zone, god.zone], ["graveyard", "battlefield"]);
});

test("what happens by itself still asks other people, and one undo takes it back", () => {
  const session = createSession(table("duel", { rules: { consent: "ask" } }));
  const go = (seat: Seat, action: Action) => { const result = session.dispatch(seat, action); assert.ok(result.ok, JSON.stringify(result)); };
  const bolt = put(session.state, 0, C.bolt, "hand").id;
  go(0, { type: "cast", card: bolt, free: true, targets: [who(1)] });
  go(0, { type: "resolve", item: session.state.stack[0].id });
  assert.deepEqual([session.state.players[1].life, session.state.requests.length], [20, 1]);
  go(1, { type: "answer", request: session.state.requests[0].id, accept: true });
  assert.equal(session.state.players[1].life, 17);

  const draw = put(session.state, 0, C.divination, "hand").id;
  go(0, { type: "cast", card: draw, free: true });
  const hand = session.state.players[0].hand.length;
  go(0, { type: "resolve", item: session.state.stack[0].id });
  assert.equal(session.state.players[0].hand.length, hand + 2);
  assert.ok(session.undo(0).ok);
  assert.deepEqual([session.state.players[0].hand.length, session.state.stack.length], [hand, 1]);
});

test("cards drawn by a resolving spell stay secret", () => {
  const state = table("duel");
  resolve(state, C.divination);
  const drawn = state.players[0].hand.slice(-2);
  for (const viewer of [1, null]) {
    const view = viewFor(state, viewer);
    assert.ok(drawn.every((id) => !(id in view.cards) && !JSON.stringify(view).includes(id)));
  }
});

test("a player away or overruled resolves by hand, and a bot in their seat does not do it twice", () => {
  const state = table("duel");
  must(state, 0, { type: "endTurn" });
  must(state, 1, { type: "cast", card: put(state, 1, C.divination, "hand").id, free: true });
  state.players[1].connected = false;
  const hand = state.players[1].hand.length;
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  assert.deepEqual([state.players[1].hand.length, state.resolved?.applied], [hand, undefined]);

  const seat = table("duel");
  lands(seat, 0, C.island, 3);
  must(seat, 0, { type: "cast", card: put(seat, 0, C.divination, "hand").id });
  const before = seat.players[0].hand.length;
  for (let i = 0; i < 3; i++) playBotStep(seat, (state, who, action) => (action.type === "resolve" || action.type === "draw" ? applyInPlace(state, who, action) : { ok: false, error: "" }), half, { seats: [0] });
  assert.equal(seat.players[0].hand.length, before + 2);
});
