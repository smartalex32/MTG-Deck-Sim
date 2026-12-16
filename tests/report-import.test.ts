import test from "node:test";
import assert from "node:assert/strict";
import {
  FORGE_BUILD_NOT_RECORDED,
  groupImportedReports,
  maxReportBytes,
  parseReport,
  sanitizeForgeJarLabel,
  validateReportFileSize,
} from "../src/dashboard/report.ts";
import {
  ADR_0001_FRAMING,
  NOT_AVAILABLE_IN_REPORT,
  QUEUE_PREVIEW_MODEL,
  WILSON_Z_80,
  buildLabViewModel,
  computeWilsonInterval,
  filterLabGames,
} from "../src/dashboard/lab-model.ts";
import { summarizeGames, telemetryEventTypes } from "../src/metrics.ts";
import type { FixtureMetadata, GameResult } from "../src/types.ts";

const SHA_PRIMARY = "9f2c4e1a8b7d6c5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3cb71a";
const SHA_PRIMARY_OTHER = "111122223333444455556666777788889999aaaabbbbccccddddeeeeffff0000";
const SHA_DIMIR = "2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f70819";
const SHA_MONORED = "7f6e5d4c3b2a1908f7e6d5c4b3a291807f6e5d4c3b2a1908f7e6d5c4b3a29180";

const primaryFixture: FixtureMetadata = {
  fileName: "mono-green-landfall.dck",
  archetype: "Mono-Green Landfall",
  format: "Standard",
  sourceUrl: "https://www.mtggoldfish.com/deck/7917387",
  event: "Standard Challenge 32",
  eventDate: "2026-08-18",
  retrievedAt: "2026-08-23",
};

const dimirFixture: FixtureMetadata = {
  fileName: "dimir-midrange.dck",
  archetype: "Dimir Midrange",
  format: "Standard",
  sourceUrl: "https://www.mtggoldfish.com/deck/7915408",
  event: "Standard Challenge 32",
  eventDate: "2026-08-16",
  retrievedAt: "2026-08-23",
};

const game: GameResult = {
  gameNumber: 1, seed: -1, status: "draw", winner: null, turns: null, elapsedMs: 240,
  peakRssKb: null, exitCode: 0, failureReason: null, stdoutPath: "/private/stdout.log", stderrPath: "/private/stderr.log",
  telemetryPath: null, telemetryEventCount: 0, telemetryEventCounts: {}, diagnostics: [], batchNumber: null,
};
const report = {
  schemaVersion: 1, primaryDeck: "C:\\private\\mono-green.dck", opponentDeck: "/private/dimir.dck",
  completedAt: "2026-08-23T00:00:00.000Z", games: [game], summary: summarizeGames([game]),
};

