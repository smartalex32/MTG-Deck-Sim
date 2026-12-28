// Table presets and seat relationships (GitHub issue #8). Seats never move: the
// circle keeps its original order after eliminations.
import type { PlayerState, PresetId, Seat, TableRules } from "./types.ts";

export interface Preset {
  readonly id: PresetId;
  readonly label: string;
  readonly summary: string;
  readonly minSeats: number;
  readonly maxSeats: number;
  readonly defaultSeats: number;
  /** Players per team; 0 = no teams. */
  readonly teamSize: number;
  readonly life: number;
  readonly poison: number;
  /** 0 = no commander damage loss. */
  readonly commanderDamage: number;
}

export const PRESETS: Readonly<Record<PresetId, Preset>> = {
  duel: { id: "duel", label: "Duel", summary: "2 players, 20 life", minSeats: 2, maxSeats: 2, defaultSeats: 2, teamSize: 0, life: 20, poison: 10, commanderDamage: 0 },
  ffa: { id: "ffa", label: "Commander", summary: "2 to 6 players, 40 life", minSeats: 2, maxSeats: 6, defaultSeats: 4, teamSize: 0, life: 40, poison: 10, commanderDamage: 21 },
  "2hg": { id: "2hg", label: "Two-Headed Giant", summary: "2 teams of 2, 60 life per team", minSeats: 4, maxSeats: 4, defaultSeats: 4, teamSize: 2, life: 60, poison: 15, commanderDamage: 21 },
  "3hg": { id: "3hg", label: "Three-Headed Giant", summary: "2 teams of 3, 60 life per team", minSeats: 6, maxSeats: 6, defaultSeats: 6, teamSize: 3, life: 60, poison: 20, commanderDamage: 21 },
  pinnacle: { id: "pinnacle", label: "Pinnacle", summary: "5 players, 2 fixed opponents each", minSeats: 5, maxSeats: 5, defaultSeats: 5, teamSize: 0, life: 40, poison: 10, commanderDamage: 21 },
};

export const PRESET_IDS: readonly PresetId[] = ["duel", "ffa", "2hg", "3hg", "pinnacle"];
export const TEAM_NAMES: readonly string[] = ["Sun", "Moon"];

export function defaultRules(preset: PresetId, seats: number): TableRules {
  const { life, poison, commanderDamage } = PRESETS[preset];
  return { life, poison, commanderDamage, startingHand: 7, freeMulligan: seats > 2, autoSteps: true, consent: "ask" };
}

export function teamOf(preset: PresetId, seat: Seat): number | null {
  const { teamSize } = PRESETS[preset];
  return teamSize === 0 ? null : Math.floor(seat / teamSize);
}

export interface SeatTable {
  readonly preset: PresetId;
  readonly players: readonly Pick<PlayerState, "seat" | "team" | "eliminated" | "name">[];
}

/** Original opponents, including eliminated ones. In Pinnacle: the two seats that are not neighbours. */
export function opponentsOf(table: SeatTable, seat: Seat): Seat[] {
  const count = table.players.length;
  if (table.preset === "pinnacle") return [(seat + 2) % count, (seat + 3) % count];
  const team = table.players[seat]?.team ?? null;
  return table.players.filter((p) => p.seat !== seat && (team === null || p.team !== team)).map((p) => p.seat);
}

export function livingOpponents(table: SeatTable, seat: Seat): Seat[] {
  return opponentsOf(table, seat).filter((other) => !table.players[other].eliminated);
}

/** Other seats on the same team, including eliminated ones. */
export function teammatesOf(table: SeatTable, seat: Seat): Seat[] {
  const team = table.players[seat]?.team ?? null;
  return team === null ? [] : table.players.filter((p) => p.seat !== seat && p.team === team).map((p) => p.seat);
}

/** The seats directly left and right in the original circle. */
export function neighboursOf(table: SeatTable, seat: Seat): Seat[] {
  const count = table.players.length;
  return [...new Set([(seat + count - 1) % count, (seat + 1) % count])].filter((other) => other !== seat);
}

export function seatLabel(table: SeatTable, seat: Seat): string {
  const player = table.players[seat];
  return player ? player.name || `Player ${seat + 1}` : "Nobody";
}

/** The living seats that take the current turn together. */
export function activeSeats(table: SeatTable & { readonly active: Seat }): Seat[] {
  const team = table.players[table.active].team;
  return table.players
    .filter((p) => !p.eliminated && (team === null ? p.seat === table.active : p.team === team))
    .map((p) => p.seat);
}

/** Seats that share a life total with this one, itself included. */
export function groupOf(table: SeatTable, seat: Seat): Seat[] {
  return [seat, ...teammatesOf(table, seat)];
}
