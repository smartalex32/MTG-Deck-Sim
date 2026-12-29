import assert from "node:assert/strict";
import test from "node:test";
import { applyInPlace } from "../../src/game/engine.ts";
import type { GameState, Seat } from "../../src/game/types.ts";
import { createSession } from "../../src/game/session.ts";
import { viewFor } from "../../src/game/view.ts";
import { addressYou, autoDelay, BOARD_RATIO, groupBoard, layoutBoard, layersOf, riseOf, roundOf } from "../../src/screens/table/model.ts";
import { hintFor } from "../../src/screens/table/hint.ts";
import { nextStep } from "../../src/screens/table/nextStep.ts";
import type { TableApi } from "../../src/screens/table/useTable.ts";
import { C, card, lands, must, put, table } from "../game/helpers.ts";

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

test("combat damage follows the blocks by itself unless a trick could still be played", () => {
  const damage = (trick: boolean, active = 0) => {
    const state = started({ kinds: ["human", "bot"] });
    lands(state, 0, C.mountain, 2);
    if (trick) put(state, 0, C.bolt, "hand");
    return viewFor({ ...state, active, phase: "combat", combatStep: "damage" }, 0);
  };
  assert.equal(autoDelay(damage(false), 0, [0], auto), 1000);
  assert.equal(autoDelay(damage(true), 0, [0], auto), null);
  assert.equal(autoDelay(damage(false, 1), 0, [0], auto), null);
  assert.equal(autoDelay(damage(false), 0, [0], { ...auto, autoResolve: false }), null);
});

test("an undone resolve waits for a press instead of coming straight back", () => {
  const state = started({ kinds: ["human", "bot"] });
  lands(state, 0, C.mountain, 4);
  const session = createSession(must(state, 0, { type: "cast", card: put(state, 0, C.goblin, "hand").id }));
  assert.equal(autoDelay(viewFor(session.state, 0), 0, [0], auto), 750);
  assert.ok(session.dispatch(0, { type: "resolve", item: session.state.stack[0].id }).ok);
  assert.ok(session.undo(0).ok);
  assert.equal(autoDelay(viewFor(session.state, 0), 0, [0], auto), null);
  assert.ok(session.dispatch(0, { type: "resolve", item: session.state.stack[0].id }).ok);
  assert.ok(session.dispatch(0, { type: "cast", card: put(session.state, 0, C.goblin, "hand").id }).ok);
  assert.equal(autoDelay(viewFor(session.state, 0), 0, [0], auto), 750);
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

test("rounds show from three players on, and not in games saved before they were counted", () => {
  assert.equal(roundOf(viewFor(started(), 0)), null);
  const state = started({ seats: 3 });
  state.round = 4;
  state.players[1].eliminated = true;
  assert.equal(roundOf(viewFor(state, 0)), 4);
  delete state.round;
  assert.equal(roundOf(viewFor(state, 0)), null);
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

test("End turn ends the turn, and first asks what to discard above seven cards", async () => {
  const state = started();
  const run = () => {
    const done: { sent: string[]; dialog?: { kind: string; count: number } } = { sent: [] };
    const view = viewFor(state, 0);
    const step = nextStep({ view, me: 0, ui: { targeting: null, armed: null, attacks: new Map(), blocks: new Map(), settled: new Set() }, set: (patch: object) => Object.assign(done, patch), act: async ({ type }: { type: string }) => { done.sent.push(type); return true; }, role: null, host: null, snapshot: { controls: [0] } } as unknown as TableApi, null);
    assert.equal(step?.label, "End turn");
    step!.run!();
    return done;
  };
  assert.deepEqual(run().sent, ["endTurn"]);
  for (let i = 0; i < 9; i++) put(state, 0, C.wurm, "hand");
  const full = run();
  assert.deepEqual([full.sent, full.dialog?.kind, full.dialog?.count], [[], "pick", 2]);
});

test("the hint answers what the table is asking before it plans the turn", () => {
  const state = started();
  lands(state, 0, C.swamp, 2);
  const angel = put(state, 1, C.angel);
  const blade = put(state, 0, C.doomBlade, "hand");
  const hint = (ui: object = {}) => hintFor({ view: viewFor(state, 0), me: 0, ui: { targeting: null, settled: new Set(), ...ui } } as unknown as TableApi, null, []);
  assert.equal(hint()?.title, "Cast Doom Blade on Serra Angel");
  assert.equal(hint({ targeting: { source: blade.id } })?.title, "Choose Serra Angel");
  must(state, 0, { type: "damageCard", card: put(state, 0, C.bear).id, amount: 2 });
  assert.equal(hint()?.title, "To graveyard");
  assert.equal(state.cards[angel.id].zone, "battlefield");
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

test("automatic resolution waits for the player to answer a counter tax", () => {
  const state = started({ kinds: ["human", "bot"] });
  lands(state, 0, C.forest, 2);
  must(state, 0, { type: "cast", card: put(state, 0, C.bear, "hand").id, free: true });
  const counter = put(state, 1, card({ name: "Tax", type: "Instant", text: "Counter target spell unless its controller pays {2}." }), "hand");
  must(state, 1, { type: "cast", card: counter.id, free: true, targets: [{ kind: "stack", id: state.stack[0].id }] });
  must(state, 1, { type: "resolve", item: state.stack[1].id });
  assert.equal(state.waiting?.[0].how, "counterTax");
  assert.equal(autoDelay(viewFor(state, 0), 0, [0], auto), null);
});
