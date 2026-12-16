import test from "node:test";
import assert from "node:assert/strict";
import { parseReport } from "../src/dashboard/report.ts";
import { summarizeGames } from "../src/metrics.ts";
import type { GameResult } from "../src/types.ts";

const game: GameResult = {
  gameNumber: 1, seed: -1, status: "draw", winner: null, turns: null, elapsedMs: 240,
  peakRssKb: null, exitCode: 0, failureReason: null, stdoutPath: "/private/stdout.log", stderrPath: "/private/stderr.log",
  telemetryPath: null, telemetryEventCount: 0, telemetryEventCounts: {}, diagnostics: [], batchNumber: null,
};
const report = {
  schemaVersion: 1, primaryDeck: "C:\\private\\mono-green.dck", opponentDeck: "/private/dimir.dck",
  completedAt: "2026-08-23T00:00:00.000Z", games: [game], summary: summarizeGames([game]),
};

test("imports CLI summaries with no decisive games and omits local file paths", () => {
  const imported = parseReport(JSON.stringify(report));
  assert.equal(imported.primary, "mono green");
  assert.equal(imported.opponent, "dimir");
  assert.equal(imported.summary.primaryWinRate, null);
  assert.equal(imported.summary.drawnGames, 1);
  assert.equal(imported.games[0].seed, -1);
  assert.doesNotMatch(JSON.stringify(imported), /private/);
});

test("rejects malformed, unsupported and inconsistent reports", () => {
  assert.throws(() => parseReport("oops"), /as JSON/);
  assert.throws(() => parseReport(JSON.stringify({ ...report, schemaVersion: 2 })), /schema-version 1/);
  assert.throws(() => parseReport(JSON.stringify({ ...report, games: [] })), /schema-version 1/);
  assert.throws(() => parseReport(JSON.stringify({ ...report, games: [{ ...game, status: "unknown" }] })), /schema-version 1/);
});

test("derives results for early v1 reports without summaries, seeds or telemetry", () => {
  const completed = { gameNumber: 1, status: "completed", winner: "primary", turns: 8, elapsedMs: 514, failureReason: null };
  const earlierReport = { ...report, summary: undefined, games: [completed] };
  const imported = parseReport(JSON.stringify(earlierReport));
  assert.equal(imported.summary.primaryWinRate, 1);
  assert.equal(imported.summary.turns.p95, 8);
  assert.equal(imported.summary.diagnostics.count, 0);
  assert.equal(imported.summary.telemetry.eventCount, 0);
  assert.equal(imported.games[0].seed, null);
});

test("keeps per-game outcomes and telemetry authoritative when summaries lack details", () => {
  const withTelemetry = { ...game, telemetryPath: "/private/telemetry.json", telemetryEventCount: 1, telemetryEventCounts: { SPELL_CAST: 1 } };
  const imported = parseReport(JSON.stringify({ ...report, games: [withTelemetry], summary: { requestedGames: 1, primaryWinRate: 4 } }));
  assert.equal(imported.summary.primaryWinRate, null);
  assert.equal(imported.summary.telemetry.gamesWithTelemetry, 1);
  assert.equal(imported.summary.telemetry.byType.SPELL_CAST, 1);
  assert.doesNotMatch(JSON.stringify(imported), /private/);
  assert.throws(() => parseReport(JSON.stringify({ ...report, games: [{ ...game, elapsedMs: .5 }] })), /schema-version 1/);
});
