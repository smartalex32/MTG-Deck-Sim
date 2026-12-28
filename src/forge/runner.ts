import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { parseForgeOutput } from "./parser.ts";
import { parseForgeDiagnostics } from "./diagnostics.ts";
import { normalizeForgeLog } from "./telemetry.ts";
import type { GameResult } from "./types.ts";

export interface RunGameInput {
  readonly gameNumber: number;
  readonly primaryDeck: string;
  readonly opponentDeck: string;
  readonly forgeJar: string;
  readonly javaExecutable: string;
  readonly outputDirectory: string;
  readonly engineClockSeconds: number;
  readonly hostTimeoutSeconds: number;
  readonly seed: number | null;
  readonly includeGameLog: boolean;
  /** Forge game type; "commander" adds `-f Commander`. Defaults to constructed. */
  readonly format?: ForgeFormat;
  /** Aborting kills the Forge process. */
  readonly signal?: AbortSignal;
}

export type ForgeFormat = "constructed" | "commander";

export interface ForgeUserEnvironment {
  /** Environment overrides for the Forge process. */
  readonly env: NodeJS.ProcessEnv;
  /** JVM arguments placed before `-jar`. */
  readonly jvmArgs: readonly string[];
  /** Forge deck directories the input decks are copied into. */
  readonly deckDirectories: readonly string[];
}

/**
 * Points Forge's user directory at an isolated per-run folder. Forge resolves it from
 * %APPDATA% on Windows and from user.home elsewhere (macOS: Library/Application Support/Forge,
 * Linux: .forge). Decks go in both constructed and commander folders because `sim -f Commander`
 * reads from the commander folder.
 */
export function forgeUserEnvironment(appData: string, platform: NodeJS.Platform = process.platform): ForgeUserEnvironment {
  const userDir =
    platform === "win32" ? join(appData, "Forge")
      : platform === "darwin" ? join(appData, "Library", "Application Support", "Forge")
        : join(appData, ".forge");
  return {
    env: platform === "win32" ? { APPDATA: appData } : {},
    jvmArgs: platform === "win32" ? [] : [`-Duser.home=${appData}`, "-Dapple.awt.UIElement=true", "-Dfile.encoding=UTF-8"],
    deckDirectories: [join(userDir, "decks", "constructed"), join(userDir, "decks", "commander")],
  };
}

/** Builds the Forge `sim` argument list shared by isolated and batch runs. */
export function forgeSimArgs(options: {
  readonly forgeJar: string;
  readonly jvmArgs: readonly string[];
  readonly gameCount: number;
  readonly engineClockSeconds: number;
  readonly seed: number | null;
  readonly includeGameLog: boolean;
  readonly format?: ForgeFormat;
}): string[] {
  const args = [
    ...options.jvmArgs,
    "-jar", resolve(options.forgeJar), "sim",
    "-d", "primary.dck", "opponent.dck",
    "-n", String(options.gameCount),
    "-c", String(options.engineClockSeconds),
  ];
  if (options.format === "commander") args.push("-f", "Commander");
  if (options.seed !== null) args.push("-s", String(options.seed));
  if (!options.includeGameLog) args.push("-q");
  return args;
}

/** Copies both input decks into every Forge deck directory as primary.dck / opponent.dck. */
export async function stageForgeDecks(user: ForgeUserEnvironment, primaryDeck: string, opponentDeck: string): Promise<void> {
  await Promise.all(user.deckDirectories.map(async (directory) => {
    await mkdir(directory, { recursive: true });
    await Promise.all([
      copyFile(resolve(primaryDeck), join(directory, "primary.dck")),
      copyFile(resolve(opponentDeck), join(directory, "opponent.dck")),
    ]);
  }));
}

