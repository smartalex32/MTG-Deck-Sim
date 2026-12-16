// Simulations Playtest Lab model (Seam C): pure Wilson intervals, provenance framing,
// matchup aggregation, honest unavailable-insight messaging, game filtering, and read-only queue preview.

import { telemetryEventTypes } from "../metrics.ts";
import type { TelemetryEvent, TelemetryEventType } from "../telemetry.ts";
import type { FixtureMetadata, ForgeDiagnostic, GameStatus, MetricDistribution, SimulationSummary } from "../types.ts";
import { isRegionVisible, type DepthLevel } from "../workspace/model.ts";
import {
  FORGE_BUILD_NOT_RECORDED,
  shortSha256,
  summarizeReportGames,
  type ImportedReportEntry,
  type ImportedReportGroup,
  type ReportGame,
} from "./report.ts";
import { sampleGames, sampleMatchups, sampleSummary } from "./sample.ts";

export type LabSource = "sample" | "import" | "queue";
export type GameFilter = "all" | "W" | "L" | "mull" | "edge" | "warn";
export type GameResultCode = "W" | "L" | "D" | "T" | "F";

export const WILSON_Z_80 = 1.2816;
export const NOT_AVAILABLE_IN_REPORT = "not available in this report";
export const ADR_0001_FRAMING =
  "Engine-specific Forge AI playtest estimates (ADR 0001) — not competitive metagame predictions.";

export const TELEMETRY_EVENT_LABELS: Readonly<Record<TelemetryEventType, string>> = {
  TURN_STARTED: "Turns started",
  MULLIGAN: "Mulligans",
  LAND_PLAYED: "Lands played",
  SPELL_CAST: "Spells cast",
  ABILITY_ACTIVATED: "Abilities activated",
  COMBAT_DAMAGE: "Combat damage",
  LIFE_CHANGED: "Life changes",
  CARD_TO_GRAVEYARD: "Graveyard moves",
};

export interface WilsonInterval {
  readonly lower: number;
  readonly upper: number;
}

/** Computes an 80% (z = 1.2816) Wilson score confidence interval for decisive win rate. */
export function computeWilsonInterval(
  wins: number,
  total: number,
  z: number = WILSON_Z_80,
): WilsonInterval | null {
  if (!Number.isFinite(wins) || !Number.isFinite(total) || total <= 0 || wins < 0 || wins > total) {
    return null;
  }
  const p = wins / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  return {
    lower: Math.max(0, center - half),
    upper: Math.min(1, center + half),
  };
}

export function formatWilsonInterval(interval: WilsonInterval | null): string | null {
  if (!interval) return null;
  return `80% CI ${Math.round(interval.lower * 100)}–${Math.round(interval.upper * 100)}%`;
}

export interface LabKpiModel {
  readonly winRatePct: string;
  readonly winRateRatio: number | null;
  readonly primaryWins: number;
  readonly decisiveGames: number;
  readonly wilson80: WilsonInterval | null;
  readonly wilsonLabel: string | null;
  readonly requestedGames: number;
  readonly completedGames: number;
  readonly drawnGames: number;
  readonly timedOutGames: number;
  readonly failedGames: number;
  readonly turns: MetricDistribution;
  readonly gamesWithTelemetry: number;
  readonly telemetryCoveragePct: number;
  readonly telemetryEventCount: number;
}

export interface LabInsightAvailable {
  readonly available: true;
  readonly handSize: { readonly threeOrMore: number; readonly twoOrFewer: number };
  readonly mulligan: { readonly keptSeven: number; readonly mullToSix: number };
  readonly playDraw: { readonly onPlay: number; readonly onDraw: number };
  readonly note: string;
}

export interface LabInsightUnavailable {
  readonly available: false;
  readonly turn5HandSize: typeof NOT_AVAILABLE_IN_REPORT;
  readonly mulligan: typeof NOT_AVAILABLE_IN_REPORT;
  readonly playDraw: typeof NOT_AVAILABLE_IN_REPORT;
  readonly explanation: string;
  readonly opponentSha256: string | null;
  readonly opponentFixture: FixtureMetadata | null;
  readonly telemetryByType: Readonly<Record<TelemetryEventType, number>>;
  readonly turns: MetricDistribution;
}