function makeFullReport(overrides: Record<string, unknown> = {}) {
  const games: GameResult[] = [
    {
      gameNumber: 1,
      seed: 1337,
      status: "completed",
      winner: "primary",
      turns: 7,
      elapsedMs: 1450,
      peakRssKb: 512000,
      exitCode: 0,
      failureReason: null,
      stdoutPath: "/Users/secret-user/runs/0001/stdout.log",
      stderrPath: "/Users/secret-user/runs/0001/stderr.log",
      telemetryPath: "/Users/secret-user/runs/0001/telemetry.json",
      telemetryEventCount: 14,
      telemetryEventCounts: {
        TURN_STARTED: 7,
        MULLIGAN: 1,
        LAND_PLAYED: 3,
        SPELL_CAST: 2,
        COMBAT_DAMAGE: 1,
      },
      diagnostics: [
        {
          code: "CARD_SCRIPT_MISSING_SVAR",
          severity: "warning",
          card: "Tishana's Tidebinder",
          message: "SVar 'TrigDB' not found in ability (Tishana's Tidebinder)",
        },
      ],
      batchNumber: 1,
    },
    {
      gameNumber: 2,
      seed: 1338,
      status: "completed",
      winner: "opponent",
      turns: 9,
      elapsedMs: 1890,
      peakRssKb: 520000,
      exitCode: 0,
      failureReason: null,
      stdoutPath: "C:\\Users\\secret-user\\runs\\0002\\stdout.log",
      stderrPath: "C:\\Users\\secret-user\\runs\\0002\\stderr.log",
      telemetryPath: "C:\\Users\\secret-user\\runs\\0002\\telemetry.json",
      telemetryEventCount: 10,
      telemetryEventCounts: { TURN_STARTED: 9, SPELL_CAST: 1 },
      diagnostics: [],
      batchNumber: 1,
    },
    {
      gameNumber: 3,
      seed: 1339,
      status: "timed_out",
      winner: null,
      turns: null,
      elapsedMs: 75000,
      peakRssKb: null,
      exitCode: null,
      failureReason: "host timeout",
      stdoutPath: "/Users/secret-user/runs/0003/stdout.log",
      stderrPath: "/Users/secret-user/runs/0003/stderr.log",
      telemetryPath: null,
      telemetryEventCount: 0,
      telemetryEventCounts: {},
      diagnostics: [],
      batchNumber: 1,
    },
    {
      gameNumber: 4,
      seed: 1340,
      status: "failed",
      winner: null,
      turns: null,
      elapsedMs: 410,
      peakRssKb: null,
      exitCode: 1,
      failureReason: "forge exited with code 1",
      stdoutPath: "/Users/secret-user/runs/0004/stdout.log",
      stderrPath: "/Users/secret-user/runs/0004/stderr.log",
      telemetryPath: null,
      telemetryEventCount: 0,
      telemetryEventCounts: {},
      diagnostics: [
        {
          code: "CARD_SCRIPT_MISSING_SVAR",
          severity: "warning",
          card: "Cavern of Souls",
          message: "SVar 'ChosenType' not defined in Card (Cavern of Souls)",
        },
      ],
      batchNumber: 1,
    },
  ];
  return {
    schemaVersion: 1,
    startedAt: "2026-08-23T00:00:00.000Z",
    completedAt: "2026-08-23T00:05:12.000Z",
    primaryDeck: "/Users/secret-user/decks/mono-green-landfall.dck",
    opponentDeck: "C:\\Users\\secret-user\\decks\\dimir-midrange.dck",
    primaryDeckPin: {
      path: "/Users/secret-user/decks/mono-green-landfall.dck",
      sha256: SHA_PRIMARY,
      fixture: primaryFixture,
    },
    opponentDeckPin: {
      path: "C:\\Users\\secret-user\\decks\\dimir-midrange.dck",
      sha256: SHA_DIMIR,
      fixture: dimirFixture,
    },
    forgeJar: "C:\\Users\\secret-user\\Tools\\Forge\\forge-gui-desktop-2.0.14-jar-with-dependencies.jar",
    engineClockSeconds: 60,
    hostTimeoutSeconds: 75,
    executionMode: "batch",
    batchSize: 4,
    baseSeed: 1337,
    games,
    summary: summarizeGames(games),
    ...overrides,
  };
}

// ---- Existing Seam B baseline tests -----------------------------------------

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
  assert.throws(() => parseReport(JSON.stringify({ ...report, schemaVersion: 0 })), /schema-version 1/);
  assert.throws(() => parseReport(JSON.stringify({ ...report, schemaVersion: "1" })), /schema-version 1/);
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
  assert.equal(imported.provenance.forgeBuildLabel, FORGE_BUILD_NOT_RECORDED);
  assert.equal(imported.provenance.primaryDeckPin, null);
  assert.equal(imported.provenance.executionMode, null);
  assert.equal(imported.provenance.baseSeed, null);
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

// ---- Extended Seam B tests (#40) --------------------------------------------

