import type { TelemetryEventType } from "./telemetry.ts";

export type GameStatus = "completed" | "draw" | "timed_out" | "failed";

export interface ForgeDiagnostic {
  readonly code: "CARD_SCRIPT_MISSING_SVAR";
  readonly severity: "warning";
  readonly card: string | null;
  readonly message: string;
}

export interface FixtureMetadata {
  readonly fileName: string;
  readonly archetype: string;
  readonly format: string;
  readonly sourceUrl: string;
  readonly event: string;
  readonly eventDate: string;
  readonly retrievedAt: string;
}

export interface DeckPin {
  readonly path: string;
  readonly sha256: string;
  readonly fixture: FixtureMetadata | null;
}

export interface GameResult {
  readonly gameNumber: number;
  readonly seed: number | null;
  readonly status: GameStatus;
  readonly winner: "primary" | "opponent" | null;
  readonly turns: number | null;
  readonly elapsedMs: number;
  readonly peakRssKb: number | null;
  readonly exitCode: number | null;
  readonly failureReason: string | null;
  readonly stdoutPath: string | null;
  readonly stderrPath: string | null;
  readonly telemetryPath: string | null;
  readonly telemetryEventCount: number;
  readonly telemetryEventCounts: Partial<Record<TelemetryEventType, number>>;
  readonly diagnostics: readonly ForgeDiagnostic[];
  readonly batchNumber: number | null;
}

export interface MetricDistribution {
  readonly average: number | null;
  readonly p50: number | null;
  readonly p95: number | null;
}

export interface SimulationSummary {
  readonly requestedGames: number;
  readonly completedGames: number;
  readonly drawnGames: number;
  readonly timedOutGames: number;
  readonly failedGames: number;
  readonly primaryWins: number;
  readonly opponentWins: number;
  readonly completionRate: number | null;
  readonly primaryWinRate: number | null;
  readonly elapsedMs: MetricDistribution;
  readonly turns: MetricDistribution;
  readonly telemetry: {
    readonly gamesWithTelemetry: number;
    readonly eventCount: number;
    readonly byType: Record<TelemetryEventType, number>;
  };
  readonly diagnostics: {
    readonly count: number;
    readonly cardScriptWarningCount: number;
    readonly affectedCards: readonly string[];
  };
}

export interface SimulationReport {
  readonly schemaVersion: 1;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly primaryDeck: string;
  readonly opponentDeck: string;
  readonly primaryDeckPin: DeckPin;
  readonly opponentDeckPin: DeckPin;
  readonly forgeJar: string | null;
  readonly browserEngine?: { readonly name: string; readonly version: string; readonly upstream: string };
  readonly engineClockSeconds: number | null;
  readonly hostTimeoutSeconds: number;
  readonly executionMode: "isolated" | "batch" | "browser";
  readonly batchSize: number | null;
  readonly baseSeed: number | null;
  readonly games: readonly GameResult[];
  readonly summary: SimulationSummary;
}
