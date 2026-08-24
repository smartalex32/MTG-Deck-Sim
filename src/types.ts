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
}
