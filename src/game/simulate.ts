// Bot games without a table: whole matches between decks, and solo draws of one deck.
import type { GameDeckCopy } from "../deck/types.ts";
import { isKeepable, playBotStep } from "./bot.ts";
import { activationCost, applyInPlace, createGame } from "./engine.ts";
import { castableFaces, castCost, costSize, instantSpeed, manaCapacity, manaSources, parseCost, payment, solve } from "./mana.ts";
import { activeSeats, groupOf } from "./presets.ts";
import { faceOf, landRules } from "./table.ts";
import { faceInfo, isType } from "./text.ts";
import type { CardId, GameState, PresetId, Seat } from "./types.ts";

/* ---------- one game ---------- */

export interface GameOptions {
  readonly preset?: PresetId;
  readonly seed: number;
  /** Turns of all players together. */
  readonly maxTurns?: number;
}

export interface SeatStats {
  readonly mulligans: number;
  /** Lands on the battlefield at the end of this player's 4th turn; null when the game ended sooner. */
  readonly landsByTurn4: number | null;
  /** This player's own turn on which a commander was first cast. */
  readonly commanderTurn: number | null;
  /** Life other players lost to this player. */
  readonly damageDealt: number;
  readonly cardsCast: number;
  /** Two or more first main phases began with a card in hand that only missed the right color. */
  readonly colorScrew: boolean;
  /** Fewer than 3 lands at the end of turn 4. */
  readonly manaScrew: boolean;
  /** From turn 6 on, more than 60% of the cards seen were lands. */
  readonly flood: boolean;
  readonly missedLandDrops: number;
  /** End of each completed own turn, starting with turn one. */
  readonly handSizes: readonly number[];
  readonly emptyTurn: number | null;
  readonly castsByTurn3: number | null;
  readonly idleTurns: number;
  /** Untapped capacity / (capacity left + spell and ability costs) on own turns 3–8. */
  readonly unspentMana: number | null;
  /** Cumulative damage through that turn or the end of the game, whichever came first. */
  readonly damageByTurn5: number;
  readonly damageByTurn8: number;
  /** Card-turns with mana to pay, separating likely deliberate holds. */
  readonly payable: Readonly<Record<string, number>>;
  readonly held: Readonly<Record<string, number>>;
  readonly stuckCards: readonly string[];
  readonly problems: readonly Problem[];
}

export interface GameResult {
  /** Winning seats; empty for a draw or an unfinished game. */
  readonly winners: readonly Seat[];
  readonly turns: number;
  readonly reason: "win" | "draw" | "turn limit" | "stuck";
  /** Actions the table refused; 0 in a healthy game. */
  readonly refused: number;
  readonly perSeat: readonly SeatStats[];
}

const defaultPreset = (decks: readonly GameDeckCopy[]): PresetId => (decks.length === 2 && decks.every((deck) => deck.commanders.length === 0) ? "duel" : "ffa");

/** Small seeded generator for bot choices, separate from the game's own. */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function botGame(decks: readonly GameDeckCopy[], preset: PresetId, seed: number): GameState {
  return createGame({ id: "sim", preset, seed, organizer: 0, players: decks.map((deck, i) => ({ name: `Bot ${i + 1}`, kind: "bot", deck })) });
}

const MAX_STEPS = 30_000;

