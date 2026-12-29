import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseAction, isKeepable, playBotStep } from "../../src/game/bot.ts";
import { applyInPlace } from "../../src/game/engine.ts";
import { createSession, parseSaved } from "../../src/game/session.ts";
import { goldfish, playGame, simulateMatch, wilson } from "../../src/game/simulate.ts";
import type { SimRequest, SimResponse } from "../../src/game/sim.worker.ts";
import type { PresetId } from "../../src/game/types.ts";
import { viewFor } from "../../src/game/view.ts";
import { C, card, checkInvariants, COMMANDER_DECKS, deck, DUEL_DECKS, lands, must, put, table } from "./helpers.ts";

const half = () => 0.5;
const bots = (count: number) => Array<"bot">(count).fill("bot");
const quiet = () => table("duel", { kinds: ["bot", "human"], decks: [deck("Empty", [[C.forest, 60]]), DUEL_DECKS[1]] });

test("bots finish games in every preset and seat count, legally", () => {
  const setups: [PresetId, number][] = [["duel", 2], ["ffa", 2], ["ffa", 3], ["ffa", 4], ["ffa", 5], ["ffa", 6], ["2hg", 4], ["3hg", 6], ["pinnacle", 5]];
  for (const [preset, seats] of setups) {
    for (let seed = 1; seed <= 4; seed++) {
      const decks = (preset === "duel" ? DUEL_DECKS : COMMANDER_DECKS).slice(0, seats);
      const result = playGame(decks, { preset, seed });
      assert.ok(result.reason === "win" || result.reason === "draw", `${preset} ${seats} seed ${seed}: ${result.reason}`);
      assert.equal(result.refused, 0, `${preset} ${seats} seed ${seed} refused`);
      assert.ok(result.perSeat.some((s) => s.damageDealt > 0));
    }
  }
});

test("whole bot games keep every card in one zone, and repeat from their seed", () => {
  const state = table("ffa", { kinds: bots(4) });
  for (let i = 0; i < 1500 && playBotStep(state, applyInPlace, half); i++) checkInvariants(state);
  assert.deepEqual(playGame(DUEL_DECKS.slice(0, 2), { seed: 9 }), playGame(DUEL_DECKS.slice(0, 2), { seed: 9 }));
});

test("odd decks do not get a bot stuck", () => {
  const strange = deck("Strange", [
    [C.tower, 24], [C.walker, 4], [C.hydra, 4], [C.mdfc, 4], [C.signet, 4], [C.wrath, 4],
    [card({ name: "Charm", cost: "{1}{R}", type: "Instant", text: "Choose one —\n• Charm deals 2 damage to any target.\n• Draw a card, then scry 2.\n• Return target creature card from your graveyard to your hand." }), 4],
    [card({ name: "Mystery", cost: "{2}", type: "Sorcery", text: "Players trade hats." }), 4],
    [card({ name: "Tutor", cost: "{1}{B}", type: "Sorcery", text: "Search your library for a card, put it into your hand, then shuffle." }), 4],
    [card({ name: "Fetch", type: "Land", text: "{T}, Pay 1 life, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield, then shuffle." }), 4],
    [card({ name: "Pinger", cost: "{2}{R}", type: "Creature — Wizard", text: "{T}: This creature deals 1 damage to any target.", pt: "1/1" }), 4],
    [C.mountain, 4],
  ]);
  for (let seed = 1; seed <= 12; seed++) {
    const result = playGame([strange, seed % 2 ? strange : DUEL_DECKS[4]], { seed });
    assert.notEqual(result.reason, "stuck", `seed ${seed}`);
    assert.equal(result.refused, 0, `seed ${seed}`);
  }
});

