export type GameStatus = "completed" | "draw" | "timed_out" | "failed";

export interface GameResult {
  readonly gameNumber: number;
  readonly status: GameStatus;
  readonly winner: "primary" | "opponent" | null;
  readonly turns: number | null;
  readonly elapsedMs: number;
  readonly peakRssKb: number | null;
  readonly exitCode: number | null;
  readonly failureReason: string | null;
  readonly stdoutPath: string;
  readonly stderrPath: string;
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
  readonly games: readonly GameResult[];
}