export function playGame(decks: readonly GameDeckCopy[], { preset = defaultPreset(decks), seed, maxTurns = 60 * decks.length }: GameOptions): GameResult {
  const state = botGame(decks, preset, seed);
  const rng = randomFrom(seed);
  const stats = decks.map(newStats);
  const bots = { seats: decks.map((_, seat) => seat) };
  const life = decks.map(() => 0);
  const teams = decks.map((_, seat) => groupOf(state, seat));
  const perform: typeof applyInPlace = (table, seat, action) => {
    // Sample before cleanup resets lands and untaps the next player. End-step draws have resolved.
    if (action.type === "endTurn") for (const active of activeSeats(table)) endTurn(table, active, stats[active]);
    const own = stats[seat];
    if ((action.type !== "cast" && action.type !== "activate") || action.free ||
        own.turns < 3 || own.turns > 8 || !teams[seat].includes(table.active)) return applyInPlace(table, seat, action);
    // Read costs before a cast changes zones, discounts and commander tax.
    const card = table.cards[action.card];
    const cost = action.type === "cast" ? castCost(table, card, action.face, action.x, action.kicked)
      : parseCost(activationCost(action.text, table.defs[card.defId].name, action.x ?? 0).mana, action.x);
    const result = applyInPlace(table, seat, action);
    if (result.ok && cost) own.spent += costSize(cost);
    return result;
  };
  let refused = 0;
  let stuck = false;
  let started = 0;
  let ended = 0;

  for (let steps = 0; state.status !== "finished" && state.turn <= maxTurns; steps++) {
    const { turn } = state;
    if (state.phase === "main1" && started !== turn) {
      started = turn;
      for (const seat of activeSeats(state)) {
        const own = stats[seat];
        own.turns++;
        if (own.offColor < 2 && state.players[seat].hand.length && handNow(state, seat, true).offColor) own.offColor++;
      }
    }
    if (state.phase === "end" && ended !== turn) {
      ended = turn;
      for (const seat of activeSeats(state)) {
        if (stats[seat].turns === 4) stats[seat].landsByTurn4 = landsOf(state, seat);
        if (stats[seat].turns >= 6) stats[seat].flood ||= floods(state, seat);
      }
    }
    for (const p of state.players) {
      life[p.seat] = p.life;
      // Drawing back up breaks the streak even if both cards get played this turn.
      if (p.hand.length > 1 && teams[p.seat].includes(state.active)) stats[p.seat].refilled = true;
    }
    const done = steps < MAX_STEPS ? playBotStep(state, perform, rng, bots) : null;
    if (!done) { stuck = true; break; }
    refused += done.refused;
    const { seat, action } = done;
    if (action.type === "cast") {
      stats[seat].cardsCast++;
      stats[seat].lastCast = turn;
      const spell = state.stack[state.stack.length - 1]?.cardId;
      if (spell && state.cards[spell]?.isCommander) stats[seat].commanderTurn ??= stats[seat].turns;
    }
    // Teammates share one total, so only the first of a team counts.
    for (const p of state.players) if (p.life < life[p.seat] && !teams[seat].includes(p.seat) && teams[p.seat].every((s) => s >= p.seat)) stats[seat].damageDealt += life[p.seat] - p.life;
  }

  const winners = state.outcome?.kind === "win" ? state.outcome.seats : [];
  return {
    winners, turns: Math.min(state.turn, maxTurns), refused,
    reason: state.outcome?.kind ?? (stuck ? "stuck" : "turn limit"),
    perSeat: stats.map((own, seat) => {
      const issues = problems(own, preset !== "duel");
      return {
        mulligans: state.players[seat].mulligans, landsByTurn4: own.landsByTurn4, commanderTurn: own.commanderTurn, damageDealt: own.damageDealt, cardsCast: own.cardsCast,
        colorScrew: issues.includes("color"), manaScrew: issues.includes("short"), flood: own.flood,
        missedLandDrops: own.missedLandDrops, handSizes: own.handSizes, emptyTurn: own.emptyTurn, castsByTurn3: own.castsByTurn3, idleTurns: own.idleTurns,
        unspentMana: own.available ? own.unspent / own.available : null,
        damageByTurn5: own.damageByTurn5 ?? own.damageDealt, damageByTurn8: own.damageByTurn8 ?? own.damageDealt,
        payable: own.payable, held: own.held, stuckCards: [...own.stuckCards], problems: issues,
      };
    }),
  };
}

