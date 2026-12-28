import assert from "node:assert/strict";
import { test } from "node:test";
import { advise, adviseOpening, adviseResolving, bestTargets } from "../../src/game/advice.ts";
import { fallbackAction, playBotStep } from "../../src/game/bot.ts";
import { applyInPlace, createGame } from "../../src/game/engine.ts";
import type { GameState, PresetId, Seat } from "../../src/game/types.ts";
import { viewFor } from "../../src/game/view.ts";
import type { CardData } from "../../src/cards/types.ts";
import { C, COMMANDER_DECKS, DUEL_DECKS, lands, must, put, table } from "./helpers.ts";

/** Seat 0 in its first main phase with an empty hand and board. */
function empty(): GameState {
  const state = table();
  for (const player of state.players) player.hand = [];
  return state;
}
const ask = (state: GameState, seat: Seat = 0) => advise(viewFor(state, seat), seat);
const says = (advice: { why: readonly string[] }, pattern: RegExp) => assert.match(advice.why.join("\n"), pattern);

function opening(cards: readonly CardData[], mulligans = 0) {
  const state = createGame({ id: "t", preset: "duel", seed: 1, organizer: 0, players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human" as const, deck: DUEL_DECKS[i] })) });
  state.players[0].hand = [];
  state.players[0].mulligans = mulligans;
  for (const data of cards) put(state, 0, data, "hand");
  return adviseOpening(viewFor(state, 0), 0);
}

test("the opening hand hint says why to keep or not", () => {
  const { forest, bear, elf, wurm, island, drake } = C;
  const good = opening([forest, forest, forest, elf, bear, bear, wurm]);
  assert.equal(good.action?.type, "keep");
  says(good, /3 lands and 4 other cards is a good mix/);
  says(good, /pay for Llanowar Elves and 2 × Grizzly Bears/);
  const poor = opening([forest, bear, bear, bear, bear, bear, bear]);
  assert.equal(poor.action?.type, "mulligan");
  says(poor, /only 1 land/);
  says(opening([forest, forest, wurm, wurm, wurm, wurm, bear]), /Only 2 lands, and just 1 card that costs 3 or less/);
  says(opening([island, island, island, drake, bear, bear, wurm]), /no land here makes green, which you need for 2 × Grizzly Bears and Colossal Dreadmaw/);
  const smaller = opening([forest, forest, forest, bear, bear, elf, wurm], 2);
  assert.match(smaller.title, /^Keep, and put .*Colossal Dreadmaw.* on the bottom$/);
});

test("turn hints name the land, the spell and its target, with reasons", () => {
  const state = empty();
  lands(state, 0, C.swamp, 1);
  put(state, 0, C.swamp, "hand");
  put(state, 0, C.wurm, "hand");
  const blade = put(state, 0, C.doomBlade, "hand");
  put(state, 1, C.bear);
  const angel = put(state, 1, C.angel);
  const land = ask(state);
  assert.equal(land.title, "Play Swamp");
  says(land, /pay for Doom Blade this turn/);
  must(state, 0, land.action!);
  const cast = ask(state);
  assert.equal(cast.title, "Cast Doom Blade on Serra Angel");
  says(cast, /gets rid of Serra Angel/);
  assert.equal(bestTargets(viewFor(state, 0), 0, blade.id)?.names, "Serra Angel");
  must(state, 0, cast.action!);
  must(state, 0, ask(state).action!);
  assert.ok(adviseResolving(viewFor(state, 0), 0)?.title.includes("Serra Angel") || state.cards[angel.id].zone === "graveyard");
});

test("combat hints explain attacks, staying home and blocks", () => {
  const state = empty();
  put(state, 0, C.centaur);
  state.players[1].life = 3;
  const go = ask(state);
  assert.equal(go.title, "Go to combat");
  says(go, /nothing that can block, and 3 damage is enough/);
  state.players[1].life = 20;
  put(state, 1, C.wurm);
  const stay = ask(state);
  assert.equal(stay.title, "End your turn");
  says(stay, /could block Centaur Courser with Colossal Dreadmaw/);

  const defence = empty();
  const goblin = put(defence, 0, C.goblin);
  put(defence, 1, C.spider);
  must(defence, 0, { type: "declareAttackers", attacks: [{ card: goblin.id, target: { kind: "seat", seat: 1 } }] });
  const block = ask(defence, 1);
  assert.equal(block.title, "Block Goblin Piker with Giant Spider");
  says(block, /kills Goblin Piker and survives/);
});

test("ending the turn explains what stays in hand, and waiting is said plainly", () => {
  const state = empty();
  lands(state, 0, C.island, 2);
  put(state, 0, C.counterspell, "hand");
  put(state, 0, C.angel, "hand");
  const end = ask(state);
  assert.equal(end.title, "End your turn");
  says(end, /not enough for Serra Angel/);
  says(end, /Keep Counterspell/);
  assert.equal(ask(state, 1).title, "Wait for Ann");
});

test("following the hints plays whole games, legally, in every format", () => {
  const setups: [PresetId, number][] = [["duel", 2], ["ffa", 4], ["2hg", 4], ["pinnacle", 5]];
  for (const [preset, seats] of setups) for (let seed = 1; seed <= 3; seed++) {
    const state = createGame({
      id: "t", preset, seed, organizer: 0, rules: { consent: "trust" },
      players: Array.from({ length: seats }, (_, i) => ({ name: `P${i}`, kind: "bot" as const, deck: (preset === "duel" ? DUEL_DECKS : COMMANDER_DECKS)[i % 5] })),
    });
    let followed = 0;
    for (let i = 0; i < 6000 && state.status !== "finished"; i++) {
      const view = viewFor(state, 0);
      const mine = !view.players[0].eliminated;
      const advice = !mine ? null : view.status === "mulligan" ? (view.players[0].kept ? null : adviseOpening(view, 0)) : view.status === "playing" ? advise(view, 0) : null;
      if (advice) {
        assert.ok(advice.title && advice.why.length && advice.why.every(Boolean), JSON.stringify(advice));
        assert.doesNotMatch([advice.title, ...advice.why].join(" "), /undefined|NaN|null| ,|\bwith \.|for \./);
      }
      // The bot carries out what cards say; its own turn is played from the hints.
      const follow = advice?.action && !view.resolved && ["playLand", "cast", "declareAttackers", "declareBlockers", "mulligan", "keep"].includes(advice.action.type);
      if (follow) {
        const result = applyInPlace(state, 0, advice.action!);
        assert.ok(result.ok, `${preset} ${seed}: ${advice.title}: ${result.ok || result.error}`);
        followed++;
        continue;
      }
      if (!playBotStep(state, applyInPlace, () => 0.5)) { const back = fallbackAction(view, 0); if (!back || !applyInPlace(state, 0, back).ok) break; }
    }
    assert.ok(followed > 5, `${preset} ${seed}: followed ${followed}`);
    assert.equal(state.status, "finished", `${preset} ${seed}`);
  }
});
