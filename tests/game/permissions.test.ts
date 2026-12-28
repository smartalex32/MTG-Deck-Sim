import assert from "node:assert/strict";
import { test } from "node:test";
import { apply, applyInPlace } from "../../src/game/engine.ts";
import { toCardDef } from "../../src/game/state.ts";
import type { Action, GameState } from "../../src/game/types.ts";
import { C, checkInvariants, lands, must, put, refused, table } from "./helpers.ts";

const ask = (preset: "ffa" | "2hg" = "ffa") => table(preset, { rules: { consent: "ask" } });

test("touching another player's card or life waits for their OK", () => {
  const state = ask();
  const bear = put(state, 1, C.bear);
  must(state, 0, { type: "move", cards: [bear.id], to: "graveyard" });
  must(state, 0, { type: "life", seat: 1, delta: -3 });
  assert.equal(bear.zone, "battlefield");
  assert.equal(state.players[1].life, 40);
  assert.equal(state.requests.length, 2);
  assert.match(refused(state, 0, { type: "life", seat: 1, delta: -3 }), /already asked/);
  assert.match(refused(state, 2, { type: "answer", request: state.requests[0].id, accept: true }), /Bob answers/);
  must(state, 1, { type: "answer", request: state.requests[0].id, accept: true });
  assert.equal(bear.zone, "graveyard");
  must(state, 1, { type: "answer", request: state.requests[0].id, accept: false });
  assert.equal(state.players[1].life, 40);
});

test("an action over several players applies your part and asks for the rest", () => {
  const state = ask();
  const mine = put(state, 0, C.bear);
  const theirs = put(state, 1, C.bear);
  must(state, 0, { type: "move", cards: [mine.id, theirs.id], to: "graveyard" });
  assert.deepEqual([mine.zone, theirs.zone, state.requests.length], ["graveyard", "battlefield", 1]);
  must(state, 1, { type: "move", cards: [theirs.id], to: "exile" });
  must(state, 1, { type: "move", cards: [theirs.id], to: "hand" });
  must(state, 1, { type: "answer", request: state.requests[0].id, accept: true });
  assert.equal(theirs.zone, "hand", "a stale request changes nothing");
  assert.equal(state.requests.length, 0);
});

test("taking control through a request goes to the player who asked", () => {
  const state = ask();
  const bear = put(state, 1, C.bear);
  must(state, 0, { type: "move", cards: [bear.id], to: "exile" });
  must(state, 1, { type: "answer", request: state.requests[0].id, accept: true });
  must(state, 0, { type: "move", cards: [bear.id], to: "battlefield" });
  must(state, 1, { type: "answer", request: state.requests[0].id, accept: true });
  assert.deepEqual([bear.controller, bear.owner], [0, 1]);
});

test("delegates act for others but never with hidden cards", () => {
  const state = ask();
  const bear = put(state, 1, C.bear);
  must(state, 1, { type: "delegate", to: 2 });
  must(state, 2, { type: "tap", cards: [bear.id], tapped: true });
  assert.equal(bear.tapped, true);
  assert.match(state.log[state.log.length - 1].text, /Cid for Bob/);
  assert.match(refused(state, 2, { type: "cast", card: state.players[1].hand[0], free: true }), /hidden/);
  must(state, 0, { type: "endTurn" });
  must(state, 2, { type: "endTurn" });
  assert.equal(state.active, 2);
});

test("teammates share totals but not permanents or hands", () => {
  const state = ask("2hg");
  const bear = put(state, 1, C.bear);
  must(state, 0, { type: "life", seat: 1, delta: -1 });
  assert.equal(state.players[0].life, 59);
  must(state, 0, { type: "tap", cards: [bear.id], tapped: true });
  assert.equal(bear.tapped, false);
  assert.match(refused(state, 0, { type: "tapForMana", card: bear.id, color: "G" }), /controls that card/);
  assert.match(refused(state, 0, { type: "move", cards: [state.players[1].hand[0]], to: "graveyard" }), /hidden/);
});

test("the organizer corrects public state of absent players, on the record", () => {
  const state = ask();
  const bear = put(state, 1, C.bear);
  state.players[1].connected = false;
  must(state, 0, { type: "tap", cards: [bear.id], tapped: true });
  assert.equal(bear.tapped, true);
  assert.equal(state.log[state.log.length - 1].kind, "override");
  assert.match(refused(state, 0, { type: "move", cards: [state.players[1].hand[0]], to: "graveyard" }), /hidden/);
  must(state, 2, { type: "life", seat: 1, delta: -2 });
  must(state, 0, { type: "answer", request: state.requests[0].id, accept: true });
  assert.equal(state.players[1].life, 38);
  assert.match(refused(state, 2, { type: "eliminate", seat: 1, reason: "" }), /organizer/);
  must(state, 0, { type: "eliminate", seat: 1, reason: "left" });
  must(state, 0, { type: "removeMyCards", seat: 1 });
  assert.equal(state.players[1].cleanupPending, false);
});