test("Seam B extracts full provenance, per-game warnings & telemetry counts while stripping all local paths", () => {
  const full = makeFullReport();
  const imported = parseReport(JSON.stringify(full));
  const serialized = JSON.stringify(imported);

  // Zero leaked local paths (deck, jar, stdout, stderr, telemetry)
  assert.doesNotMatch(serialized, /secret-user/);
  assert.doesNotMatch(serialized, /C:\\\\Users/);
  assert.doesNotMatch(serialized, /stdout\.log/);
  assert.doesNotMatch(serialized, /stderr\.log/);
  assert.doesNotMatch(serialized, /telemetry\.json/);
  assert.equal("path" in (imported.provenance.primaryDeckPin as unknown as Record<string, unknown>), false);
  assert.equal("path" in (imported.provenance.opponentDeckPin as unknown as Record<string, unknown>), false);

  // Provenance fields
  assert.equal(imported.provenance.schemaVersion, 1);
  assert.equal(imported.provenance.startedAt, "2026-08-23T00:00:00.000Z");
  assert.equal(imported.provenance.completedAt, "2026-08-23T00:05:12.000Z");
  assert.equal(imported.provenance.primaryDeckPin?.sha256, SHA_PRIMARY);
  assert.equal(imported.provenance.primaryDeckPin?.fixture?.archetype, "Mono-Green Landfall");
  assert.equal(imported.provenance.opponentDeckPin?.sha256, SHA_DIMIR);
  assert.equal(imported.provenance.opponentDeckPin?.fixture?.event, "Standard Challenge 32");
  assert.equal(imported.provenance.forgeBuildLabel, "forge-gui-desktop-2.0.14-jar-with-dependencies.jar");
  assert.equal(imported.provenance.executionMode, "batch");
  assert.equal(imported.provenance.batchSize, 4);
  assert.equal(imported.provenance.baseSeed, 1337);
  assert.equal(imported.provenance.engineClockSeconds, 60);
  assert.equal(imported.provenance.hostTimeoutSeconds, 75);

  // Per-game CARD_SCRIPT_MISSING_SVAR flags & per-type telemetry counts
  assert.equal(imported.games[0].hasCardScriptWarning, true);
  assert.equal(imported.games[0].cardScriptWarnings[0].code, "CARD_SCRIPT_MISSING_SVAR");
  assert.equal(imported.games[0].cardScriptWarnings[0].card, "Tishana's Tidebinder");
  assert.equal(imported.games[0].telemetryEventCounts.TURN_STARTED, 7);
  assert.equal(imported.games[0].telemetryEventCounts.MULLIGAN, 1);
  assert.equal(imported.games[0].telemetryEventCounts.SPELL_CAST, 2);
  assert.equal(imported.games[0].hasTelemetry, true);
  assert.equal(imported.games[0].batchNumber, 1);
  assert.equal(imported.games[1].hasCardScriptWarning, false);
  assert.equal(imported.games[2].status, "timed_out");
  assert.equal(imported.games[3].status, "failed");
  assert.equal(imported.games[3].hasCardScriptWarning, true);
});

test("Seam B sanitizes Forge jar filenames across OS paths and handles missing/invalid jar values", () => {
  assert.equal(sanitizeForgeJarLabel(undefined), FORGE_BUILD_NOT_RECORDED);
  assert.equal(sanitizeForgeJarLabel(null), FORGE_BUILD_NOT_RECORDED);
  assert.equal(sanitizeForgeJarLabel("/opt/private/forge/forge-2.0.14.jar"), "forge-2.0.14.jar");
  assert.equal(sanitizeForgeJarLabel("D:\\secret\\build\\forge-gui-desktop-2.0.14.jar"), "forge-gui-desktop-2.0.14.jar");
  assert.throws(() => sanitizeForgeJarLabel("/private/dir/"), /schema-version 1/);
  assert.throws(() => sanitizeForgeJarLabel("/private/not-a-jar.txt"), /schema-version 1/);
  assert.throws(() => sanitizeForgeJarLabel("C:"), /schema-version 1/);
});

test("Seam B groups reports with matching primary SHA-256, rejects conflicts, and enforces 16 MB cap", () => {
  const dimirReport = parseReport(JSON.stringify(makeFullReport()));
  const monoRedReport = parseReport(
    JSON.stringify(
      makeFullReport({
        opponentDeck: "/private/mono-red-aggro.dck",
        opponentDeckPin: {
          path: "/private/mono-red-aggro.dck",
          sha256: SHA_MONORED,
          fixture: { ...dimirFixture, fileName: "mono-red-aggro.dck", archetype: "Mono-Red Aggro" },
        },
      }),
    ),
  );
  const conflictingPrimary = parseReport(
    JSON.stringify(
      makeFullReport({
        primaryDeckPin: {
          path: "/private/other.dck",
          sha256: SHA_PRIMARY_OTHER,
          fixture: null,
        },
      }),
    ),
  );
  const earlyUnpinned = parseReport(JSON.stringify(report));

  // Multi-file selection with matching primary SHA-256 groups into matchups
  const grouped = groupImportedReports({
    existing: null,
    incoming: [
      { fileName: "dimir.json", report: dimirReport },
      { fileName: "monored.json", report: monoRedReport },
    ],
    mode: "replace",
    revision: 1,
  });
  assert.equal(grouped.entries.length, 2);
  assert.equal(grouped.primarySha256, SHA_PRIMARY);
  assert.equal(grouped.combinedSummary.requestedGames, 8);
  assert.equal(grouped.combinedSummary.primaryWins, 2);
  assert.equal(grouped.combinedSummary.opponentWins, 2);

  // Conflicting primary deck pin in multi-file selection is rejected
  assert.throws(
    () =>
      groupImportedReports({
        existing: grouped,
        incoming: [
          { fileName: "dimir.json", report: dimirReport },
          { fileName: "other.json", report: conflictingPrimary },
        ],
        mode: "replace",
        revision: 2,
      }),
    /Primary deck SHA-256 mismatch/,
  );

  // Appending conflicting primary deck pin rejects while caller preserves existing group
  assert.throws(
    () =>
      groupImportedReports({
        existing: grouped,
        incoming: [{ fileName: "other.json", report: conflictingPrimary }],
        mode: "append",
        revision: 2,
      }),
    /Primary deck SHA-256 mismatch/,
  );

  // Grouping unpinned early v1 report alongside another report is rejected
  assert.throws(
    () =>
      groupImportedReports({
        existing: grouped,
        incoming: [{ fileName: "early.json", report: earlyUnpinned }],
        mode: "append",
        revision: 2,
      }),
    /does not record a primary deck SHA-256 pin/,
  );

  // 16 MB per-file cap
  assert.doesNotThrow(() => validateReportFileSize("ok.json", maxReportBytes));
  assert.throws(() => validateReportFileSize("huge.json", maxReportBytes + 1), /larger than 16 MB/);
});