function newStats() {
  return {
    turns: 0, landsByTurn4: null as number | null, commanderTurn: null as number | null, damageDealt: 0, cardsCast: 0, offColor: 0, flood: false,
    missedLandDrops: 0, handSizes: [] as number[], emptyTurn: null as number | null, refilled: false, lastCast: 0, castsByTurn3: null as number | null, idleTurns: 0,
    spent: 0, available: 0, unspent: 0, damageByTurn5: null as number | null, damageByTurn8: null as number | null,
    payable: Object.create(null) as Record<string, number>, held: Object.create(null) as Record<string, number>,
    previous: [] as CardId[], stuckCards: new Set<string>(),
  };
}
type Stats = ReturnType<typeof newStats>;

function endTurn(state: GameState, seat: Seat, own: Stats) {
  const player = state.players[seat];
  const turn = own.turns;
  if (!player.landsPlayed && turn <= 5) own.missedLandDrops++;
  if (!player.landsPlayed && turn >= 4 && own.lastCast !== state.turn) own.idleTurns++;
  if (turn === 3) own.castsByTurn3 = own.cardsCast;
  if (turn === 5) own.damageByTurn5 = own.damageDealt;
  if (turn === 8) own.damageByTurn8 = own.damageDealt;
  if (!own.refilled && own.handSizes.at(-1) === 0) own.emptyTurn ??= turn - 1;
  own.refilled = false;
  own.handSizes.push(player.hand.length);

  const measureMana = turn >= 3 && turn <= 8;
  if (!measureMana && !player.hand.length) { own.previous = []; return; }
  const sources = manaSources(state, seat);
  if (measureMana) {
    const left = manaCapacity(player.mana, sources);
    own.unspent += left;
    own.available += left + own.spent;
    own.spent = 0;
  }
  const unused: CardId[] = [];
  for (const id of player.hand) {
    const card = state.cards[id];
    const def = state.defs[card.defId];
    for (const face of castableFaces(state, card)) {
      // The bot needs X >= 1 to make a play.
      const printed = def.faces[face];
      const cost = castCost(state, card, face, printed.manaCost.includes("{X}") ? 1 : 0);
      if (!cost || !payment(player, cost, sources)) continue;
      const held = instantSpeed(state, card, face) || (faceInfo(printed, def).types.has("legendary")
        && player.battlefield.some((other) => faceOf(state, state.cards[other]).name === printed.name));
      const counts = held ? own.held : own.payable;
      counts[def.name] = (counts[def.name] ?? 0) + 1;
      if (!held) {
        unused.push(id);
        if (own.previous.includes(id)) own.stuckCards.add(def.name);
      }
      break;
    }
  }
  own.previous = unused;
}

export type Problem = "short" | "flood" | "color" | "empty" | "slow" | "stuck";

/**
 * Overlapping signs, not causes. Reuse the table's land and color checks (under three lands
 * on turn four, >60% lands among 12+ cards seen from turn six, wrong colors twice).
 * An empty hand must stay at 0–1 cards throughout the next own turn. By turn three a 60-card
 * deck wants two spells, Commander one. The same payable card must sit through consecutive
 * turn ends to count as stuck. Ignore instants, flash and legends already in play.
 */
function problems(own: Stats, commander: boolean): Problem[] {
  const found: Problem[] = [];
  if (own.landsByTurn4 !== null && own.landsByTurn4 < 3) found.push("short");
  if (own.flood) found.push("flood");
  if (own.offColor >= 2) found.push("color");
  if (own.emptyTurn !== null) found.push("empty");
  if (own.castsByTurn3 !== null && own.castsByTurn3 < (commander ? 1 : 2)) found.push("slow");
  if (own.stuckCards.size) found.push("stuck");
  return found;
}

const landsOf = (state: GameState, seat: Seat): number => state.players[seat].battlefield.filter((id) => isType(state, state.cards[id], "land")).length;