test("bot basics: mulligans, lands, removal, lethal, chump blocks", () => {
  const hand = (landCount: number) => [...Array(landCount).fill(C.forest), ...Array(7 - landCount).fill(C.bear)];
  assert.deepEqual([0, 1, 2, 3, 5, 6, 7].map((n) => isKeepable(hand(n), 0)), [false, false, true, true, true, false, false]);

  const colors = quiet();
  colors.players[0].hand = [];
  put(colors, 0, C.forest, "hand"); const island = put(colors, 0, C.island, "hand"); put(colors, 0, C.drake, "hand");
  lands(colors, 0, C.forest, 1);
  assert.deepEqual(chooseAction(viewFor(colors, 0), 0, half), { type: "playLand", card: island.id, face: 0 });

  const removal = quiet();
  removal.players[0].hand = [];
  removal.players[0].landsPlayed = 1;
  lands(removal, 0, C.swamp, 2);
  put(removal, 1, C.bear); const angel = put(removal, 1, C.angel); put(removal, 1, C.vampire);
  put(removal, 0, C.doomBlade, "hand");
  const blade = chooseAction(viewFor(removal, 0), 0, half);
  assert.deepEqual(blade?.type === "cast" && blade.targets, [{ kind: "card", id: angel.id }]);

  const lethal = quiet();
  lethal.players[0].hand = [];
  lethal.players[0].landsPlayed = 1;
  lethal.players[1].life = 4;
  put(lethal, 0, C.centaur); put(lethal, 0, C.centaur); put(lethal, 0, C.bear); put(lethal, 1, C.spider);
  must(lethal, 0, chooseAction(viewFor(lethal, 0), 0, half)!);
  const attack = chooseAction(viewFor(lethal, 0), 0, half);
  assert.equal(attack?.type === "declareAttackers" && attack.attacks.length, 3);

  const block = table("duel", { kinds: ["human", "bot"] });
  block.players[1].life = 5;
  const wurm = put(block, 0, C.wurm); const elf = put(block, 1, C.elf); put(block, 1, C.centaur, "battlefield", { tapped: true });
  must(block, 0, { type: "declareAttackers", attacks: [{ card: wurm.id, target: { kind: "seat", seat: 1 } }] });
  assert.deepEqual(chooseAction(viewFor(block, 1), 1, half), { type: "declareBlockers", blocks: [{ blocker: elf.id, attacker: wurm.id }] });
});

test("bots respect holds, wait for consent, and go on when it is declined", () => {
  const state = table("duel", { kinds: ["bot", "human"], rules: { consent: "ask" } });
  state.players[0].hand = [];
  state.players[0].landsPlayed = 1;
  lands(state, 0, C.swamp, 2);
  const angel = put(state, 1, C.angel);
  put(state, 0, C.doomBlade, "hand");
  const act = () => playBotStep(state, applyInPlace, half);
  assert.equal(act()?.action.type, "cast");
  must(state, 1, { type: "respond", item: state.stack[0].id, response: "hold" });
  assert.equal(act(), null);
  must(state, 1, { type: "respond", item: state.stack[0].id, response: "ok" });
  assert.equal(act()?.action.type, "resolve");
  assert.equal(act()?.action.type, "move");
  assert.equal(act(), null, "waits for the answer");
  must(state, 1, { type: "answer", request: state.requests[0].id, accept: false });
  for (let i = 0; i < 20 && state.active === 0; i++) act();
  assert.equal(angel.zone, "battlefield");
  assert.equal(state.active, 1);
});

test("a bot next to a human teammate never ends the shared turn", () => {
  const state = table("2hg", { kinds: ["human", "bot", "bot", "bot"] });
  for (let i = 0; i < 100 && playBotStep(state, applyInPlace, half); i++);
  const active = () => state.active;
  assert.equal(active(), 0);
  must(state, 0, { type: "endTurn" });
  for (let i = 0; i < 300 && active() === 2; i++) if (!playBotStep(state, applyInPlace, half)) must(state, 0, { type: "declareBlockers", blocks: [] });
  assert.equal(active(), 0);
});

