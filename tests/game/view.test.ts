import assert from "node:assert/strict";
import { test } from "node:test";
import { applyInPlace } from "../../src/game/engine.ts";
import { playBotStep } from "../../src/game/bot.ts";
import { effectivePT } from "../../src/game/text.ts";
import { isPlayable } from "../../src/game/mana.ts";
import { previewCombat } from "../../src/game/combat.ts";
import { EVERYONE } from "../../src/game/types.ts";
import type { GameState, Seat } from "../../src/game/types.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, COMMANDER_DECKS, deck, lands, must, put, table } from "./helpers.ts";

/** Every deck gets cards of its own, so any mention of one is a leak. */
const secretDecks = COMMANDER_DECKS.map((base, seat) => deck(`Deck ${seat}`, [[C.forest, 5], ...Array.from({ length: 40 }, (_, i) => [card({ name: `Secret${seat}x${i}q`, cost: "{1}{G}", type: "Creature — Bear", pt: "2/2" }), 1] as const)], base.commanders.map(() => card({ name: `Boss${seat}q`, cost: "{2}", type: "Legendary Creature — Elf", pt: "3/3" }))));

function assertNoLeak(state: GameState, seat: Seat | null, allowed: readonly string[] = []): void {
  const view = viewFor(state, seat);
  // Entries only this viewer may read tell them what they already know.
  const text = JSON.stringify({ ...view, log: view.log.filter((entry) => entry.visibleTo === null) });
  const me = seat !== null && !state.players[seat].eliminated ? seat : null;
  const team = me === null ? null : state.players[me].team;
  for (const c of Object.values(state.cards)) {
    const own = c.owner === me && c.zone !== "library";
    const mates = team !== null && c.zone === "hand" && state.players[c.owner].team === team && !state.players[c.owner].eliminated;
    const seen = (me !== null && c.revealedTo.includes(me)) || c.revealedTo.includes(EVERYONE);
    const open = !["hand", "library"].includes(c.zone) && !c.faceDown;
    const searching = me !== null && state.searching === me && c.owner === me;
    if (own && (!c.faceDown || c.controller === me)) continue;
    const controls = c.controller === me && (c.zone === "battlefield" || c.zone === "stack");
    if (controls || mates || seen || open || searching || allowed.includes(c.id)) continue;
    if (c.zone === "hand" || c.zone === "library") assert.equal(text.includes(c.id), false, `id of a ${c.zone} card leaks to ${seat}`);
    const elsewhere = Object.values(state.cards).some((o) => o !== c && o.defId === c.defId);
    if (!elsewhere) {
      assert.equal(text.includes(`"${c.defId}"`), false, `${c.defId} leaks to ${seat}`);
      assert.equal(text.includes(state.defs[c.defId].name), false, `${state.defs[c.defId].name} leaks to ${seat}`);
    }
  }
  assert.equal("rng" in view, false);
}
const everyone = (state: GameState) => { for (const seat of [null, ...state.players.map((p) => p.seat)]) assertNoLeak(state, seat); };

test("hands and libraries stay hidden in every preset", () => {
  for (const preset of ["ffa", "2hg", "3hg", "pinnacle"] as const) everyone(table(preset, { decks: secretDecks }));
});

test("giant teammates see each other's hands until one is out", () => {
  const state = table("2hg", { decks: secretDecks });
  assert.equal(viewFor(state, 0).players[1].hand.length, state.players[1].hand.length);
  assert.equal(viewFor(state, 0).players[2].hand.length, 0);
  assert.equal(viewFor(state, 0).players[1].library, null);
  must(state, 0, { type: "concede" });
  assert.equal(viewFor(state, 0).players[1].hand.length, 0);
  assert.equal(viewFor(state, 1).players[0].hand.length, 0);
  assert.equal(viewFor(state, 0).players[0].hand.length, 0);
  everyone(state);
});

