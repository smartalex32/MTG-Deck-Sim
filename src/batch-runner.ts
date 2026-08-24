import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseForgeDiagnostics } from "./diagnostics.ts";
import { splitForgeBatchOutput } from "./parser.ts";
import { executeForge } from "./runner.ts";
import { normalizeForgeLog } from "./telemetry.ts";
import type { GameResult } from "./types.ts";

export interface RunBatchInput {
  readonly batchNumber: number;
  readonly firstGameNumber: number;
  readonly gameCount: number;
  readonly primaryDeck: string;
  readonly opponentDeck: string;
  readonly forgeJar: string;
  readonly javaExecutable: string;
  readonly outputDirectory: string;
  readonly engineClockSeconds: number;
  readonly hostTimeoutSeconds: number;
  readonly seed: number | null;
  readonly includeGameLog: boolean;
}

/** Runs multiple Forge games in one JVM and emits game-level artifacts from terminal result markers. */
export async function runBatch(input: RunBatchInput): Promise<readonly GameResult[]> {
  const batchDirectory = join(input.outputDirectory, "batches", String(input.batchNumber).padStart(4, "0"));
  const appData = join(batchDirectory, "forge-appdata");
  const deckDirectory = join(appData, "Forge", "decks", "constructed");
  await mkdir(deckDirectory, { recursive: true });
  await Promise.all([
    copyFile(resolve(input.primaryDeck), join(deckDirectory, "primary.dck")),
    copyFile(resolve(input.opponentDeck), join(deckDirectory, "opponent.dck")),
  ]);
  const args = ["-jar", resolve(input.forgeJar), "sim", "-d", "primary.dck", "opponent.dck", "-n", String(input.gameCount), "-c", String(input.engineClockSeconds)];
  if (input.seed !== null) args.push("-s", String(input.seed));
  if (!input.includeGameLog) args.push("-q");
  const java = input.javaExecutable === "java" ? "java" : resolve(input.javaExecutable);
  // The configured host timeout is a per-game budget; a batch has one JVM but many games.
  const executed = await executeForge(java, args, dirname(resolve(input.forgeJar)), input.hostTimeoutSeconds * input.gameCount * 1000, { APPDATA: appData });
  await Promise.all([writeFile(join(batchDirectory, "stdout.log"), executed.stdout), writeFile(join(batchDirectory, "stderr.log"), executed.stderr)]);
  const parsedGames = splitForgeBatchOutput(executed.stdout);
  const results: GameResult[] = [];
  for (let index = 0; index < input.gameCount; index += 1) {
    const gameNumber = input.firstGameNumber + index;
    const gameDirectory = join(input.outputDirectory, "games", String(gameNumber).padStart(4, "0"));
    await mkdir(gameDirectory, { recursive: true });
    const parsedGame = parsedGames[index];
    const stdout = parsedGame?.output ?? "";
    const stdoutPath = join(gameDirectory, "stdout.log");
    const stderrPath = join(batchDirectory, "stderr.log");
    await writeFile(stdoutPath, stdout);
    const telemetry = input.includeGameLog ? normalizeForgeLog(stdout) : null;
    const telemetryPath = telemetry === null ? null : join(gameDirectory, "telemetry.json");
    if (telemetryPath !== null) await writeFile(telemetryPath, `${JSON.stringify(telemetry, null, 2)}\n`);
    const telemetryEventCounts: GameResult["telemetryEventCounts"] = {};
    for (const event of telemetry ?? []) telemetryEventCounts[event.type] = (telemetryEventCounts[event.type] ?? 0) + 1;
    const fallbackReason = executed.timedOut ? "batch host timeout" : executed.spawnError ?? (executed.exitCode === 0 ? "batch result not found" : `forge exited with code ${executed.exitCode}`);
    results.push({
      gameNumber, seed: null,
      status: parsedGame ? parsedGame.parsed.status : executed.timedOut ? "timed_out" : "failed",
      winner: parsedGame?.parsed.winner ?? null, turns: parsedGame?.parsed.turns ?? null,
      elapsedMs: parsedGame?.elapsedMs ?? 0, peakRssKb: executed.peakRssKb, exitCode: executed.exitCode,
      failureReason: parsedGame?.parsed.failureReason ?? fallbackReason, stdoutPath, stderrPath,
      telemetryPath, telemetryEventCount: telemetry?.length ?? 0, telemetryEventCounts,
      diagnostics: [
        ...parseForgeDiagnostics(stdout),
        ...(index === 0 ? parseForgeDiagnostics(executed.stderr) : []),
      ],
      batchNumber: input.batchNumber,
    });
  }
  return results;
}
