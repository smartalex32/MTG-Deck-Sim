// Defects an outside review reproduced: secrets, eliminated players, undo and outcomes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseAction } from "../../src/game/bot.ts";
import { losingSeats, thresholdNotices } from "../../src/game/engine.ts";
import { createSession } from "../../src/game/session.ts";
import { safeImage } from "../../src/game/state.ts";
import type { GameState, Seat } from "../../src/game/types.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, checkInvariants, deck, must, put, refused, table } from "./helpers.ts";

const ask = (preset: "duel" | "ffa" | "pinnacle" = "ffa") => table(preset, { rules: { consent: "ask" } });

function hide(state: GameState, seat: Seat, data = C.morph, to: "battlefield" | "exile" = "battlefield"): string {
  must(state, seat, { type: "move", cards: [put(state, seat, data, "hand").id], to, faceDown: true });
  return state.players[seat][to].at(-1)!;
}

test("a refusal never tells what someone's face-down card is", () => {
  for (const data of [C.morph, C.forest, C.mdfc]) {
    const state = ask();
    const secret = hide(state, 1, data, "exile");
    const errors = (["cast", "playLand", "activate"] as const).map((type) => refused(state, 2, { type, card: secret, text: "{9}: Win." }));
    assert.deepEqual(new Set(errors), new Set(["You cannot see what that card is"]));
    assert.equal(refused(state, 2, { type: "flip", card: secret, face: 1 }), "You cannot see what that card is");
    assert.equal(state.requests.length, 0);
  }
  const state = ask();
  const own = hide(state, 1, C.morph, "exile");
  must(state, 1, { type: "cast", card: own, free: true });
});

test("cards of a player who is out can only be cleared away", () => {
  const state = ask();
  const secret = hide(state, 1);
  const bear = put(state, 1, C.bear);
  const grave = put(state, 1, C.angel, "graveyard");
  const lent = put(state, 1, C.wurm, "battlefield", { owner: 2 });
  must(state, 1, { type: "concede" });
  for (const action of [
    { type: "giveControl", card: secret, to: 2 }, { type: "flip", card: secret }, { type: "move", cards: [secret], to: "graveyard" }, { type: "giveControl", card: bear.id, to: 2 },
    { type: "tap", cards: [bear.id], tapped: true }, { type: "move", cards: [grave.id], to: "battlefield" },
  ]) assert.match(refused(state, 2, action), /is out of the game/, action.type);
  assert.equal(viewFor(state, 2).cards[secret].defId, null);
  must(state, 2, { type: "giveControl", card: lent.id, to: 2 });
  must(state, 2, { type: "move", cards: [bear.id], to: "graveyard" });
});

test("a borrowed face-down card never goes to a third player", () => {
  const state = ask();
  const secret = hide(state, 1);
  must(state, 1, { type: "giveControl", card: secret, to: 2 });
  must(state, 1, { type: "concede" });
  must(state, 2, { type: "concede" });
  must(state, 2, { type: "removeMyCards" });
  for (const seat of [0, 3, null]) assert.equal(viewFor(state, seat).cards[secret].defId, null);
  must(state, 1, { type: "removeMyCards" });
  checkInvariants(state);
});

test("the organizer corrects what is public for someone away, and reveals nothing", () => {
  const state = ask();
  const secret = hide(state, 1);
  state.players[1].connected = false;
  must(state, 0, { type: "tap", cards: [secret], tapped: true });
  for (const action of [
    { type: "flip", card: secret, faceDown: false }, { type: "giveControl", card: secret, to: 0 }, { type: "move", cards: [secret], to: "graveyard" }, { type: "move", cards: [secret], to: "battlefield", controller: 0 },
    { type: "mill", count: 1, seat: 1 },
  ]) assert.match(refused(state, 0, action), /hidden/, action.type);
  // Nor by allowing someone else's request in their name.
  must(state, 2, { type: "giveControl", card: secret, to: 2 });
  assert.match(refused(state, 0, { type: "answer", request: state.requests[0].id, accept: true }), /hidden/);
  must(state, 0, { type: "answer", request: state.requests[0].id, accept: false });
  must(state, 0, { type: "move", cards: [secret], to: "hand" });
  assert.equal(JSON.stringify([viewFor(state, 0), viewFor(state, null)]).includes("Secret Morph"), false);
});

