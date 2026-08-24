export type GameStatus = "completed" | "draw" | "timed_out" | "failed";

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
  readonly stdoutPath: string;
  readonly stderrPath: string;
  readonly telemetryPath: string | null;
  readonly telemetryEventCount: number;
  readonly telemetryEventCounts: Partial<Record<TelemetryEventType, number>>;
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
}

export interface SimulationReport {
  readonly schemaVersion: 1;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly primaryDeck: string;
  readonly opponentDeck: string;
  readonly forgeJar: string;
  readonly engineClockSeconds: number;
  readonly hostTimeoutSeconds: number;
  readonly baseSeed: number | null;
  readonly games: readonly GameResult[];
  readonly summary: SimulationSummary;
}
