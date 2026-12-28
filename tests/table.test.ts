import assert from "node:assert/strict";
import test from "node:test";
import { applyInPlace } from "../src/game/engine.ts";
import type { GameState, Seat } from "../src/game/types.ts";
import { viewFor } from "../src/game/view.ts";
import { addressYou, autoDelay, BOARD_RATIO, groupBoard, layoutBoard, layersOf, riseOf, roundOf } from "../src/screens/table/model.ts";
import { nextStep } from "../src/screens/table/nextStep.ts";
import { chapterOf, lossOf, withChoices } from "../src/screens/table/prompts.ts";
import type { TableApi } from "../src/screens/table/useTable.ts";
import { C, lands, must, put, table } from "./game-helpers.ts";

const auto = { autoResolve: true, fast: false };

/** A game in its first main phase with only the cards a test puts there. */
function started(options: Parameters<typeof table>[1] = {}): GameState {
  const state = table(options.seats ? "ffa" : "duel", options);
  for (const player of state.players) player.hand = [];
  state.status = "playing";
  state.phase = "main1";
  state.turn = 1;
  state.active = 0;
  return state;
}

const stepFor = (state: GameState, me: Seat, settled = new Set()) =>
  nextStep({ view: viewFor(state, me), me, ui: { targeting: null, armed: null, attacks: new Map(), blocks: new Map(), settled }, set() {}, act: async () => true, role: null, host: null, snapshot: { controls: [me] } } as unknown as TableApi, null);

test("the board layout keeps piles and their attached cards apart and inside", () => {
  const state = started();
  lands(state, 0, C.mountain, 6);
  for (let i = 0; i < 5; i++) put(state, 0, i % 2 ? C.bear : C.goblin);
  const host = put(state, 0, C.wurm);
  for (const data of [C.solRing, C.signet]) put(state, 0, data, "battlefield", { attachedTo: host.id });
  const placed = layoutBoard(groupBoard(viewFor(state, 0), 0), 900, 320, false, 160);
  assert.ok(placed.some(({ group }) => group.attached.length === 2));
  const boxes = placed.map(({ group, x, y, w }) => ({ x, y, right: x + w * (1 + layersOf(group) * 0.13), bottom: y + w * (BOARD_RATIO + riseOf(group)) }));
  for (const [i, a] of boxes.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.right <= 901 && a.bottom <= 321, JSON.stringify(a));
    for (const b of boxes.slice(i + 1)) assert.ok(a.right <= b.x + 1 || b.right <= a.x + 1 || a.bottom <= b.y + 1 || b.bottom <= a.y + 1, "piles overlap");
  }
});

test("a bot's spell goes on by itself only when there is nothing to answer with", () => {
  const cast = (answer: boolean) => {
    const state = started({ kinds: ["bot", "human"] });
    lands(state, 0, C.mountain, 2);
    lands(state, 1, C.mountain, 2);
    if (answer) put(state, 1, C.bolt, "hand");
    return viewFor(must(state, 0, { type: "cast", card: put(state, 0, C.goblin, "hand").id }), 1);
  };
  assert.equal(autoDelay(cast(false), 1, [1], auto), 1100);
  assert.equal(autoDelay(cast(false), 1, [1], { ...auto, fast: true }), 500);
  assert.equal(autoDelay(cast(true), 1, [1], auto), null);
});

test("your own spell waits for people and for bots that could counter it", () => {
  const cast = (kind: "human" | "bot", blue: boolean) => {
    const state = started({ kinds: ["human", kind] });
    lands(state, 0, C.mountain, 2);
    lands(state, 1, blue ? C.island : C.forest, 2);
    put(state, 1, C.bear, "hand");
    return viewFor(must(state, 0, { type: "cast", card: put(state, 0, C.goblin, "hand").id }), 0);
  };
  assert.equal(autoDelay(cast("bot", false), 0, [0], auto), 750);
  assert.equal(autoDelay(cast("bot", true), 0, [0], auto), 2600);
  assert.equal(autoDelay(cast("bot", false), 0, [0], { ...auto, autoResolve: false }), null);
  assert.equal(autoDelay(cast("human", false), 0, [0], auto), null);
});