test("private reveals, scries, searches and hidden moves stay private", () => {
  const state = table("ffa", { decks: secretDecks });
  const [shownId, otherId] = state.players[0].hand;
  must(state, 0, { type: "reveal", cards: [shownId], to: [2] });
  assert.deepEqual(viewFor(state, 2).players[0].hand, [shownId]);
  assert.deepEqual(viewFor(state, 2).cards[shownId].revealedTo, [2]);
  assert.deepEqual(viewFor(state, 1).players[0].hand, []);
  everyone(state);
  const name = state.defs[state.cards[shownId].defId].name;
  assert.ok(viewFor(state, 2).log.some((l) => l.text.includes(name)));
  assert.ok(viewFor(state, 1).log.some((l) => /shows a card to Cid/.test(l.text)));

  must(state, 0, { type: "lookTop", count: 3 });
  assert.deepEqual(viewFor(state, 0).players[0].library, state.players[0].library.slice(0, 3));
  everyone(state);
  const [a, b, c] = state.players[0].library;
  must(state, 0, { type: "arrange", top: [a], bottom: [b], graveyard: [], hand: [c] });
  assert.equal(viewFor(state, 0).players[0].library, null);
  everyone(state);

  must(state, 0, { type: "search", open: true });
  const seen = viewFor(state, 0).players[0].library!;
  assert.equal(seen.length, state.players[0].library.length);
  assert.notDeepEqual(seen, state.players[0].library, "the order is not shown");
  must(state, 0, { type: "move", cards: [seen[7]], to: "hand" });
  everyone(state);
  must(state, 0, { type: "shuffle" });
  assert.equal(state.players[0].library.some((id) => seen.includes(id)), false, "ids change in a shuffle");
  must(state, 0, { type: "move", cards: [otherId], to: "library", position: 2 });
  everyone(state);
});

test("face-down cards hide what they are, and get a new id", () => {
  const state = table("ffa", { decks: secretDecks });
  const [spell, exiled] = state.players[0].hand;
  must(state, 0, { type: "reveal", cards: [spell], to: [1] });
  must(state, 0, { type: "cast", card: spell, faceDown: true, free: true });
  everyone(state);
  assert.equal(state.cards[spell], undefined);
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  must(state, 0, { type: "move", cards: [exiled], to: "exile", faceDown: true });
  everyone(state);
  const boss = state.players[0].command[0];
  must(state, 0, { type: "cast", card: boss, faceDown: true, free: true });
  const hidden = viewFor(state, 1).cards[state.stack[0].cardId!];
  assert.deepEqual([hidden.defId, hidden.isCommander, hidden.commanderCasts], [null, false, 0]);
  const morph = state.players[0].battlefield[0];
  assert.ok(viewFor(state, 0).cards[morph].defId);
  assert.deepEqual(effectivePT(viewFor(state, 1), viewFor(state, 1).cards[morph]), { power: 2, toughness: 2 });
  must(state, 0, { type: "resolve", item: state.stack[0].id });
  // Whoever takes control may look; the public still may not.
  must(state, 0, { type: "giveControl", card: morph, to: 3 });
  assert.ok(viewFor(state, 3).cards[morph].defId);
  everyone(state);
});

test("requests reach only the two players involved", () => {
  const state = table("ffa", { decks: secretDecks, rules: { consent: "ask" } });
  must(state, 0, { type: "life", seat: 1, delta: -1 });
  assert.deepEqual([0, 1, 2, 3, null].map((seat) => viewFor(state, seat).requests.length), [1, 1, 0, 0, 0]);
});

test("no leaks at any point of whole bot games", () => {
  for (const preset of ["ffa", "2hg", "pinnacle"] as const) {
    const count = preset === "pinnacle" ? 5 : 4;
    const state = table(preset, { decks: secretDecks, kinds: Array(count).fill("bot") });
    for (let i = 0; i < 400 && playBotStep(state, applyInPlace, () => 0.5); i++) if (i % 8 === 0) everyone(state);
    assert.ok(state.turn > 3);
  }
});

test("helpers give the same answers on views as on the state", () => {
  const state = table("duel");
  const attacker = put(state, 0, C.chieftain);
  put(state, 0, C.goblin);
  lands(state, 0, C.mountain, 2);
  const bolt = put(state, 0, C.bolt, "hand");
  const wurm = put(state, 0, C.wurm, "hand");
  must(state, 0, { type: "declareAttackers", attacks: [{ card: attacker.id, target: { kind: "seat", seat: 1 } }] });
  const view = viewFor(state, 1);
  for (const id of state.players[0].battlefield) assert.deepEqual(effectivePT(view, view.cards[id]), effectivePT(state, state.cards[id]));
  assert.deepEqual(previewCombat(view), previewCombat(state));
  const own = viewFor(state, 0);
  assert.deepEqual([isPlayable(own, 0, bolt.id), isPlayable(own, 0, wurm.id)], [true, false]);
});
