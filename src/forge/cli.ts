import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { runSimulation } from "./simulation.ts";

const values = parseArguments(process.argv.slice(2));
if (values.help) {
  console.log("Usage: node --experimental-strip-types src/forge/cli.ts --primary <deck.dck> --opponent <deck.dck> --forge-jar <forge.jar> --games <count> [--format constructed|commander] [--batch-size <count>] [--java <java>] [--seed <integer>] [--full-log] [--output runs/latest]");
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
const format = values.format ?? "constructed";
if (format !== "constructed" && format !== "commander") throw new Error("--format must be constructed or commander");
const outputDirectory = resolve(values.output ?? `runs/${new Date().toISOString().replace(/[:.]/g, "-")}`);

await Promise.all([
  assertReadable(primaryDeck),
  assertReadable(opponentDeck),
  assertReadable(forgeJar),
  javaExecutable === "java" ? Promise.resolve() : assertReadable(javaExecutable),
]);

await runSimulation({
  primaryDeck, opponentDeck, forgeJar, javaExecutable, games, batchSize, baseSeed, includeGameLog,
  engineClockSeconds, hostTimeoutSeconds, outputDirectory, format,
  onGame: (game, total) => console.log(`Game ${game.gameNumber}/${total}: ${game.status}${game.winner ? ` (${game.winner})` : ""}`),
});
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