// ---- Seam C Lab model tests (#40) -------------------------------------------

test("Seam C computes 80% Wilson confidence interval (z = 1.2816) and gates it strictly to Instrument depth", () => {
  assert.equal(WILSON_Z_80, 1.2816);
  const ci = computeWilsonInterval(64, 100);
  assert.ok(ci !== null);
  assert.ok(ci.lower > 0.57 && ci.lower < 0.59, `unexpected lower bound ${ci.lower}`);
  assert.ok(ci.upper > 0.69 && ci.upper < 0.71, `unexpected upper bound ${ci.upper}`);
  assert.equal(computeWilsonInterval(0, 0), null);

  // Gating across Calm (1), Inspect (2), Instrument (3)
  const calm = buildLabViewModel({ source: "sample", depth: 1, importedGroup: null, selectedMatchupIndex: 0, gameFilter: "all" });
  const inspect = buildLabViewModel({ source: "sample", depth: 2, importedGroup: null, selectedMatchupIndex: 0, gameFilter: "all" });
  const instrument = buildLabViewModel({ source: "sample", depth: 3, importedGroup: null, selectedMatchupIndex: 0, gameFilter: "all" });

  assert.equal(calm.showWilsonCi, false);
  assert.equal(calm.kpis?.wilson80, null);
  assert.equal(calm.matchups[0].wilson80, null);

  assert.equal(inspect.showWilsonCi, false);
  assert.equal(inspect.kpis?.wilson80, null);
  assert.equal(inspect.matchups[0].wilson80, null);

  assert.equal(instrument.showWilsonCi, true);
  assert.ok(instrument.kpis?.wilson80 !== null);
  assert.ok(instrument.kpis?.wilsonLabel?.startsWith("80% CI "));
  assert.ok(instrument.matchups.every((m) => m.wilson80 !== null));
});

test("Seam C enforces warning filter Inspect+ gating and never drops failed or timed-out games", () => {
  const full = parseReport(JSON.stringify(makeFullReport()));
  const group = groupImportedReports({
    existing: null,
    incoming: [{ fileName: "dimir.json", report: full }],
    mode: "replace",
    revision: 1,
  });

  // Calm depth: warning filter unavailable, requesting "warn" falls back to "all"
  const calm = buildLabViewModel({ source: "import", depth: 1, importedGroup: group, selectedMatchupIndex: 0, gameFilter: "warn" });
  assert.equal(calm.showWarningFilter, false);
  assert.equal(calm.warnings?.filterAvailable, false);
  assert.equal(calm.effectiveFilter, "all");
  assert.equal(calm.filteredGames.length, 4);
  assert.ok(calm.filteredGames.some((g) => g.status === "timed_out"));
  assert.ok(calm.filteredGames.some((g) => g.status === "failed"));

  // Inspect depth: warning filter enabled and includes flagged failed game (#4) as well as flagged win (#1)
  const inspectWarn = buildLabViewModel({ source: "import", depth: 2, importedGroup: group, selectedMatchupIndex: 0, gameFilter: "warn" });
  assert.equal(inspectWarn.showWarningFilter, true);
  assert.equal(inspectWarn.warnings?.filterAvailable, true);
  assert.equal(inspectWarn.effectiveFilter, "warn");
  assert.deepEqual(inspectWarn.filteredGames.map((g) => g.gameNumber), [1, 4]);
  assert.ok(inspectWarn.filteredGames.some((g) => g.status === "failed"));

  // Edge filter surfaces timed_out and failed games cleanly
  const edge = filterLabGames(inspectWarn.allGames, "edge", 2);
  assert.deepEqual(edge.games.map((g) => g.status), ["timed_out", "failed"]);
});