test("the organizer passes the turn of someone who is away", () => {
  const state = ask();
  must(state, 0, { type: "endTurn" });
  assert.match(refused(state, 0, { type: "endTurn" }), /Bob's turn/);
  state.players[1].connected = false;
  assert.match(refused(state, 2, { type: "endTurn" }), /Bob's turn/);
  must(state, 0, { type: "endTurn" });
  assert.equal(state.active, 2);
  assert.ok(state.log.some((l) => l.kind === "override" && /for Bob/.test(l.text)));
});

test("only an absent organizer can be replaced", () => {
  const state = ask();
  assert.match(refused(state, 1, { type: "passOrganizer", to: 1 }), /organizer/);
  state.players[0].connected = false;
  must(state, 1, { type: "passOrganizer", to: 1 });
  assert.equal(state.organizer, 1);
});

test("hostile input is refused with a message and never throws", () => {
  const state = table("ffa");
  const bear = put(state, 0, C.bear);
  const evil: unknown[] = [
    null, undefined, 1, "draw", [], {}, { type: "__proto__" }, { type: "constructor" }, { type: "toString" }, { type: "draw", count: NaN }, { type: "draw", count: 1e99 }, { type: "draw", count: -1 },
    { type: "draw", count: "3" }, { type: "life", seat: 99, delta: 1 }, { type: "life", seat: 0.5, delta: 1 }, { type: "life", seat: 0, delta: Infinity }, { type: "tap", cards: ["__proto__"], tapped: true },
    { type: "tap", cards: ["constructor"], tapped: true }, { type: "tap", cards: { length: 5 }, tapped: true }, { type: "counters", card: bear.id, name: "__proto__", delta: 1 },
    { type: "counters", card: bear.id, name: "constructor", delta: 1 }, { type: "counters", card: bear.id, name: "", delta: 1 }, { type: "commanderDamage", seat: 1, key: "0:Nobody", delta: 5 },
    { type: "createToken", def: { id: "x" }, count: 1 }, { type: "createToken", def: null, count: 1 }, { type: "move", cards: [bear.id, bear.id], to: "exile" }, { type: "move", cards: [bear.id], to: "stack" },
    { type: "setRules", rules: { life: "many" } }, { type: "note", card: bear.id, text: "x".repeat(5000) }, { type: "declareAttackers", attacks: [{ card: bear.id, target: { kind: "seat", seat: 0 } }] },
    { type: "declareAttackers", attacks: [{ card: bear.id, target: { kind: "seat", seat: 1 } }, { card: bear.id, target: { kind: "seat", seat: 2 } }] }, { type: "answer", request: "nope", accept: true },
  ];
  const before = JSON.stringify(state);
  for (const action of evil) assert.ok(refused(state, 0, action).length > 5, JSON.stringify(action));
  for (const seat of [-1, 9, 0.5, NaN, "0"]) assert.equal(applyInPlace(state, seat as number, { type: "draw", count: 1 }).ok, false);
  assert.equal(JSON.stringify(state), before);
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
});

test("a token cannot reuse a deck card's identity or load foreign pictures", () => {
  const state = table("duel");
  const secret = state.cards[state.players[1].hand[0]].defId;
  const def = { ...toCardDef(C.bear), id: secret, name: "Fake", faces: [{ ...C.bear.faces[0], image: "https://evil.example/x.png", art: "https://cards.scryfall.io/a.jpg" }] };
  must(state, 0, { type: "createToken", def, count: 1 });
  must(state, 0, { type: "createToken", def: { ...def, name: "Other fake" }, count: 1 });
  const tokens = state.players[0].battlefield.map((id) => state.defs[state.cards[id].defId]);
  assert.deepEqual(tokens.map((t) => t.name), ["Fake", "Other fake"]);
  assert.notEqual(state.defs[secret].name, "Fake");
  assert.deepEqual([tokens[0].faces[0].image, tokens[0].faces[0].art], ["", "https://cards.scryfall.io/a.jpg"]);
});

test("fuzz: random and broken actions keep every card in one zone", () => {
  let seed = 7;
  const rnd = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)];
  const types: Action["type"][] = [
    "setPhase", "nextPhase", "endTurn", "playLand", "cast", "activate", "resolve", "counterItem", "respond", "setTargets", "tap", "tapForMana", "untapAll", "move", "reorder", "counters", "damageCard", "pump",
    "attach", "flip", "phase", "note", "giveControl", "reveal", "createToken", "copyCard", "draw", "mill", "shuffle", "search", "lookTop", "arrange", "life", "poison", "playerCounter", "commanderDamage", "mana",
    "emptyMana", "declareAttackers", "declareBlockers", "combatDamage", "endCombat", "random", "answer", "delegate", "concede", "eliminate", "removeMyCards", "declareOutcome", "reopen", "setRules", "passOrganizer",
  ];
  const junk = [NaN, Infinity, -1, 1e12, "", "__proto__", null, undefined, {}, [], true];
  let accepted = 0;
  const applied = new Set<string>();
  for (const [preset, consent] of [["ffa", "ask"], ["2hg", "trust"], ["pinnacle", "trust"], ["duel", "trust"]] as const) {
    for (let game = 0; game < 4; game++) {
      const state: GameState = table(preset, { seed: game * 100 + 1, rules: { consent } });
      for (const p of state.players) { lands(state, p.seat, C.tower, 4); put(state, p.seat, C.bear); put(state, p.seat, C.angel); }
      const total = () => Object.values(state.cards).filter((c) => !c.isToken).length + removed;
      let removed = 0;
      const count = total();
      for (let i = 0; i < 1500; i++) {
        const inCombat = state.combatStep !== null && rnd(3) > 0;
        const attacked = Object.values(state.cards).find((c) => c.attacking?.kind === "seat");
        const seat = inCombat && state.combatStep === "blockers" && attacked?.attacking?.kind === "seat" ? attacked.attacking.seat : rnd(3) ? state.active : rnd(state.players.length);
        const ids = Object.keys(state.cards);
        const own = state.players[seat];
        const id = () => (rnd(20) === 0 ? pick(junk) : pick(rnd(3) ? [...own.hand, ...own.battlefield, ...own.battlefield, ...own.graveyard, "x"] : ids));
        const number = () => (rnd(25) === 0 ? pick(junk) : rnd(7) - 2);
        const target = () => pick([{ kind: "card", id: id() }, { kind: "seat", seat: rnd(state.players.length) }, { kind: "stack", id: state.stack[0]?.id ?? "x" }]);
        const type = inCombat ? pick(["declareAttackers", "declareBlockers", "combatDamage"] as const) : pick(rnd(12) ? types.slice(0, 44) : types);
        const looked = own.library.filter((c) => state.cards[c].revealedTo.includes(seat));
        const action: Record<string, unknown> = {
          type, card: id(), cards: rnd(4) ? [id()] : [id(), id()], to: pick(["library", "hand", "battlefield", "graveyard", "exile", "command", "all", [1], 0, 1, null, id()]), item: state.stack[state.stack.length - 1]?.id ?? "x",
          count: 1 + rnd(3), seat: rnd(state.players.length), delta: number(), index: rnd(9), name: pick(["+1/+1", "Loyalty", "Stun", "odd name", "toString"]), amount: number(), power: number(), toughness: number(),
          color: pick(["W", "U", "R", "C", "X"]), phase: pick(["upkeep", "main1", "combat", "main2", "end"]), free: rnd(2) === 0, faceDown: rnd(6) === 0 ? true : undefined, text: pick(["{T}: Draw a card.", "Equip {1}", "Sacrifice this creature: Scry 1", "+1: X"]),
          response: pick(["ok", "hold", "release"]), targets: rnd(2) ? [target()] : undefined, tapped: rnd(2) === 0, open: rnd(2) === 0, accept: rnd(2) === 0, request: state.requests[0]?.id ?? "x", out: rnd(2) === 0,
          top: looked.slice(1), bottom: [], graveyard: looked.slice(0, 1), hand: [], def: toCardDef(C.hasty), kind: pick(["d6", "coin", "win", "opponent"]), seats: [0], reason: "fuzz", rules: { consent: pick(["ask", "trust"]) },
          attacks: [pick(own.battlefield)].map((c) => ({ card: c ?? "x", target: { kind: "seat", seat: rnd(state.players.length) } })), blocks: rnd(2) ? [] : [{ blocker: pick(own.battlefield) ?? "x", attacker: attacked?.id ?? "x" }],
          position: pick(["top", "bottom", 3, undefined]), key: "0:Krenko, Test Boss",
        };
        if (type === "passOrganizer") action.to = rnd(state.players.length);
        const gone = type === "removeMyCards" ? Object.values(state.cards).filter((c) => !c.isToken).length : 0;
        const before = rnd(10) === 0 ? JSON.stringify(state) : null;
        const result = applyInPlace(state, seat, action as unknown as Action);
        if (result.ok) {
          accepted++;
          applied.add(type);
          if (gone) removed += gone - Object.values(state.cards).filter((c) => !c.isToken).length;
        } else {
          assert.notEqual(result.error, "That did not work", JSON.stringify(action));
          if (before) assert.equal(JSON.stringify(state), before, `${type} changed the state although refused`);
        }
        if (i % 5 === 0) checkInvariants(state);
        assert.equal(total(), count, type);
      }
    }
  }
  assert.ok(accepted > 5000, `only ${accepted} accepted`);
  assert.deepEqual(types.filter((type) => !applied.has(type)), [], "every action type got through at least once");
});

test("requests survive a copy of the state", () => {
  const state = ask();
  const result = apply(state, 0, { type: "life", seat: 1, delta: -1 });
  assert.ok(result.ok && result.state.requests.length === 1 && state.requests.length === 0);
});
