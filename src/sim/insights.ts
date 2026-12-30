// Match the sampling windows and problem definitions in game/simulate.ts.
// No imports of table state or executable dependencies on the table simulator.
import type { GameResult, OutcomeTotals, Problem, SeatStats } from "../game/simulate.ts";
import { costSize, manaCapacity, solve } from "../game/mana.ts";
import type { Game } from "./game.ts";
import type { Seat } from "./model.ts";
import { quote, sources } from "./mana.ts";

type End = "life" | "commander damage" | "library" | "poison" | "effect";
export interface SimSeatStats extends SeatStats {
  ownTurns: number;
  eliminatedBy: End | null;
  removed: number;
  lostToRemoval: number;
  board: {
    creatures: number;
    power: number;
    lands: number;
    tokens: number;
    life: number;
  };
}
export interface SimResult extends GameResult {
  /** Equal-strength reference for comparing a seat's observed win rate. */
  baselineWinRate: number;
  perSeat: SimSeatStats[];
  limit?: string;
}
export class Observations {
  eliminatedBy: End | null = null;
  atElimination?: SimSeatStats;
  damage = 0;
  removed = 0;
  lostToRemoval = 0;
  lastCast = 0;
  commanderTurn: number | null = null;
  spent = 0;
  refilled = false;
  private colors = 0;
  private lands: number | null = null;
  private flood = false;
  private missed = 0;
  private idle = 0;
  private empty: number | null = null;
  private casts: number | null = null;
  private d5?: number;
  private d8?: number;
  private available = 0;
  private unspent = 0;
  private payable: Record<string, number> = Object.create(null);
  private held: Record<string, number> = Object.create(null);
  private previous = new Set<number>();
  private stuck = new Set<string>();
  main(g: Game, p: Seat) {
    this.refilled ||= p.Hand.length > 1;
    if (this.colors >= 2) return;
    for (const c of p.Hand) {
      if (c.is("Land") || c.def.cost.noCost || c.def.cost.invalid) continue;
      const choices = sources(g, p, c),
        cost = c.def.cost.mana;
      if (
        costSize(cost) <= manaCapacity(p.pool, choices) &&
        !solve(cost, p.pool, choices)
      ) {
        this.colors++;
        break;
      }
    }
  }
  end(g: Game, p: Seat) {
    // Count successful land plays, including extra drops, once per turn.
    const played = p.landsPlayedThisTurn;
    const t = p.stats.t;
    if (!played && t <= 5) this.missed++;
    if (!played && t >= 4 && this.lastCast !== g.turn) this.idle++;
    if (t === 3) this.casts = p.stats.cast.length;
    if (t === 4)
      this.lands = g.field.filter((c) => c.ctrl === p && c.is("Land")).length;
    if (t === 5) this.d5 = this.damage;
    if (t === 8) this.d8 = this.damage;
    if (t >= 6 && !this.flood) {
      const seen = [
        ...p.Hand,
        ...p.Graveyard,
        ...p.Exile,
        ...g.field.filter((c) => c.ctrl === p),
      ].filter((c) => !c.token);
      this.flood =
        seen.length >= 12 &&
        seen.filter((c) => c.is("Land")).length > seen.length * 0.6;
    }
    if (!this.refilled && p.stats.hand.at(-1) === 0) this.empty ??= t - 1;
    this.refilled = false;
    if (t >= 3 && t <= 8) {
      const left = manaCapacity(p.pool, sources(g, p));
      this.available += left + this.spent;
      this.unspent += left;
    }
    this.spent = 0;
    const unused = new Set<number>();
    for (const c of p.Hand) {
      if (c.is("Land") || !quote(g, p, c)) continue;
      const held =
        c.is("Instant") ||
        c.has("Flash") ||
        (c.is("Legendary") &&
          g.field.some((x) => x.ctrl === p && x.def === c.def));
      const counts = held ? this.held : this.payable;
      const name = c.def.printedName ?? c.def.name;
      counts[name] = (counts[name] ?? 0) + 1;
      if (!held) {
        unused.add(c.physical);
        if (this.previous.has(c.physical)) this.stuck.add(name);
      }
    }
    this.previous = unused;
  }
  finish(g: Game, p: Seat): SimSeatStats {
    if (this.atElimination) return this.atElimination;
    const issues: Problem[] = [];
    if (this.lands !== null && this.lands < 3) issues.push("short");
    if (this.flood) issues.push("flood");
    if (this.colors >= 2) issues.push("color");
    if (this.empty !== null) issues.push("empty");
    if (this.casts !== null && this.casts < (p.deck.commander ? 1 : 2))
      issues.push("slow");
    if (this.stuck.size) issues.push("stuck");
    const board = { creatures: 0, power: 0, lands: 0, tokens: 0, life: p.life };
    for (const c of g.field)
      if (c.ctrl === p) {
        if (c.creature) {
          board.creatures++;
          board.power += Math.max(0, c.power);
        }
        if (c.token) board.tokens++;
        if (c.is("Land")) board.lands++;
      }
    return {
      ownTurns: p.stats.t,
      mulligans: p.mulligans,
      landsByTurn4: this.lands,
      commanderTurn: this.commanderTurn,
      damageDealt: this.damage,
      cardsCast: p.stats.cast.length,
      colorScrew: this.colors >= 2,
      manaScrew: issues.includes("short"),
      flood: this.flood,
      missedLandDrops: this.missed,
      handSizes: p.stats.hand,
      emptyTurn: this.empty,
      castsByTurn3: this.casts,
      idleTurns: this.idle,
      unspentMana: this.available ? this.unspent / this.available : null,
      damageByTurn5: this.d5 ?? this.damage,
      damageByTurn8: this.d8 ?? this.damage,
      payable: this.payable,
      held: this.held,
      stuckCards: [...this.stuck],
      problems: issues,
      eliminatedBy: this.eliminatedBy,
      removed: this.removed,
      lostToRemoval: this.lostToRemoval,
      board,
    };
  }
}
export function summarize(g: Game, status: string): SimResult {
  const living = g.players.filter((p) => !p.lost);
  const winners =
    status === "completed" && living.length === 1 ? [living[0].id] : [];
  return {
    winners,
    baselineWinRate: 1 / g.players.length,
    turns: Math.min(g.maxTurns, g.turn),
    reason:
      status === "completed"
        ? winners.length
          ? "win"
          : "draw"
        : status === "limit turns"
          ? "turn limit"
          : "stuck",
    ...(status === "completed" ? {} : { limit: status }),
    refused: 0,
    perSeat: g.players.map((p) => p.observations.finish(g, p)),
  };
}