export type LabInsightModel = LabInsightAvailable | LabInsightUnavailable;

export interface LabMatchupRow {
  readonly key: string;
  readonly name: string;
  readonly archetype: string | null;
  readonly wins: number;
  readonly losses: number;
  readonly decisiveGames: number;
  readonly totalGames: number;
  readonly drawnGames: number;
  readonly timedOutGames: number;
  readonly failedGames: number;
  readonly winRate: number | null;
  readonly wilson80: WilsonInterval | null;
  readonly warningsCount: number;
  readonly reportFiles: readonly string[];
  readonly insight: LabInsightModel;
}

export interface LabGameRow {
  readonly id: string;
  readonly gameNumber: number;
  readonly opponent: string;
  readonly reportFileName: string | null;
  readonly status: GameStatus;
  readonly winner: "primary" | "opponent" | null;
  readonly resultCode: GameResultCode;
  readonly resultLabel: string;
  readonly turns: number | null;
  readonly elapsedMs: number;
  readonly seed: number | null;
  readonly batchNumber: number | null;
  readonly mulliganLabel: string;
  readonly hasMulligan: boolean;
  readonly playDrawLabel: string;
  readonly hasTelemetry: boolean;
  readonly telemetryEventCount: number;
  readonly telemetryEventCounts: Partial<Record<TelemetryEventType, number>>;
  readonly cardScriptWarnings: readonly ForgeDiagnostic[];
  readonly hasCardScriptWarning: boolean;
  readonly failureReason: string | null;
  readonly timeline: readonly TelemetryEvent[] | null;
  readonly timelineUnavailableReason: string | null;
}

export interface LabProvenanceModel {
  readonly statusPill: "Sample data" | "Imported report" | "In development";
  readonly headline: string;
  readonly honestyNote: string;
  readonly adrNote: string;
  readonly fileSummary: string | null;
  readonly primarySha256: string | null;
  readonly primaryShaShort: string | null;
  readonly primaryFixture: FixtureMetadata | null;
  readonly seedsLabel: string | null;
  readonly executionLabel: string | null;
  readonly forgeBuildLabel: string | null;
  readonly timeoutsLabel: string | null;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly instrumentLine: string | null;
}

export interface LabWarningsModel {
  readonly warningCount: number;
  readonly affectedCards: readonly string[];
  readonly flaggedGameCount: number;
  readonly inclusionNote: string;
  readonly filterAvailable: boolean;
}

export interface QueuePreviewBatch {
  readonly id: string;
  readonly title: string;
  readonly statusPill: "In development";
  readonly summary: string;
  readonly statusText: string;
  readonly progressPct: 0;
  readonly executable: false;
}

export interface QueuePreviewModel {
  readonly statusPill: "In development";
  readonly headline: string;
  readonly adrNote: string;
  readonly batches: readonly QueuePreviewBatch[];
  readonly guarantees: readonly string[];
  readonly runnableActions: readonly [];
}

