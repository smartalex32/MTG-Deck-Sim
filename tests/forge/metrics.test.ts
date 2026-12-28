import test from "node:test";
import assert from "node:assert/strict";
import { summarizeGames } from "../../src/forge/metrics.ts";
import type { GameResult } from "../../src/forge/types.ts";

function game(overrides: Partial<GameResult>): GameResult {
  return {
    gameNumber: 1, seed: 1, status: "completed", winner: "primary", turns: 5, elapsedMs: 1000,
    peakRssKb: null, exitCode: 0, failureReason: null, stdoutPath: "stdout.log", stderrPath: "stderr.log",
    telemetryPath: "telemetry.json", telemetryEventCount: 2, telemetryEventCounts: { SPELL_CAST: 2 },
    diagnostics: [], batchNumber: null,
    ...overrides,
  };
}

test("summarizes outcomes, distributions, and telemetry coverage", () => {
  const summary = summarizeGames([
    game({ gameNumber: 1, elapsedMs: 1000, turns: 5, telemetryEventCounts: { SPELL_CAST: 2 } }),
    game({ gameNumber: 2, winner: "opponent", elapsedMs: 2000, turns: 7, telemetryEventCounts: { LAND_PLAYED: 4 } }),
    game({ gameNumber: 3, status: "timed_out", winner: null, turns: null, elapsedMs: 3000, telemetryPath: null, telemetryEventCount: 0, telemetryEventCounts: {} }),
  ]);
  assert.deepEqual(summary, {
    requestedGames: 3, completedGames: 2, drawnGames: 0, timedOutGames: 1, failedGames: 0,
    primaryWins: 1, opponentWins: 1, completionRate: 0.6667, primaryWinRate: 0.5,
    elapsedMs: { average: 2000, p50: 2000, p95: 3000 },
    turns: { average: 6, p50: 5, p95: 7 },
    telemetry: {
      gamesWithTelemetry: 2, eventCount: 4,
      byType: { TURN_STARTED: 0, MULLIGAN: 0, LAND_PLAYED: 4, SPELL_CAST: 2, ABILITY_ACTIVATED: 0, COMBAT_DAMAGE: 0, LIFE_CHANGED: 0, CARD_TO_GRAVEYARD: 0 },
    },
    diagnostics: { count: 0, cardScriptWarningCount: 0, affectedCards: [] },
  });
});