/** Observed win rate when each problem occurred, for a fixed seat.
 * Positive shortfalls mean wins were less common than the equal-seat rate.
 * These associations are descriptive. A single loss can have several flags. */
export function lossInsights(
  ...input:
    | [results: readonly SimResult[], seat: number]
    | [totals: { won: OutcomeTotals; lost: OutcomeTotals; baselineWinRate: number }]
) {
  const counts = new Map<
    Problem,
    { games: number; wins: number; expected: number }
  >();
  // Browser history retains per-problem win/loss counts, not individual games.
  // Each run uses a single table size, including when pooling repeated opponents.
  if (input.length === 1) {
    const { won, lost, baselineWinRate } = input[0];
    for (const problem of Object.keys(won.problems) as Problem[]) {
      const wins = won.problems[problem];
      const games = wins + lost.problems[problem];
      if (games) counts.set(problem, { games, wins, expected: games * baselineWinRate });
    }
  } else {
    const [results, seat] = input;
    for (const game of results) {
      if (game.winners.length !== 1 || !game.perSeat[seat]) continue;
      for (const problem of game.perSeat[seat].problems) {
        const row = counts.get(problem) ?? { games: 0, wins: 0, expected: 0 };
        row.games++;
        row.wins += Number(game.winners[0] === seat);
        row.expected += game.baselineWinRate;
        counts.set(problem, row);
      }
    }
  }
  return [...counts]
    .map(([problem, { games, wins, expected }]) => ({
      problem,
      games,
      wins,
      winRate: wins / games,
      baselineWinRate: expected / games,
      shortfall: (expected - wins) / games,
    }))
    .sort((a, b) => b.shortfall - a.shortfall);
}