export const QUEUE_PREVIEW_MODEL: QueuePreviewModel = {
  statusPill: "In development",
  headline: "Forge batch · isolated job queue",
  adrNote:
    "Today the Forge CLI runs locally as an external Java process per ADR 0001 and writes report.json for you to import. This view previews queued, sandboxed batch runs — nothing below is executing.",
  batches: [
    {
      id: "batch-1",
      title: "Batch #1 · 200 games",
      statusPill: "In development",
      summary: "Mono-Green Landfall vs Dimir Midrange · seeds 1337…1536",
      statusText: "Would run in an isolated worker · not started",
      progressPct: 0,
      executable: false,
    },
    {
      id: "batch-2",
      title: "Batch #2 · 200 games",
      statusPill: "In development",
      summary: "Deck revision r14 vs r12 · paired seeds",
      statusText: "Queued preview · not started",
      progressPct: 0,
      executable: false,
    },
    {
      id: "batch-3",
      title: "Batch #3 · 50 games",
      statusPill: "In development",
      summary: "Commander goldfish harness · isolated sandbox",
      statusText: "Requires Commander Forge harness · not started",
      progressPct: 0,
      executable: false,
    },
  ],
  guarantees: [
    "Every job pins deck SHA-256, Forge build, and seed list.",
    "Jobs run isolated per ADR 0001 — one crash fails one game, not the batch.",
    "Results land as an Imported report with full sanitized provenance.",
    "Replay any game from its recorded seed.",
    "Failed and timed-out games stay visible and are never silently dropped.",
    "Paired seeds make revision A/B deltas directly comparable.",
  ],
  runnableActions: [],
};

export interface LabViewModel {
  readonly source: LabSource;
  readonly depth: DepthLevel;
  readonly showWilsonCi: boolean;
  readonly showWarningFilter: boolean;
  readonly showInstrumentDetails: boolean;
  readonly primaryTitle: string;
  readonly fixturePillVisible: boolean;
  readonly opponentSummary: string;
  readonly provenance: LabProvenanceModel;
  readonly kpis: LabKpiModel | null;
  readonly warnings: LabWarningsModel | null;
  readonly matchups: readonly LabMatchupRow[];
  readonly selectedMatchupIndex: number;
  readonly selectedMatchup: LabMatchupRow | null;
  readonly effectiveFilter: GameFilter;
  readonly totalGameRows: number;
  readonly filteredGames: readonly LabGameRow[];
  readonly allGames: readonly LabGameRow[];
  readonly queuePreview: QueuePreviewModel;
}

function resultMeta(status: GameStatus, winner: "primary" | "opponent" | null): { code: GameResultCode; label: string } {
  if (status === "completed") {
    return winner === "primary" ? { code: "W", label: "Win" } : { code: "L", label: "Loss" };
  }
  if (status === "draw") return { code: "D", label: "Drawn" };
  if (status === "timed_out") return { code: "T", label: "Timed out" };
  return { code: "F", label: "Failed" };
}

export function buildKpis(summary: SimulationSummary, depth: DepthLevel): LabKpiModel {
  const showWilsonCi = isRegionVisible("lab.wilson-ci", depth);
  const decisiveGames = summary.primaryWins + summary.opponentWins;
  const wilson80 = showWilsonCi ? computeWilsonInterval(summary.primaryWins, decisiveGames) : null;
  const telemetryCoveragePct =
    summary.requestedGames > 0
      ? Math.round((summary.telemetry.gamesWithTelemetry / summary.requestedGames) * 1000) / 10
      : 0;
  return {
    winRatePct: summary.primaryWinRate === null ? "—" : `${(summary.primaryWinRate * 100).toFixed(1)}%`,
    winRateRatio: summary.primaryWinRate,
    primaryWins: summary.primaryWins,
    decisiveGames,
    wilson80,
    wilsonLabel: formatWilsonInterval(wilson80),
    requestedGames: summary.requestedGames,
    completedGames: summary.completedGames,
    drawnGames: summary.drawnGames,
    timedOutGames: summary.timedOutGames,
    failedGames: summary.failedGames,
    turns: summary.turns,
    gamesWithTelemetry: summary.telemetry.gamesWithTelemetry,
    telemetryCoveragePct,
    telemetryEventCount: summary.telemetry.eventCount,
  };
}

export function filterLabGames(
  games: readonly LabGameRow[],
  filter: GameFilter,
  depth: DepthLevel,
): { effectiveFilter: GameFilter; games: readonly LabGameRow[] } {
  const warningFilterAllowed = isRegionVisible("lab.warning-filter", depth);
  const effectiveFilter: GameFilter = filter === "warn" && !warningFilterAllowed ? "all" : filter;

  const filtered = games.filter((game) => {
    switch (effectiveFilter) {
      case "all":
        return true;
      case "W":
        return game.winner === "primary";
      case "L":
        return game.winner === "opponent";
      case "mull":
        return game.hasMulligan;
      case "edge":
        return game.status === "draw" || game.status === "timed_out" || game.status === "failed";
      case "warn":
        return game.hasCardScriptWarning;
    }
  });
  return { effectiveFilter, games: filtered };
}