export async function runGame(input: RunGameInput): Promise<GameResult> {
  const gameDirectory = join(input.outputDirectory, "games", String(input.gameNumber).padStart(4, "0"));
  const forgeAppDataDirectory = join(gameDirectory, "forge-appdata");
  const user = forgeUserEnvironment(forgeAppDataDirectory);
  await stageForgeDecks(user, input.primaryDeck, input.opponentDeck);

  const args = forgeSimArgs({ ...input, jvmArgs: user.jvmArgs, gameCount: 1 });
  const javaExecutable = input.javaExecutable === "java" ? "java" : resolve(input.javaExecutable);
  const executed = await executeForge(
    javaExecutable,
    args,
    dirname(resolve(input.forgeJar)),
    input.hostTimeoutSeconds * 1000,
    user.env,
    input.signal,
  );
  const stdoutPath = join(gameDirectory, "stdout.log");
  const stderrPath = join(gameDirectory, "stderr.log");
  await Promise.all([writeFile(stdoutPath, executed.stdout), writeFile(stderrPath, executed.stderr)]);
  const diagnostics = parseForgeDiagnostics(`${executed.stdout}\n${executed.stderr}`);
  const telemetry = input.includeGameLog ? normalizeForgeLog(executed.stdout) : null;
  const telemetryEventCounts = telemetry === null ? {} : countTelemetryEvents(telemetry);
  const telemetryPath = telemetry === null ? null : join(gameDirectory, "telemetry.json");
  if (telemetryPath !== null) await writeFile(telemetryPath, `${JSON.stringify(telemetry, null, 2)}\n`);

  if (executed.timedOut) {
    return result(input.gameNumber, input.seed, "timed_out", null, null, executed, "host timeout", stdoutPath, stderrPath, telemetryPath, telemetry?.length ?? 0, telemetryEventCounts, diagnostics);
  }
  if (executed.spawnError) {
    return result(input.gameNumber, input.seed, "failed", null, null, executed, executed.spawnError, stdoutPath, stderrPath, telemetryPath, telemetry?.length ?? 0, telemetryEventCounts, diagnostics);
  }

  const parsed = parseForgeOutput(executed.stdout, executed.exitCode);
  return result(input.gameNumber, input.seed, parsed.status, parsed.winner, parsed.turns, executed, parsed.failureReason, stdoutPath, stderrPath, telemetryPath, telemetry?.length ?? 0, telemetryEventCounts, diagnostics);
}

function result(
  gameNumber: number,
  seed: number | null,
  status: GameResult["status"],
  winner: GameResult["winner"],
  turns: number | null,
  executed: Executed,
  failureReason: string | null,
  stdoutPath: string,
  stderrPath: string,
  telemetryPath: string | null,
  telemetryEventCount: number,
  telemetryEventCounts: GameResult["telemetryEventCounts"],
  diagnostics: GameResult["diagnostics"],
): GameResult {
  return { gameNumber, seed, status, winner, turns, elapsedMs: executed.elapsedMs, peakRssKb: executed.peakRssKb, exitCode: executed.exitCode, failureReason, stdoutPath, stderrPath, telemetryPath, telemetryEventCount, telemetryEventCounts, diagnostics, batchNumber: null };
}

function countTelemetryEvents(events: ReturnType<typeof normalizeForgeLog>): GameResult["telemetryEventCounts"] {
  const counts: GameResult["telemetryEventCounts"] = {};
  for (const event of events) counts[event.type] = (counts[event.type] ?? 0) + 1;
  return counts;
}

export interface Executed {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly elapsedMs: number;
  readonly peakRssKb: number | null;
  readonly timedOut: boolean;
  readonly spawnError: string | null;
}

export async function executeForge(
  command: string,
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
  environment: NodeJS.ProcessEnv,
  signal?: AbortSignal,
): Promise<Executed> {
  return new Promise((complete) => {
    const startedAt = performance.now();
    const child = spawn(command, args, { cwd, shell: false, windowsHide: true, signal, killSignal: "SIGKILL", env: { ...process.env, ...environment } });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let spawnError: string | null = null;
    let peakRssKb: number | null = null;
    const memoryTimer = setInterval(async () => {
      if (!child.pid || process.platform !== "linux") return;
      try {
        const status = await readFile(`/proc/${child.pid}/status`, "utf8");
        const matched = /^VmRSS:\s+(\d+)\s+kB$/m.exec(status);
        if (matched) peakRssKb = Math.max(peakRssKb ?? 0, Number(matched[1]));
      } catch { /* Process exited between samples. */ }
    }, 250);
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", (error) => { spawnError = error.message; });
    child.on("close", (exitCode) => {
      clearTimeout(timeout);
      clearInterval(memoryTimer);
      complete({ stdout, stderr, exitCode, elapsedMs: Math.round(performance.now() - startedAt), peakRssKb, timedOut, spawnError });
    });
  });
}