function floods(state: GameState, seat: Seat): boolean {
  const { hand, battlefield, graveyard, exile } = state.players[seat];
  const seen = [...hand, ...battlefield, ...graveyard, ...exile].filter((id) => !state.cards[id].isToken);
  return seen.length >= 12 && seen.filter((id) => isType(state, state.cards[id], "land")).length > seen.length * 0.6;
}

/** Spells in hand, how many can be paid right now, and whether colors are what is missing. */
function handNow(state: GameState, seat: Seat, colorOnly = false): { spells: number; castable: number; offColor: boolean } {
  const player = state.players[seat];
  const sources = manaSources(state, seat);
  const capacity = manaCapacity(player.mana, sources);
  let spells = 0;
  let castable = 0;
  let offColor = false;
  for (const id of player.hand) {
    const card = state.cards[id];
    const costs = castableFaces(state, card).flatMap((face) => castCost(state, card, face) ?? []);
    if (costs.length === 0) continue;
    const enough = costs.some((cost) => costSize(cost) <= capacity);
    if (colorOnly && !enough) continue;
    spells++;
    if (costs.some((cost) => solve(cost, player.mana, sources))) castable++;
    else if (enough) {
      offColor = true;
      if (colorOnly) break;
    }
  }
  return { spells, castable, offColor };
}

/* ---------- matches ---------- */

/** 95% Wilson score interval for `wins` out of `games`, as fractions. */
export function wilson(wins: number, games: number): [low: number, high: number] {
  if (games === 0) return [0, 1];
  const z = 1.959964;
  const p = wins / games;
  const width = 1 + (z * z) / games;
  const middle = p + (z * z) / (2 * games);
  const spread = z * Math.sqrt((p * (1 - p)) / games + (z * z) / (4 * games * games));
  return [Math.max(0, (middle - spread) / width), Math.min(1, (middle + spread) / width)];
}

/** Keep denominators with sums: a stopped match or a game ending before turn five
 * must not contribute a zero when we combine several opponents. */
const sample = () => ({ sum: 0, count: 0 });
export function outcomeTotals() {
  return {
    games: 0,
    /** Games that showed none of the problems. */
    clear: 0,
    problems: { short: 0, flood: 0, color: 0, empty: 0, slow: 0, stuck: 0 },
    stuckCards: Object.create(null) as Record<string, number>,
    metrics: {
      missedLandDrops: sample(), castsByTurn3: sample(), handByTurn5: sample(), handByTurn8: sample(), emptyTurn: sample(),
      unspentMana: sample(), idleTurns: sample(), damageByTurn5: sample(), damageByTurn8: sample(),
    },
  };
}

export type OutcomeTotals = ReturnType<typeof outcomeTotals>;
export type Metric = keyof OutcomeTotals["metrics"];

function addGame(totals: OutcomeTotals, own: SeatStats) {
  totals.games++;
  if (!own.problems.length) totals.clear++;
  for (const problem of own.problems) totals.problems[problem]++;
  for (const name of own.stuckCards) totals.stuckCards[name] = (totals.stuckCards[name] ?? 0) + 1;
  const add = (key: Metric, value: number | null | undefined) => {
    if (value == null) return;
    totals.metrics[key].sum += value;
    totals.metrics[key].count++;
  };
  add("missedLandDrops", own.missedLandDrops);
  add("castsByTurn3", own.castsByTurn3);
  add("handByTurn5", own.handSizes[4]);
  add("handByTurn8", own.handSizes[7]);
  add("emptyTurn", own.emptyTurn);
  add("unspentMana", own.unspentMana);
  add("idleTurns", own.handSizes.length >= 4 ? own.idleTurns : null);
  add("damageByTurn5", own.damageByTurn5);
  add("damageByTurn8", own.damageByTurn8);
}