function summarizeSeedProvenance(entries: readonly ImportedReportEntry[]): string {
  const seeds: number[] = [];
  const baseSeeds: number[] = [];
  for (const entry of entries) {
    if (entry.report.provenance.baseSeed !== null) baseSeeds.push(entry.report.provenance.baseSeed);
    for (const game of entry.report.games) {
      if (game.seed !== null) seeds.push(game.seed);
    }
  }
  if (seeds.length > 0) {
    const min = Math.min(...seeds);
    const max = Math.max(...seeds);
    return min === max ? `seed ${min}` : `seeds ${min}–${max}`;
  }
  if (baseSeeds.length > 0) {
    const unique = [...new Set(baseSeeds)];
    return unique.length === 1 ? `base seed ${unique[0]}` : `base seeds ${unique.join(", ")}`;
  }
  return "not recorded";
}

function summarizeExecutionProvenance(entries: readonly ImportedReportEntry[]): string {
  const modes = [...new Set(entries.map((e) => e.report.provenance.executionMode).filter(Boolean))];
  const sizes = [...new Set(entries.map((e) => e.report.provenance.batchSize).filter((v): v is number => v !== null))];
  if (modes.length === 0) return "not recorded";
  if (modes.length === 1) {
    const mode = modes[0]!;
    if (mode === "batch" && sizes.length === 1) return `batch · size ${sizes[0]}`;
    if (mode === "isolated") return "isolated · 1 game/JVM";
    return mode;
  }
  return `mixed (${modes.join(" + ")})`;
}

function summarizeForgeBuildProvenance(entries: readonly ImportedReportEntry[]): string {
  const labels = [...new Set(entries.map((e) => e.report.provenance.forgeBuildLabel))];
  const recorded = labels.filter((label) => label !== FORGE_BUILD_NOT_RECORDED);
  if (recorded.length === 0) return FORGE_BUILD_NOT_RECORDED;
  if (recorded.length === 1) return recorded[0];
  return `${recorded[0]} (+${recorded.length - 1} more)`;
}

function summarizeTimeoutsProvenance(entries: readonly ImportedReportEntry[]): string {
  const clocks = [...new Set(entries.map((e) => e.report.provenance.engineClockSeconds).filter((v): v is number => v !== null))];
  const hosts = [...new Set(entries.map((e) => e.report.provenance.hostTimeoutSeconds).filter((v): v is number => v !== null))];
  if (clocks.length === 0 && hosts.length === 0) return "not recorded";
  const clockPart = clocks.length > 0 ? `clock ${clocks.join("/")}s` : "clock not recorded";
  const hostPart = hosts.length > 0 ? `timeout ${hosts.join("/")}s` : "timeout not recorded";
  return `${clockPart} · ${hostPart}`;
}