test("Seam C keeps Sample data timelines complete and enforces honest unavailable-insight messaging on imported reports", () => {
  // Sample data: honest provenance (no seeds, not a real Forge run), full 8 telemetry event types present
  const sampleVm = buildLabViewModel({ source: "sample", depth: 2, importedGroup: null, selectedMatchupIndex: 0, gameFilter: "all" });
  assert.match(sampleVm.provenance.honestyNote, /no seeds/i);
  assert.match(sampleVm.provenance.honestyNote, /not a real Forge run/i);
  assert.equal(sampleVm.provenance.adrNote, ADR_0001_FRAMING);
  assert.ok(sampleVm.allGames.every((g) => g.seed === null));
  assert.equal(sampleVm.selectedMatchup?.insight.available, true);

  const sampleTimelineTypes = new Set(
    sampleVm.allGames.flatMap((g) => (g.timeline ?? []).map((ev) => ev.type)),
  );
  for (const type of telemetryEventTypes) {
    assert.ok(sampleTimelineTypes.has(type), `Sample timelines missing ${type}`);
  }

  // Imported report: honest "not available in this report" for Turn-5 hand size, Mulligan, Play/Draw, and ordered timeline
  const full = parseReport(JSON.stringify(makeFullReport()));
  const group = groupImportedReports({
    existing: null,
    incoming: [{ fileName: "dimir.json", report: full }],
    mode: "replace",
    revision: 1,
  });
  const importVm = buildLabViewModel({ source: "import", depth: 3, importedGroup: group, selectedMatchupIndex: 0, gameFilter: "all" });
  assert.equal(importVm.provenance.adrNote, ADR_0001_FRAMING);
  assert.equal(importVm.selectedMatchup?.insight.available, false);
  if (importVm.selectedMatchup && !importVm.selectedMatchup.insight.available) {
    assert.equal(importVm.selectedMatchup.insight.turn5HandSize, NOT_AVAILABLE_IN_REPORT);
    assert.equal(importVm.selectedMatchup.insight.mulligan, NOT_AVAILABLE_IN_REPORT);
    assert.equal(importVm.selectedMatchup.insight.playDraw, NOT_AVAILABLE_IN_REPORT);
  }
  assert.equal(importVm.allGames[0].seed, 1337);
  assert.equal(importVm.allGames[0].playDrawLabel, NOT_AVAILABLE_IN_REPORT);
  assert.equal(importVm.allGames[0].timeline, null);
  assert.match(importVm.allGames[0].timelineUnavailableReason ?? "", /not available in this report/);
  assert.equal(importVm.allGames[0].telemetryEventCounts.SPELL_CAST, 2);
  assert.equal(importVm.allGames[0].hasCardScriptWarning, true);
});

test("Seam C Forge batch queue preview carries In development, not started batches, ADR 0001 note, and zero runnable actions", () => {
  const queueVm = buildLabViewModel({ source: "queue", depth: 2, importedGroup: null, selectedMatchupIndex: 0, gameFilter: "all" });
  assert.equal(queueVm.provenance.statusPill, "In development");
  assert.equal(queueVm.queuePreview.statusPill, "In development");
  assert.match(queueVm.queuePreview.adrNote, /ADR 0001/);
  assert.ok(queueVm.queuePreview.guarantees.length >= 4);
  assert.ok(queueVm.queuePreview.batches.length >= 1);
  for (const batch of queueVm.queuePreview.batches) {
    assert.match(batch.statusText, /not started/i);
    assert.equal(batch.progressPct, 0);
    assert.equal(batch.executable, false);
  }
  assert.equal(QUEUE_PREVIEW_MODEL.runnableActions.length, 0);
  assert.equal(queueVm.queuePreview.runnableActions.length, 0);
});
