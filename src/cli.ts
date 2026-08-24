import { access, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runGame } from "./runner.ts";
import { runBatch } from "./batch-runner.ts";
import { summarizeGames } from "./metrics.ts";
import { describeDeck } from "./fixtures.ts";
import type { SimulationReport } from "./types.ts";

const values = parseArguments(process.argv.slice(2));
if (values.help) {
  console.log("Usage: node --experimental-strip-types src/cli.ts --primary <deck.dck> --opponent <deck.dck> --forge-jar <forge.jar> --games <count> [--batch-size <count>] [--java <java>] [--seed <integer>] [--full-log] [--output runs/latest]");
  process.exit(0);
}

const primaryDeck = required(values, "primary");
const opponentDeck = required(values, "opponent");
const forgeJar = required(values, "forge-jar");
const javaExecutable = values.java ?? "java";
const games = positiveInteger(required(values, "games"), "games");
const batchSize = positiveInteger(values["batch-size"] ?? "1", "batch-size");
const baseSeed = values.seed === undefined ? null : safeInteger(values.seed, "seed");
const includeGameLog = values["full-log"] === "true";
const engineClockSeconds = positiveInteger(values["engine-clock-seconds"] ?? "60", "engine-clock-seconds");
const hostTimeoutSeconds = positiveInteger(values["host-timeout-seconds"] ?? "75", "host-timeout-seconds");
const outputDirectory = resolve(values.output ?? `runs/${new Date().toISOString().replace(/[:.]/g, "-")}`);

await Promise.all([
  assertReadable(primaryDeck),
  assertReadable(opponentDeck),
  assertReadable(forgeJar),
  javaExecutable === "java" ? Promise.resolve() : assertReadable(javaExecutable),
]);
const [primaryDeckPin, opponentDeckPin] = await Promise.all([describeDeck(primaryDeck), describeDeck(opponentDeck)]);
await mkdir(outputDirectory, { recursive: true });

const startedAt = new Date().toISOString();
const results = [];
for (let gameNumber = 1, batchNumber = 1; gameNumber <= games; batchNumber += 1) {
  const seed = baseSeed === null ? null : baseSeed + gameNumber - 1;
  if (seed !== null && !Number.isSafeInteger(seed)) throw new Error("seed sequence exceeds JavaScript safe integer range");
  const count = Math.min(batchSize, games - gameNumber + 1);
  const batchResults = batchSize === 1
    ? [await runGame({ gameNumber, primaryDeck, opponentDeck, forgeJar, javaExecutable, outputDirectory, engineClockSeconds, hostTimeoutSeconds, seed, includeGameLog })]
    : await runBatch({ batchNumber, firstGameNumber: gameNumber, gameCount: count, primaryDeck, opponentDeck, forgeJar, javaExecutable, outputDirectory, engineClockSeconds, hostTimeoutSeconds, seed, includeGameLog });
  results.push(...batchResults);
  for (const game of batchResults) console.log(`Game ${game.gameNumber}/${games}: ${game.status}${game.winner ? ` (${game.winner})` : ""}`);
  gameNumber += count;
}
const report: SimulationReport = { schemaVersion: 1, startedAt, completedAt: new Date().toISOString(), primaryDeck: resolve(primaryDeck), opponentDeck: resolve(opponentDeck), primaryDeckPin, opponentDeckPin, forgeJar: resolve(forgeJar), engineClockSeconds, hostTimeoutSeconds, executionMode: batchSize === 1 ? "isolated" : "batch", batchSize, baseSeed, games: results, summary: summarizeGames(results) };
await writeFile(resolve(outputDirectory, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(`Report written to ${resolve(outputDirectory, "report.json")}`);

function parseArguments(args: readonly string[]): Record<string, string | undefined> {
  const parsed: Record<string, string | undefined> = {};
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument.startsWith("--")) throw new Error(`Unexpected argument: ${argument}`);
    const name = argument.slice(2);
    if (name === "help" || name === "full-log") { parsed[name] = "true"; continue; }
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for --${name}`);
    parsed[name] = value;
    index += 1;
  }
  return parsed;
}

function required(values: Record<string, string | undefined>, name: string): string {
  const value = values[name];
  if (!value) throw new Error(`--${name} is required`);
  return value;
}

function positiveInteger(value: string, name: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error(`--${name} must be a positive integer`);
  return number;
}

function safeInteger(value: string, name: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`--${name} must be a safe integer`);
  return number;
}

async function assertReadable(path: string): Promise<void> {
  try { await access(resolve(path)); } catch { throw new Error(`File not found or unreadable: ${path}`); }
}