function buildImportedMatchups(group: ImportedReportGroup, depth: DepthLevel): readonly LabMatchupRow[] {
  const showWilsonCi = isRegionVisible("lab.wilson-ci", depth);
  const buckets = new Map<
    string,
    {
      name: string;
      archetype: string | null;
      opponentSha256: string | null;
      opponentFixture: FixtureMetadata | null;
      reportFiles: string[];
      games: ReportGame[];
    }
  >();

  for (const entry of group.entries) {
    const oppPin = entry.report.provenance.opponentDeckPin;
    const key = oppPin?.sha256 ?? entry.report.opponent.toLowerCase();
    const displayName = oppPin?.fixture?.archetype ?? entry.report.opponent;
    const existing = buckets.get(key);
    if (existing) {
      existing.reportFiles.push(entry.fileName);
      existing.games.push(...entry.report.games);
    } else {
      buckets.set(key, {
        name: displayName,
        archetype: oppPin?.fixture?.format ?? null,
        opponentSha256: oppPin?.sha256 ?? null,
        opponentFixture: oppPin?.fixture ?? null,
        reportFiles: [entry.fileName],
        games: [...entry.report.games],
      });
    }
  }

  const rows: LabMatchupRow[] = [];
  for (const [key, bucket] of buckets.entries()) {
    const summary = summarizeReportGames(bucket.games);
    const decisiveGames = summary.primaryWins + summary.opponentWins;
    rows.push({
      key,
      name: bucket.name,
      archetype: bucket.archetype,
      wins: summary.primaryWins,
      losses: summary.opponentWins,
      decisiveGames,
      totalGames: summary.requestedGames,
      drawnGames: summary.drawnGames,
      timedOutGames: summary.timedOutGames,
      failedGames: summary.failedGames,
      winRate: summary.primaryWinRate,
      wilson80: showWilsonCi ? computeWilsonInterval(summary.primaryWins, decisiveGames) : null,
      warningsCount: summary.diagnostics.cardScriptWarningCount,
      reportFiles: bucket.reportFiles,
      insight: {
        available: false,
        turn5HandSize: NOT_AVAILABLE_IN_REPORT,
        mulligan: NOT_AVAILABLE_IN_REPORT,
        playDraw: NOT_AVAILABLE_IN_REPORT,
        explanation:
          "report.json (schema v1) records game outcomes, per-type telemetry event counts, and card script warnings, not Turn-5 hand sizes, per-player mulligan decisions, or play/draw seat order.",
        opponentSha256: bucket.opponentSha256,
        opponentFixture: bucket.opponentFixture,
        telemetryByType: summary.telemetry.byType,
        turns: summary.turns,
      },
    });
  }
  return rows;
}

function buildImportedGameRows(group: ImportedReportGroup): readonly LabGameRow[] {
  const rows: LabGameRow[] = [];
  for (const entry of group.entries) {
    const opponentName = entry.report.provenance.opponentDeckPin?.fixture?.archetype ?? entry.report.opponent;
    for (const game of entry.report.games) {
      const meta = resultMeta(game.status, game.winner);
      const mullCount = game.telemetryEventCounts.MULLIGAN ?? 0;
      const mulliganLabel = game.hasTelemetry
        ? mullCount > 0
          ? `${mullCount} logged`
          : "0 logged"
        : NOT_AVAILABLE_IN_REPORT;
      rows.push({
        id: `${entry.id}-g${game.gameNumber}`,
        gameNumber: game.gameNumber,
        opponent: opponentName,
        reportFileName: entry.fileName,
        status: game.status,
        winner: game.winner,
        resultCode: meta.code,
        resultLabel: meta.label,
        turns: game.turns,
        elapsedMs: game.elapsedMs,
        seed: game.seed,
        batchNumber: game.batchNumber,
        mulliganLabel,
        hasMulligan: mullCount > 0,
        playDrawLabel: NOT_AVAILABLE_IN_REPORT,
        hasTelemetry: game.hasTelemetry,
        telemetryEventCount: game.telemetryEventCount,
        telemetryEventCounts: game.telemetryEventCounts,
        cardScriptWarnings: game.cardScriptWarnings,
        hasCardScriptWarning: game.hasCardScriptWarning,
        failureReason: game.failureReason,
        timeline: null,
        timelineUnavailableReason: `${NOT_AVAILABLE_IN_REPORT} — report.json retains per-type telemetry counts; ordered timelines live in local game telemetry.json files.`,
      });
    }
  }
  return rows;
}

