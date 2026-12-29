import assert from "node:assert/strict";
import { test } from "node:test";
import { activation, resolvedStep } from "../../src/game/bot.ts";
import { canBlock } from "../../src/game/combat.ts";
import { parseEffects } from "../../src/game/effects.ts";
import { manaSources } from "../../src/game/mana.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, must, put, refused, table } from "./helpers.ts";

const bots = () => table("duel", { kinds: ["bot", "bot"] });
const activate = (state: ReturnType<typeof table>) => {
  const view = viewFor(state, 0);
  return activation(view, 0, manaSources(view, 0));
};
const resolve = (state: ReturnType<typeof table>) => {
  must(state, 0, { type: "resolve", item: state.stack.at(-1)!.id });
  for (let i = 0; i < 5; i++) {
    const next = resolvedStep(viewFor(state, 0), 0);
    if (!next) break;
    must(state, 0, next);
  }
};

test("fetching a land pair respects shared subtypes and two different slots", () => {
  for (const shared of [true, false]) {
    const state = bots();
    const kind = shared ? "up to two basic land cards that share a land type" : "a Forest card and a Plains card";
    const fetch = put(state, 0, card({ name: "Wilds", type: "Land", text: "{T}, Sacrifice this land: Search your library for " + kind + ", put them onto the battlefield tapped, then shuffle." }));
    put(state, 0, C.plains, "library");
    put(state, 0, C.forest, "library");
    put(state, 0, C.forest, "library");
    must(state, 0, activate(state)!);
    resolve(state);
    const lands = state.players[0].battlefield.map((id) => state.cards[id]);
    assert.equal(fetch.zone, "graveyard");
    assert.equal(lands.length, 2);
    assert.ok(lands.every((land) => land.tapped));
    assert.equal(lands[0].defId === lands[1].defId, shared);
  }
});

test("populate copies only a creature token on resolution and ignores shroud", () => {
  const state = bots();
  put(state, 0, card({ name: "Gather", type: "Enchantment", text: "{T}: Populate." }));
  put(state, 0, C.bear);
  put(state, 1, C.wurm, "battlefield", { isToken: true });
  assert.equal(activate(state), null);
  const token = put(state, 0, C.elf, "battlefield", { isToken: true, counters: { Shroud: 1 } });
  const action = activate(state);
  assert.ok(action?.type === "activate" && !action.targets);
  must(state, 0, action);
  resolve(state);
  const copy = state.cards[state.players[0].battlefield.at(-1)!];
  assert.ok(copy.id !== token.id && copy.defId === token.defId && copy.isToken);
  assert.deepEqual(copy.counters, {});
});

test("an activated blocking restriction checks power and ends with the turn", () => {
  const state = bots();
  put(state, 0, card({ name: "Tunnel", type: "Land", text: "{T}: Target creature with power 2 or less can't be blocked this turn." }));
  const blocker = put(state, 1, C.wurm);
  put(state, 0, C.centaur);
  assert.equal(activate(state), null);
  const attacker = put(state, 0, C.bear);
  must(state, 0, activate(state)!);
  resolve(state);
  assert.ok(!canBlock(state, blocker, attacker));
  must(state, 0, { type: "endTurn" });
  assert.ok(canBlock(state, blocker, attacker));
  assert.equal(parseEffects("target creature can't be blocked this turn except by spirits.").modes[0].effects.length, 0);
});

test("outlast pays mana and taps at sorcery speed, never while sick", () => {
  const state = table();
  const source = put(state, 0, card({ name: "Patient", type: "Creature", text: "Outlast {G}", pt: "1/1" }), "battlefield", { sinceTurn: state.turn });
  const land = put(state, 0, C.forest);
  const action = { type: "activate" as const, card: source.id, text: "Outlast {G}" };
  assert.match(refused(state, 0, action), /just arrived/);
  source.sinceTurn = 0;
  must(state, 0, action);
  resolve(state);
  assert.ok(source.tapped && land.tapped);
  assert.equal(source.counters["+1/+1"], 1);
  must(state, 0, { type: "nextPhase" });
  assert.match(refused(state, 0, action), /main phase/);
});

test("bots spend only available counters and sacrifice a draw source once", () => {
  const state = bots();
  const tome = put(state, 0, card({ name: "Journal", type: "Artifact", text: "{T}, Remove a page counter from this artifact: Draw a card." }));
  assert.equal(activate(state), null);
  tome.counters.Page = 1;
  must(state, 0, activate(state)!);
  resolve(state);
  assert.deepEqual(tome.counters, {});
  const stone = put(state, 0, card({ name: "Stone", type: "Artifact", text: "Sacrifice this artifact: Draw a card." }));
  assert.equal(activate(state), null);
  for (const id of [...state.players[0].hand]) must(state, 0, { type: "move", cards: [id], to: "graveyard" });
  must(state, 0, activate(state)!);
  resolve(state);
  assert.equal(stone.zone, "graveyard");
  assert.equal(state.players[0].hand.length, 1);
});
