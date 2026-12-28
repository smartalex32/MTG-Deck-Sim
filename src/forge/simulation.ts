import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runBatch } from "./batch-runner.ts";
import { describeDeck } from "./fixtures.ts";
import { summarizeGames } from "./metrics.ts";
import { runGame, type ForgeFormat } from "./runner.ts";
import type { GameResult, SimulationReport } from "./types.ts";

export interface SimulationOptions {
  readonly primaryDeck: string;
  readonly opponentDeck: string;
  readonly forgeJar: string;
  readonly javaExecutable: string;
  readonly games: number;
  readonly batchSize: number;
  readonly baseSeed: number | null;
  readonly includeGameLog: boolean;
  readonly engineClockSeconds: number;
  readonly hostTimeoutSeconds: number;
  readonly outputDirectory: string;
  readonly format?: ForgeFormat;
  /** Called after every finished game, in order. */
  readonly onGame?: (game: GameResult, total: number) => void;
  /** Aborting stops Forge at once; the report then covers the batches that finished. */
  readonly signal?: AbortSignal;
}

/** Runs a seeded Forge matchup in isolated or batched JVMs and writes report.json. */
export async function runSimulation(options: SimulationOptions): Promise<SimulationReport> {
  const { primaryDeck, opponentDeck, forgeJar, javaExecutable, games, batchSize, baseSeed, includeGameLog, engineClockSeconds, hostTimeoutSeconds, format, signal } = options;
  const outputDirectory = resolve(options.outputDirectory);
  const [primaryDeckPin, opponentDeckPin] = await Promise.all([describeDeck(primaryDeck), describeDeck(opponentDeck)]);
  await mkdir(outputDirectory, { recursive: true });

  const startedAt = new Date().toISOString();
  const results: GameResult[] = [];
  for (let gameNumber = 1, batchNumber = 1; gameNumber <= games && !signal?.aborted; batchNumber += 1) {
    const seed = baseSeed === null ? null : baseSeed + gameNumber - 1;
    if (seed !== null && !Number.isSafeInteger(seed)) throw new Error("seed sequence exceeds JavaScript safe integer range");
    const count = Math.min(batchSize, games - gameNumber + 1);
    const batchResults = batchSize === 1
      ? [await runGame({ gameNumber, primaryDeck, opponentDeck, forgeJar, javaExecutable, outputDirectory, engineClockSeconds, hostTimeoutSeconds, seed, includeGameLog, format, signal })]
      : await runBatch({ batchNumber, firstGameNumber: gameNumber, gameCount: count, primaryDeck, opponentDeck, forgeJar, javaExecutable, outputDirectory, engineClockSeconds, hostTimeoutSeconds, seed, includeGameLog, format, signal });
    if (signal?.aborted) break;
    results.push(...batchResults);
    for (const game of batchResults) options.onGame?.(game, games);
    gameNumber += count;
  }

  const report: SimulationReport = {
    schemaVersion: 1,
    startedAt,
    completedAt: new Date().toISOString(),
    primaryDeck: resolve(primaryDeck),
    opponentDeck: resolve(opponentDeck),
    primaryDeckPin,
    opponentDeckPin,
    forgeJar: resolve(forgeJar),
    engineClockSeconds,
    hostTimeoutSeconds,
    executionMode: batchSize === 1 ? "isolated" : "batch",
    batchSize,
    baseSeed,
    games: results,
    summary: summarizeGames(results),
  };
  await writeFile(resolve(outputDirectory, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}