function buildSampleMatchups(depth: DepthLevel): readonly LabMatchupRow[] {
  const showWilsonCi = isRegionVisible("lab.wilson-ci", depth);
  return sampleMatchups.map((matchup) => {
    const decisiveGames = matchup.wins + matchup.losses;
    const winRate = decisiveGames > 0 ? matchup.wins / decisiveGames : null;
    const warningsCount = sampleGames.filter(
      (game) => game.opponent === matchup.name && game.cardScriptWarnings.length > 0,
    ).length;
    return {
      key: matchup.name.toLowerCase(),
      name: matchup.name,
      archetype: matchup.archetype,
      wins: matchup.wins,
      losses: matchup.losses,
      decisiveGames,
      totalGames: matchup.games,
      drawnGames: matchup.drawn,
      timedOutGames: matchup.timedOut,
      failedGames: matchup.failed,
      winRate,
      wilson80: showWilsonCi ? computeWilsonInterval(matchup.wins, decisiveGames) : null,
      warningsCount,
      reportFiles: [],
      insight: {
        available: true,
        handSize: matchup.insight.handSize,
        mulligan: matchup.insight.mulligan,
        playDraw: matchup.insight.playDraw,
        note: matchup.insight.note,
      },
    };
  });
}

function buildSampleGameRows(): readonly LabGameRow[] {
  return sampleGames.map((game) => {
    const meta = resultMeta(game.status, game.winner);
    return {
      id: `sample-g${game.gameNumber}`,
      gameNumber: game.gameNumber,
      opponent: game.opponent,
      reportFileName: null,
      status: game.status,
      winner: game.winner,
      resultCode: meta.code,
      resultLabel: meta.label,
      turns: game.turns,
      elapsedMs: game.elapsedMs,
      seed: null,
      batchNumber: null,
      mulliganLabel: game.mulliganTo < 7 ? `mull to ${game.mulliganTo}` : "kept 7",
      hasMulligan: game.mulliganTo < 7,
      playDrawLabel: game.onPlay ? "Play" : "Draw",
      hasTelemetry: game.hasTelemetry,
      telemetryEventCount: game.telemetryEventCount,
      telemetryEventCounts: game.telemetryEventCounts,
      cardScriptWarnings: game.cardScriptWarnings,
      hasCardScriptWarning: game.cardScriptWarnings.some((d) => d.code === "CARD_SCRIPT_MISSING_SVAR"),
      failureReason: game.failureReason,
      timeline: game.timeline,
      timelineUnavailableReason: null,
    };
  });
}

export function formatTelemetryEventSummary(event: TelemetryEvent): string {
  switch (event.type) {
    case "TURN_STARTED":
      return event.turn !== null ? `Turn ${event.turn}` : "Turn";
    case "MULLIGAN":
      return event.details.handSize !== undefined ? `kept ${event.details.handSize}` : "mulligan";
    case "LAND_PLAYED":
      return event.card ?? "Land";
    case "SPELL_CAST":
      return event.card ?? "Spell";
    case "ABILITY_ACTIVATED":
      return event.details.target ? `${event.card ?? "Ability"} → ${event.details.target}` : (event.card ?? "Ability");
    case "COMBAT_DAMAGE":
      return `${event.details.amount ?? "?"} from ${event.card ?? "combat"}`;
    case "LIFE_CHANGED":
      return `${event.actor === "opponent" ? "opp" : "you"} ${event.details.from ?? "?"} → ${event.details.to ?? "?"}`;
    case "CARD_TO_GRAVEYARD":
      return event.card ?? "Card";
  }
}

export function orderedTelemetryTypes(): readonly TelemetryEventType[] {
  return telemetryEventTypes;
}

