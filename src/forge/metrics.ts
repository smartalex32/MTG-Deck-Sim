import type { GameResult, SimulationSummary } from "./types.ts";
import type { TelemetryEventType } from "./telemetry.ts";

export const telemetryEventTypes: readonly TelemetryEventType[] = [
  "TURN_STARTED", "MULLIGAN", "LAND_PLAYED", "SPELL_CAST", "ABILITY_ACTIVATED", "COMBAT_DAMAGE", "LIFE_CHANGED", "CARD_TO_GRAVEYARD",
];

export type GameForSummary = Pick<GameResult, "status" | "winner" | "turns" | "elapsedMs" | "telemetryEventCounts" | "telemetryEventCount" | "telemetryPath" | "diagnostics">;

/** Produces stable, presentation-independent metrics from a simulation run. */
export function summarizeGames(games: readonly GameForSummary[]): SimulationSummary {
  const completed = games.filter((game) => game.status === "completed");
  const durations = games.map((game) => game.elapsedMs);
  const turns = completed.flatMap((game) => game.turns === null ? [] : [game.turns]);
  const telemetryByType = Object.fromEntries(telemetryEventTypes.map((type) => [type, 0])) as Record<TelemetryEventType, number>;
  for (const game of games) {
    for (const [type, count] of Object.entries(game.telemetryEventCounts)) {
      telemetryByType[type as TelemetryEventType] += count;
    }
  }
  const primaryWins = completed.filter((game) => game.winner === "primary").length;
  const opponentWins = completed.filter((game) => game.winner === "opponent").length;
  const decisiveGames = primaryWins + opponentWins;
  const diagnostics = games.flatMap((game) => game.diagnostics);
  return {
    requestedGames: games.length,
    completedGames: completed.length,
    drawnGames: games.filter((game) => game.status === "draw").length,
    timedOutGames: games.filter((game) => game.status === "timed_out").length,
    failedGames: games.filter((game) => game.status === "failed").length,
    primaryWins,
    opponentWins,
    completionRate: rate(completed.length, games.length),
    primaryWinRate: rate(primaryWins, decisiveGames),
    elapsedMs: distribution(durations),
    turns: distribution(turns),
    telemetry: {
      gamesWithTelemetry: games.filter((game) => game.telemetryPath !== null).length,
      eventCount: games.reduce((sum, game) => sum + game.telemetryEventCount, 0),
      byType: telemetryByType,
    },
    diagnostics: {
      count: diagnostics.length,
      cardScriptWarningCount: diagnostics.filter((diagnostic) => diagnostic.code === "CARD_SCRIPT_MISSING_SVAR").length,
      affectedCards: [...new Set(diagnostics.flatMap((diagnostic) => diagnostic.card === null ? [] : [diagnostic.card]))].sort(),
    },
  };
}

function distribution(values: readonly number[]): SimulationSummary["elapsedMs"] {
  if (values.length === 0) return { average: null, p50: null, p95: null };
  const sorted = [...values].sort((left, right) => left - right);
  return {
    average: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
  };
}

function percentile(sorted: readonly number[], percentileValue: number): number {
  return sorted[Math.ceil(percentileValue * sorted.length) - 1];
}

function rate(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : Number((numerator / denominator).toFixed(4));
}