export interface DeckSummary {
  /** Absent on results saved before the win/loss breakdown. */
  readonly outcomes?: { won: OutcomeTotals; lost: OutcomeTotals };
  readonly wins: number;
  readonly interval: [low: number, high: number];
  readonly averages: {
    readonly mulligans: number;
    readonly landsByTurn4: number | null;
    readonly commanderTurn: number | null;
    readonly damageDealt: number;
  };
  /** Fractions of games. */
  readonly colorScrew: number;
  readonly manaScrew: number;
  readonly flood: number;
}

export interface MatchSummary {
  readonly games: number;
  readonly draws: number;
  /** Games that hit the turn limit or got stuck. */
  readonly unfinished: number;
  readonly averageTurns: number;
  readonly decks: readonly DeckSummary[];
}

const mean = (values: readonly number[]): number => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);
const meanOf = (values: readonly (number | null)[]): number | null => {
  const known = values.filter((value) => value !== null);
  return known.length === 0 ? null : mean(known);
};

export function aggregate(results: readonly GameResult[], deckCount: number): MatchSummary {
  return {
    games: results.length,
    draws: results.filter((r) => r.reason === "draw").length,
    unfinished: results.filter((r) => r.reason === "turn limit" || r.reason === "stuck").length,
    averageTurns: mean(results.map((r) => r.turns)),
    decks: Array.from({ length: deckCount }, (_, deck) => {
      const outcomes = { won: outcomeTotals(), lost: outcomeTotals() };
      for (const game of results) {
        if (game.reason === "win") addGame(game.winners.includes(deck) ? outcomes.won : outcomes.lost, game.perSeat[deck]);
      }
      const wins = outcomes.won.games;
      const own = results.map((r) => r.perSeat[deck]);
      const share = (test: (stats: SeatStats) => boolean) => mean(own.map((stats) => (test(stats) ? 1 : 0)));
      return {
        outcomes, wins, interval: wilson(wins, results.length),
        averages: {
          mulligans: mean(own.map((s) => s.mulligans)), landsByTurn4: meanOf(own.map((s) => s.landsByTurn4)), commanderTurn: meanOf(own.map((s) => s.commanderTurn)),
          damageDealt: mean(own.map((s) => s.damageDealt)),
        },
        colorScrew: share((s) => s.colorScrew), manaScrew: share((s) => s.manaScrew), flood: share((s) => s.flood),
      };
    }),
  };
}

/** The seed of game `index`, so single games of a match can be played again. */
export const gameSeed = (seed: number, index: number): number => seed + index * 7919;

/** Plays a whole match at once. `onProgress` may return false to stop early. */
export function simulateMatch(
  decks: readonly GameDeckCopy[], games: number, seed: number, onProgress?: (done: number, total: number) => boolean | void, options: Omit<GameOptions, "seed"> = {},
): MatchSummary {
  const results: GameResult[] = [];
  for (let i = 0; i < games; i++) {
    results.push(playGame(decks, { ...options, seed: gameSeed(seed, i) }));
    if (onProgress?.(i + 1, games) === false) break;
  }
  return aggregate(results, decks.length);
}

/* ---------- goldfish ---------- */

const GOLDFISH_TURNS = 10;

export interface GoldfishRun {
  readonly keepable: boolean;
  readonly mulligans: number;
  readonly firstPlay: number | null;
  readonly commanderTurn: number | null;
  /** Index 0 = turn 1. */
  readonly lands: readonly number[];
  readonly manaSpent: readonly number[];
  /** Share of spells in hand that could be paid for after the land drop; null with no spells in hand. */
  readonly castable: readonly (number | null)[];
}

export interface GoldfishReport {
  readonly runs: number;
  /** Share of first seven-card hands worth keeping. */
  readonly keepable: number;
  readonly averageMulligans: number;
  /** Average turn of the first spell cast; null when none was. */
  readonly firstPlay: number | null;
  /** Index 0 = turn 1: share of runs that first cast a commander on that turn. */
  readonly commanderTurns: readonly number[];
  /** Share of runs that never cast it within the turns played. */
  readonly commanderNever: number;
  readonly lands: readonly number[];
  readonly manaSpent: readonly number[];
  readonly castable: readonly (number | null)[];
}