export function buildLabViewModel({
  source,
  depth,
  importedGroup,
  selectedMatchupIndex,
  gameFilter,
}: {
  source: LabSource;
  depth: DepthLevel;
  importedGroup: ImportedReportGroup | null;
  selectedMatchupIndex: number;
  gameFilter: GameFilter;
}): LabViewModel {
  const showWilsonCi = isRegionVisible("lab.wilson-ci", depth);
  const showWarningFilter = isRegionVisible("lab.warning-filter", depth);
  const showInstrumentDetails = isRegionVisible("lab.telemetry-details", depth);

  if (source === "queue") {
    return {
      source,
      depth,
      showWilsonCi,
      showWarningFilter,
      showInstrumentDetails,
      primaryTitle: importedGroup ? importedGroup.primaryName : "Mono-Green Landfall",
      fixturePillVisible: !importedGroup || Boolean(importedGroup.entries[0]?.report.provenance.primaryDeckPin?.fixture),
      opponentSummary: "Preview only · nothing is running",
      provenance: {
        statusPill: "In development",
        headline: "Forge batch / isolated job queue",
        honestyNote: "preview only — nothing is running",
        adrNote: QUEUE_PREVIEW_MODEL.adrNote,
        fileSummary: null,
        primarySha256: null,
        primaryShaShort: null,
        primaryFixture: null,
        seedsLabel: null,
        executionLabel: null,
        forgeBuildLabel: null,
        timeoutsLabel: null,
        startedAt: null,
        completedAt: null,
        instrumentLine: null,
      },
      kpis: null,
      warnings: null,
      matchups: [],
      selectedMatchupIndex: 0,
      selectedMatchup: null,
      effectiveFilter: "all",
      totalGameRows: 0,
      filteredGames: [],
      allGames: [],
      queuePreview: QUEUE_PREVIEW_MODEL,
    };
  }

  if (source === "import") {
    if (!importedGroup) {
      return {
        source,
        depth,
        showWilsonCi,
        showWarningFilter,
        showInstrumentDetails,
        primaryTitle: "Imported Forge report",
        fixturePillVisible: false,
        opponentSummary: "No report.json loaded in this session",
        provenance: {
          statusPill: "Imported report",
          headline: "No local report.json loaded",
          honestyNote: "Imported files stay in browser memory only and clear on reload (16 MB max per file).",
          adrNote: ADR_0001_FRAMING,
          fileSummary: null,
          primarySha256: null,
          primaryShaShort: null,
          primaryFixture: null,
          seedsLabel: null,
          executionLabel: null,
          forgeBuildLabel: null,
          timeoutsLabel: null,
          startedAt: null,
          completedAt: null,
          instrumentLine: null,
        },
        kpis: null,
        warnings: null,
        matchups: [],
        selectedMatchupIndex: 0,
        selectedMatchup: null,
        effectiveFilter: "all",
        totalGameRows: 0,
        filteredGames: [],
        allGames: [],
        queuePreview: QUEUE_PREVIEW_MODEL,
      };
    }

    const summary = importedGroup.combinedSummary;
    const matchups = buildImportedMatchups(importedGroup, depth);
    const clampedIndex = matchups.length > 0 ? Math.max(0, Math.min(selectedMatchupIndex, matchups.length - 1)) : 0;
    const allGames = buildImportedGameRows(importedGroup);
    const { effectiveFilter, games: filteredGames } = filterLabGames(allGames, gameFilter, depth);
    const flaggedGameCount = allGames.filter((g) => g.hasCardScriptWarning).length;
    const firstProv = importedGroup.entries[0].report.provenance;
    const latestCompleted = importedGroup.entries
      .map((e) => e.report.provenance.completedAt)
      .sort()
      .at(-1) ?? firstProv.completedAt;
    const earliestStarted = importedGroup.entries
      .map((e) => e.report.provenance.startedAt)
      .filter((v): v is string => v !== null)
      .sort()[0] ?? null;

    return {
      source,
      depth,
      showWilsonCi,
      showWarningFilter,
      showInstrumentDetails,
      primaryTitle: importedGroup.primaryName,
      fixturePillVisible: Boolean(firstProv.primaryDeckPin?.fixture),
      opponentSummary:
        matchups.length === 1
          ? `vs ${matchups[0].name}`
          : `vs ${matchups.length} opponents · ${importedGroup.entries.length} grouped reports`,
      provenance: {
        statusPill: "Imported report",
        headline:
          importedGroup.entries.length === 1
            ? importedGroup.entries[0].fileName
            : `${importedGroup.entries.length} reports grouped by primary SHA-256`,
        honestyNote: "Opened from this device in memory only; reloading clears imported reports.",
        adrNote: ADR_0001_FRAMING,
        fileSummary: importedGroup.entries.map((e) => e.fileName).join(", "),
        primarySha256: importedGroup.primarySha256,
        primaryShaShort: importedGroup.primarySha256 ? shortSha256(importedGroup.primarySha256) : "not recorded",
        primaryFixture: firstProv.primaryDeckPin?.fixture ?? null,
        seedsLabel: summarizeSeedProvenance(importedGroup.entries),
        executionLabel: summarizeExecutionProvenance(importedGroup.entries),
        forgeBuildLabel: summarizeForgeBuildProvenance(importedGroup.entries),
        timeoutsLabel: summarizeTimeoutsProvenance(importedGroup.entries),
        startedAt: earliestStarted,
        completedAt: latestCompleted,
        instrumentLine: showInstrumentDetails
          ? `schema v1 · ${summary.telemetry.eventCount.toLocaleString()} normalized events`
          : null,
      },
      kpis: buildKpis(summary, depth),
      warnings:
        summary.diagnostics.cardScriptWarningCount > 0
          ? {
              warningCount: summary.diagnostics.cardScriptWarningCount,
              affectedCards: summary.diagnostics.affectedCards,
              flaggedGameCount,
              inclusionNote:
                "Games including them are flagged, not excluded. Per ADR 0001, benchmarks containing affected cards are control-path results, not proof of complete rules fidelity.",
              filterAvailable: showWarningFilter,
            }
          : null,
      matchups,
      selectedMatchupIndex: clampedIndex,
      selectedMatchup: matchups[clampedIndex] ?? null,
      effectiveFilter,
      totalGameRows: allGames.length,
      filteredGames,
      allGames,
      queuePreview: QUEUE_PREVIEW_MODEL,
    };
  }

  // Sample data
  const matchups = buildSampleMatchups(depth);
  const clampedIndex = Math.max(0, Math.min(selectedMatchupIndex, matchups.length - 1));
  const allGames = buildSampleGameRows();
  const { effectiveFilter, games: filteredGames } = filterLabGames(allGames, gameFilter, depth);
  const flaggedGameCount = allGames.filter((g) => g.hasCardScriptWarning).length;

  return {
    source: "sample",
    depth,
    showWilsonCi,
    showWarningFilter,
    showInstrumentDetails,
    primaryTitle: "Mono-Green Landfall",
    fixturePillVisible: true,
    opponentSummary: `vs ${matchups.length} Standard fixtures`,
    provenance: {
      statusPill: "Sample data",
      headline: `Representative dashboard · ${sampleSummary.requestedGames} sample games`,
      honestyNote: "No seeds · not a real Forge run. Import a local report.json to inspect an actual CLI run.",
      adrNote: ADR_0001_FRAMING,
      fileSummary: null,
      primarySha256: null,
      primaryShaShort: null,
      primaryFixture: null,
      seedsLabel: null,
      executionLabel: null,
      forgeBuildLabel: null,
      timeoutsLabel: null,
      startedAt: null,
      completedAt: null,
      instrumentLine: showInstrumentDetails
        ? `sample fixture model · ${sampleSummary.telemetry.eventCount.toLocaleString()} sample events`
        : null,
    },
    kpis: buildKpis(sampleSummary, depth),
    warnings: {
      warningCount: sampleSummary.diagnostics.cardScriptWarningCount,
      affectedCards: sampleSummary.diagnostics.affectedCards,
      flaggedGameCount,
      inclusionNote:
        "Games including them are flagged, not excluded. Per ADR 0001, benchmarks containing affected cards are control-path results, not proof of complete rules fidelity.",
      filterAvailable: showWarningFilter,
    },
    matchups,
    selectedMatchupIndex: clampedIndex,
    selectedMatchup: matchups[clampedIndex] ?? null,
    effectiveFilter,
    totalGameRows: allGames.length,
    filteredGames,
    allGames,
    queuePreview: QUEUE_PREVIEW_MODEL,
  };
}