test("undo: own last action, organizer, never someone else's new cards", () => {
  const session = createSession(table("ffa", { kinds: ["human", "human", "human", "bot"] }));
  assert.equal(session.canUndo(0), false);
  session.dispatch(0, { type: "life", seat: 0, delta: -3 });
  session.dispatch(1, { type: "chat", text: "hello" });
  assert.equal(session.canUndo(1), false);
  assert.ok(session.undo(0).ok);
  assert.equal(session.state.players[0].life, 40);
  assert.ok(session.state.log.some((l) => l.text === "hello"), "talk is kept");
  session.dispatch(1, { type: "life", seat: 1, delta: -1 });
  assert.equal(session.canUndo(2), false);
  assert.ok(session.undo(0).ok, "the organizer can");
  session.dispatch(1, { type: "random", kind: "d20" });
  assert.equal(session.canUndo(0), false);
  assert.equal(session.canUndo(1), true);
  session.dispatch(0, { type: "endTurn" });
  assert.match((session.undo(0) as { error: string }).error, /Bob already drew/);
  const revision = session.state.revision;
  session.dispatch(1, { type: "life", seat: 1, delta: 1 });
  session.undo(1);
  assert.ok(session.state.revision > revision);
  assert.equal(parseSaved("{}"), null);
  assert.equal(parseSaved("not json"), null);
  assert.deepEqual(parseSaved(session.serialize()), session.state);
});

test("match and goldfish reports add up", () => {
  const seen: number[] = [];
  const match = simulateMatch(DUEL_DECKS.slice(0, 2), 30, 1, (done) => { seen.push(done); });
  assert.equal(match.games, 30);
  assert.equal(seen.length, 30);
  assert.equal(match.decks[0].wins + match.decks[1].wins + match.draws + match.unfinished, 30);
  assert.equal(simulateMatch(DUEL_DECKS.slice(0, 2), 30, 1, (done) => done < 5).games, 5);
  const [low, high] = wilson(50, 100);
  assert.ok(Math.abs(low - 0.4038) < 0.001 && Math.abs(high - 0.5962) < 0.001);
  const report = goldfish(COMMANDER_DECKS[1], 30, 2);
  assert.ok(report.keepable > 0.5 && report.lands[3] > 2.5 && report.lands[3] < 7);
  assert.ok(Math.abs(report.commanderTurns.reduce((a, b) => a + b, 0) + report.commanderNever - 1) < 1e-9);
  assert.ok(report.manaSpent.every((n) => n >= 0) && report.castable.length === 10);
});

test("the worker reports progress, finishes, and can be cancelled", async () => {
  const posted: SimResponse[] = [];
  const scope = { postMessage: (message: SimResponse) => { posted.push(message); }, onmessage: null as ((event: { data: SimRequest }) => void) | null };
  (globalThis as { self?: unknown }).self = scope;
  await import("../../src/game/sim.worker.ts");
  const until = async (type: string) => { while (!posted.some((m) => m.type === type)) await new Promise((resolve) => setTimeout(resolve, 5)); };
  scope.onmessage!({ data: { type: "match", job: 1, decks: DUEL_DECKS.slice(0, 2), games: 5, seed: 1 } });
  await until("done");
  const done = posted.find((m) => m.type === "done");
  assert.ok(done?.type === "done" && done.job === 1 && done.match?.games === 5 && !done.cancelled);
  const outcomes = structuredClone(done.match.decks[0].outcomes!);
  assert.equal(outcomes.won.games, done.match.decks[0].wins);
  assert.equal(outcomes.lost.games, 5 - outcomes.won.games - done.match.draws - done.match.unfinished);
  posted.length = 0;
  scope.onmessage!({ data: { type: "goldfish", job: 2, deck: COMMANDER_DECKS[0], runs: 100_000, seed: 1 } });
  await until("progress");
  scope.onmessage!({ data: { type: "cancel" } });
  await until("done");
  const stopped = posted.find((m) => m.type === "done");
  assert.ok(stopped?.type === "done" && stopped.cancelled && stopped.done < 100_000 && stopped.goldfish);
});