test("a face-down spell stays unknown when its player is taken out", () => {
  const state = ask();
  must(state, 1, { type: "cast", card: put(state, 1, C.morph, "hand").id, faceDown: true, free: true });
  state.players[1].connected = false;
  assert.match(refused(state, 0, { type: "counterItem", item: state.stack[0].id }), /hidden/);
  must(state, 0, { type: "eliminate", seat: 1, reason: "left" });
  assert.equal(JSON.stringify([viewFor(state, 0), viewFor(state, null)]).includes("Secret Morph"), false);
});

test("undo is for players still in; the organizer can take back a concession", () => {
  const session = createSession(ask());
  must(session.state, 0, { type: "endTurn" });
  session.dispatch(1, { type: "concede" }); // on their turn, so the next player draws
  session.dispatch(1, { type: "removeMyCards" });
  assert.equal(session.canUndo(1), false);
  assert.match((session.undo(1) as { error: string }).error, /out of the game/);
  assert.equal(session.canUndo(2), false);
  assert.ok(session.undo(0).ok && session.undo(0).ok);
  assert.deepEqual([session.state.players[1].eliminated, session.state.active], [false, 1]);
  assert.ok(session.state.players[1].hand.length > 0);

  const own = createSession(ask("duel"));
  own.dispatch(0, { type: "concede" });
  assert.ok(own.undo(0).ok, "an organizer who conceded by mistake too");
});

test("showing a card to every other player is not showing it to the public", () => {
  const state = ask("duel");
  const id = state.players[0].library[0];
  must(state, 0, { type: "lookTop", count: 1 });
  must(state, 0, { type: "reveal", cards: [id], to: [1] });
  assert.ok(viewFor(state, 1).cards[id]);
  assert.equal(viewFor(state, null).cards[id], undefined);
  must(state, 0, { type: "reveal", cards: [id], to: "all" });
  assert.ok(viewFor(state, null).cards[id]);
});

test("searching does not teach the order of the library", () => {
  const cards = Array.from({ length: 40 }, (_, i) => [card({ name: `Card ${i}`, type: "Creature", pt: "1/1" }), 1] as const);
  const state = table("duel", { decks: [deck("Singles", cards), deck("Other", cards)] });
  must(state, 0, { type: "search", open: true });
  const view = viewFor(state, 0);
  const order = state.players[0].library;
  assert.notDeepEqual(Object.keys(view.cards).filter((id) => order.includes(id)), order);
  const defs = order.map((id) => state.cards[id].defId);
  assert.notDeepEqual(Object.keys(view.defs).filter((id) => defs.includes(id)), defs);
  must(state, 0, { type: "reveal", cards: order.slice(0, 20), to: [1] });
  const shown = order.slice(0, 20);
  assert.notDeepEqual(Object.keys(viewFor(state, 1).cards).filter((id) => shown.includes(id)), shown);
});

test("a forged card stays in the deck it came with", () => {
  const forged = deck("Forged", [[{ ...C.bear, id: C.angel.id }, 20]]);
  const state = table("duel", { decks: [forged, deck("Real", [[C.angel, 20]])] });
  const names = [0, 1].map((seat) => new Set([...state.players[seat].hand, ...state.players[seat].library].map((id) => state.defs[state.cards[id].defId].name)));
  assert.deepEqual(names, [new Set(["Grizzly Bears"]), new Set(["Serra Angel"])]);
  // Nor do its ids tell whether another deck holds the card it copies.
  const ids = (other: typeof C.angel) => Object.keys(viewFor(table("duel", { decks: [deck("Real", [[other, 20]]), forged] }), 1).defs);
  assert.deepEqual(ids(C.angel), ids(C.wurm));
});

test("pictures load from the card host and nowhere else", () => {
  const good = "https://cards.scryfall.io/normal/front/a/b/ab.jpg?1562404626";
  assert.equal(safeImage(good), good);
  for (const bad of [
    "https:\n//example.org/x", "/\n/example.org/x", "\thttps://cards.scryfall.io/x", "http://cards.scryfall.io/x", "https://cards.scryfall.io.example.org/x", "https://cards.scryfall.io@example.org/x",
    "https://evil.scryfall.io/x", "https://cards.scryfall.io:8443/x", "javascript:alert(1)", "//example.org/x", "/api/x", "", 4, null,
  ]) assert.equal(safeImage(bad), "", String(bad));
});