test("the organizer can resolve another player's held spell, but not with the main button", () => {
  let state = started({ seats: 3, kinds: ["human", "human", "human"] });
  state.active = 1;
  lands(state, 1, C.mountain, 2);
  state = must(state, 1, { type: "cast", card: put(state, 1, C.goblin, "hand").id });
  const item = state.stack[0].id;
  state = must(state, 0, { type: "respond", item, response: "ok" });
  state = must(state, 2, { type: "respond", item, response: "hold" });
  assert.equal(state.organizer, 0);
  const step = stepFor(state, 0)!;
  assert.equal(step.run, undefined);
  assert.deepEqual(step.alts?.map((alt) => alt.label), ["Resolve anyway"]);
  assert.equal(stepFor(state, 1)!.alts, undefined);
  assert.equal(stepFor(state, 2)!.label, "Done responding");
  assert.equal(applyInPlace(state, 0, { type: "resolve", item }).ok, true);
});

test("rounds count everyone once and stop when a player is out", () => {
  const people = (teams: (number | null)[], out = false) => teams.map((team, seat) => ({ seat, team, eliminated: out && seat === 1 })) as Parameters<typeof roundOf>[0]["players"];
  const free = [null, null, null, null];
  assert.equal(roundOf({ turn: 5, players: people([null, null]) }), null);
  assert.deepEqual([1, 4, 5].map((turn) => roundOf({ turn, players: people(free) })), [1, 1, 2]);
  assert.equal(roundOf({ turn: 5, players: people(free, true) }), null);
  assert.equal(roundOf({ turn: 3, players: people([0, 0, 1, 1]) }), 2);
});

test("the log speaks to a player called You", () => {
  assert.equal(addressYou("You draws a card."), "You draw a card.");
  assert.equal(addressYou("You has priority."), "You have priority.");
  assert.equal(addressYou("You passes."), "You pass.");
  assert.equal(addressYou("You shuffles their library."), "You shuffle your library.");
  assert.equal(addressYou("Ash attacks You with Bear."), "Ash attacks you with Bear.");
  assert.equal(addressYou("Ash draws a card."), "Ash draws a card.");
  assert.equal(addressYou("You is at -2 life"), "You are at -2 life");
  assert.equal(addressYou("You's turn"), "Your turn");
});

test("triggers about that player and saga chapters are read from the card", () => {
  assert.equal(lossOf("Eidolon deals 2 damage to that player."), 2);
  assert.equal(lossOf("That player loses 3 life."), 3);
  assert.equal(lossOf("Draw a card."), 0);
  const saga = "(As this Saga enters, add a lore counter.)\nI, II — Draw a card.\nIII — Create a token.";
  assert.deepEqual(chapterOf(saga, 2), { text: "Draw a card.", last: false });
  assert.deepEqual(chapterOf(saga, 3), { text: "Create a token.", last: true });
  assert.deepEqual(chapterOf("Flying", 1), { text: "", last: false });
});

test("a trigger with choices keeps the choices, and only those", () => {
  const text = "Whenever this creature attacks, choose one —";
  assert.equal(withChoices(`Reach\n${text}\n• Draw a card.\n• You gain 3 life.\nWard {2}`, text), `${text}\n• Draw a card.\n• You gain 3 life.`);
  assert.equal(withChoices("Reach\nDraw a card.", "Draw a card."), "Draw a card.");
});

test("a lost game is the next step until the player goes on", () => {
  const state = started();
  state.players[0].life = 0;
  assert.equal(stepFor(state, 0)!.label, "I'm out");
  assert.notEqual(stepFor(state, 1)!.label, "I'm out");
  assert.equal(stepFor(state, 0, new Set(["life"]))!.label, "End turn");
});

test("a commander that died is offered back once per death", () => {
  const state = started();
  const { id } = put(state, 0, C.goblin, "graveyard");
  state.cards[id].isCommander = true;
  assert.equal(stepFor(state, 0)!.label, "Return it");
  assert.equal(stepFor(state, 0, new Set([`commander:${id}:graveyard`]))!.label, "End turn");
  assert.equal(stepFor(state, 1)!.run, undefined);
});