test("speed: far below the budget", () => {
  const start = performance.now();
  for (let seed = 0; seed < 10; seed++) playGame(DUEL_DECKS.slice(0, 2), { seed });
  const duel = (performance.now() - start) / 10;
  const middle = performance.now();
  for (let seed = 0; seed < 5; seed++) playGame(COMMANDER_DECKS.slice(0, 4), { seed, preset: "ffa" });
  assert.ok(duel < 150 && (performance.now() - middle) / 5 < 1000);
});

const strike = card({ name: "Lightning Strike", cost: "{1}{R}", type: "Instant", text: "Lightning Strike deals 3 damage to any target." });

test("burn: goes to the face when nothing is worth killing, together when it finishes, and at low life", () => {
  for (let seed = 1; seed <= 3; seed++) {
    const { reason, winners, perSeat } = playGame([deck("Burn", [[C.mountain, 22], [strike, 38]]), deck("Idle", [[C.forest, 60]])], { seed, maxTurns: 24 });
    assert.deepEqual([reason, winners, perSeat[0].cardsCast], ["win", [0], 7]);
  }
  const state = quiet();
  state.players[0].hand = [];
  state.players[0].landsPlayed = 1;
  state.players[0].life = 2; // spells that cost no life stay castable
  state.players[1].life = 6;
  lands(state, 0, C.mountain, 4);
  put(state, 0, strike, "hand"); put(state, 0, strike, "hand");
  put(state, 1, C.angel); put(state, 1, C.centaur);
  const cast = chooseAction(viewFor(state, 0), 0, half);
  assert.deepEqual(cast?.type === "cast" && cast.targets, [{ kind: "seat", seat: 1 }], "two together are lethal");
  state.players[1].life = 7;
  const kill = chooseAction(viewFor(state, 0), 0, half);
  assert.equal(kill?.type === "cast" && kill.targets?.[0].kind, "card", "otherwise it takes the creature");
});

test("a wide attack goes past a lone blocker, but not into a losing race", () => {
  const state = quiet();
  state.players[0].hand = [];
  state.players[0].landsPlayed = 1;
  for (let i = 0; i < 5; i++) put(state, 0, C.elf);
  put(state, 1, C.centaur);
  const attack = () => { const action = chooseAction(viewFor(state, 0), 0, half); return action?.type === "declareAttackers" ? action.attacks.length : 0; };
  must(state, 0, { type: "setPhase", phase: "combat" });
  assert.ok(attack() >= 4);
  // Three more hitters that are tapped now swing back for the win.
  for (let i = 0; i < 3; i++) put(state, 1, C.centaur, "battlefield", { tapped: true });
  state.players[0].life = 6;
  assert.ok(attack() < 4);
});

test("two blockers team up on what neither can stop alone", () => {
  const state = table("duel", { kinds: ["human", "bot"] });
  const wurm = put(state, 0, C.wurm);
  put(state, 1, C.centaur); put(state, 1, C.centaur);
  must(state, 0, { type: "declareAttackers", attacks: [{ card: wurm.id, target: { kind: "seat", seat: 1 } }] });
  const block = chooseAction(viewFor(state, 1), 1, half);
  assert.equal(block?.type === "declareBlockers" && block.blocks.length, 2);
});

test("bots count what X stands for", () => {
  const state = quiet();
  state.players[0].hand = [];
  state.players[0].landsPlayed = 1;
  put(state, 0, card({ name: "Boss", type: "Creature — Goblin", pt: "3/3", text: "{T}: Create X 1/1 red Goblin creature tokens, where X is the number of Goblins you control." }));
  put(state, 0, C.goblin);
  put(state, 1, C.wurm); // No profitable attack for the token maker.
  for (let i = 0; i < 3; i++) playBotStep(state, applyInPlace, half);
  assert.equal(state.players[0].battlefield.length, 4);
});