const SOLO = { seats: [0] };

/** One solo game: the real engine and bot against an opponent who does nothing. */
export function goldfishRun(deck: GameDeckCopy, seed: number): GoldfishRun {
  const nobody: GameDeckCopy = { ...deck, name: "Nobody", commanders: [], main: [], side: [] };
  const state = botGame([deck, nobody], "ffa", seed);
  const rng = randomFrom(seed);
  const keepable = isKeepable(state.players[0].hand.map((id) => state.defs[state.cards[id].defId]), 0);
  let firstPlay: number | null = null;
  let commanderTurn: number | null = null;
  const lands: number[] = [];
  const manaSpent: number[] = [];
  const castable: (number | null)[] = [];
  let turn = 0;
  let spent = 0;
  let measured = false;

  for (let steps = 0; steps < MAX_STEPS && turn <= GOLDFISH_TURNS; steps++) {
    if (state.status === "mulligan") {
      if (!state.players[1].kept) applyInPlace(state, 1, { type: "keep", bottom: [] });
      else if (!playBotStep(state, applyInPlace, rng, SOLO)) break;
      if (state.turn > 0 && state.active === 0) turn = 1;
      continue;
    }
    if (state.active !== 0) {
      applyInPlace(state, 1, { type: "endTurn" });
      turn++;
      spent = 0;
      measured = false;
      continue;
    }
    const me = state.players[0];
    const landWaiting = me.landsPlayed < landRules(state, 0).drops && me.hand.some((id) => isType(state, state.cards[id], "land"));
    if (state.phase === "main1" && !measured && !landWaiting) {
      measured = true;
      const { spells, castable: payable } = handNow(state, 0);
      castable.push(spells === 0 ? null : payable / spells);
    }
    const done = playBotStep(state, applyInPlace, rng, SOLO);
    if (!done || me.eliminated) break;
    if (done.action.type === "cast") {
      const spell = state.cards[state.stack[state.stack.length - 1].cardId!];
      spent += state.defs[spell.defId].cmc + (done.action.x ?? 0) + (spell.isCommander ? (spell.commanderCasts - 1) * 2 : 0);
      firstPlay ??= turn;
      if (spell.isCommander) commanderTurn ??= turn;
    }
    if (state.active !== 0) {
      lands.push(landsOf(state, 0));
      manaSpent.push(spent);
    }
  }
  return { keepable, mulligans: state.players[0].mulligans, firstPlay, commanderTurn, lands, manaSpent, castable };
}

export function goldfishReport(runs: readonly GoldfishRun[]): GoldfishReport {
  const turns = Array.from({ length: GOLDFISH_TURNS }, (_, i) => i);
  const share = (count: number) => (runs.length ? count / runs.length : 0);
  return {
    runs: runs.length, keepable: share(runs.filter((r) => r.keepable).length), averageMulligans: mean(runs.map((r) => r.mulligans)), firstPlay: meanOf(runs.map((r) => r.firstPlay)),
    commanderTurns: turns.map((i) => share(runs.filter((r) => r.commanderTurn === i + 1).length)), commanderNever: share(runs.filter((r) => r.commanderTurn === null).length),
    lands: turns.map((i) => mean(runs.flatMap((r) => r.lands[i] ?? []))), manaSpent: turns.map((i) => mean(runs.flatMap((r) => r.manaSpent[i] ?? []))),
    castable: turns.map((i) => meanOf(runs.map((r) => r.castable[i] ?? null))),
  };
}

export function goldfish(deck: GameDeckCopy, runs: number, seed: number): GoldfishReport {
  return goldfishReport(Array.from({ length: runs }, (_, i) => goldfishRun(deck, gameSeed(seed, i))));
}