test("a hold ends when its player leaves the game", () => {
  const state = table("ffa", { kinds: ["bot", "human", "human", "human"] });
  const spell = put(state, 0, C.bolt, "hand");
  must(state, 0, { type: "cast", card: spell.id, free: true, targets: [{ kind: "seat", seat: 2 }] });
  const item = state.stack[0].id;
  must(state, 1, { type: "respond", item, response: "hold" });
  must(state, 3, { type: "respond", item, response: "ok" });
  assert.equal(chooseAction(viewFor(state, 0), 0, () => 0.5), null);
  must(state, 1, { type: "concede" });
  must(state, 3, { type: "concede" });
  assert.deepEqual([state.stack[0].holds, state.stack[0].oks], [[], []]);
  assert.deepEqual(chooseAction(viewFor(state, 0), 0, () => 0.5), { type: "resolve", item });
});

test("an empty library is one player's loss, shared totals are the team's", () => {
  const state = table("2hg");
  state.players[0].drewEmpty = true;
  must(state, 0, { type: "life", seat: 0, delta: -60 });
  assert.deepEqual(Object.fromEntries(thresholdNotices(state).map((notice) => [notice.kind, losingSeats(state, notice)])), { life: [0, 1], library: [0] });
});

test("pinnacle: whoever qualifies first has won, later concessions change nothing", () => {
  const state = table("pinnacle");
  // 0 needs 2 and 3; 4 needs 1 and 2.
  for (const seat of [2, 3, 1]) must(state, seat, { type: "concede" });
  for (const seat of [2, 3, 1]) must(state, seat, { type: "removeMyCards" });
  assert.deepEqual([state.outcome?.kind, state.outcome?.seats], ["win", [0]]);
  must(state, 0, { type: "reopen" });
  must(state, 0, { type: "declareOutcome", kind: "draw", seats: [0, 4] });
  assert.equal(state.outcome?.kind, "draw");
});

test("pinnacle: players brought down by the same blow count as out together", () => {
  const state = table("pinnacle");
  for (const seat of [2]) { must(state, seat, { type: "concede" }); must(state, seat, { type: "removeMyCards" }); }
  for (const seat of [1, 3]) must(state, 0, { type: "life", seat, delta: -40 });
  for (const seat of [3, 1]) must(state, seat, { type: "concede" });
  for (const seat of [3, 1]) must(state, seat, { type: "removeMyCards" });
  assert.deepEqual([state.outcome?.kind, state.outcome?.seats], ["draw", [0, 4]]);
});

test("a trusting table still keeps the hidden cards of someone who is away", () => {
  const state = table("ffa");
  const secret = hide(state, 1);
  state.players[1].connected = false;
  for (const seat of [0, 2]) for (const action of [{ type: "flip", card: secret }, { type: "giveControl", card: secret, to: seat }]) assert.match(refused(state, seat, action), /hidden/);
  must(state, 2, { type: "tap", cards: [secret], tapped: true });
});

test("cards shown to everyone can still be arranged after looking at fewer", () => {
  const state = table("duel");
  const top = state.players[0].library.slice(0, 3);
  must(state, 0, { type: "lookTop", count: 3 });
  must(state, 0, { type: "reveal", cards: top, to: "all" });
  must(state, 0, { type: "lookTop", count: 1 });
  const seen = viewFor(state, 0).players[0].library!;
  assert.deepEqual(seen, top);
  must(state, 0, { type: "arrange", top: [], bottom: seen, graveyard: [], hand: [] });
});

test("two players brought down by the same blow draw, whoever confirms first", () => {
  for (const first of [0, 1]) {
    const state = table("duel");
    for (const seat of [0, 1]) must(state, seat, { type: "life", seat, delta: -20 });
    must(state, first, { type: "concede" });
    must(state, first, { type: "removeMyCards" });
    assert.equal(state.outcome?.kind, "draw");
  }
});

test("pinnacle: someone brought down by the blow that would make them win has not won", () => {
  const state = table("pinnacle");
  must(state, 2, { type: "concede" });
  must(state, 2, { type: "removeMyCards" });
  for (const seat of [0, 3]) must(state, seat, { type: "life", seat, delta: -40 });
  must(state, 3, { type: "concede" });
  must(state, 3, { type: "removeMyCards" });
  assert.equal(state.status, "playing");
  must(state, 0, { type: "concede" });
  must(state, 0, { type: "removeMyCards" });
  assert.equal(state.status, "playing");
  must(state, 1, { type: "concede" });
  must(state, 1, { type: "removeMyCards" });
  assert.deepEqual([state.outcome?.kind, state.outcome?.seats], ["win", [4]]);
});
