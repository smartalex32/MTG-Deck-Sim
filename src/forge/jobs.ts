// Local Forge job manager: validates run requests from the browser,
// writes their decks into a fresh run folder, and runs one Forge matchup at a time.
// Forge stays an external process (ADR 0001); this only orchestrates the existing runner.

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { runSimulation, type SimulationOptions } from "./simulation.ts";
import type { SimulationReport } from "./types.ts";

const MAX_GAMES_PER_RUN = 100;
const MAX_DECK_BYTES = 64 * 1024;
const MAX_NAME_LENGTH = 80;
/** Runs in line, the running one included. */
const MAX_UNFINISHED = 4;
/** Games per Forge JVM; keeps one slow game from costing the whole run. */
const BATCH_SIZE = 5;

interface ForgeLabConfig {
  readonly forgeJar: string | null;
  readonly java: string;
  readonly runsDirectory: string;
}

export interface ForgeLabStatus {
  readonly ready: boolean;
  readonly forgeJar: string | null;
  readonly java: string;
  readonly problems: readonly string[];
}

interface RunDeckInput {
  readonly name: string;
  readonly dck: string;
}

interface RunRequest {
  readonly primary: RunDeckInput;
  readonly opponent: RunDeckInput;
  readonly games: number;
  readonly seed: number | null;
}

export type JobState = "queued" | "running" | "done" | "failed" | "stopped";

export interface ForgeJob {
  readonly id: string;
  readonly state: JobState;
  readonly primaryName: string;
  readonly opponentName: string;
  readonly requestedGames: number;
  readonly finishedGames: number;
  readonly error: string | null;
  /** A stopped run reports the games it finished, if any. */
  readonly report: SimulationReport | null;
}

function findFile(directory: string, pattern: RegExp, depth: number): string | null {
  if (!existsSync(directory) || depth < 0) return null;
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) if (entry.isFile() && pattern.test(entry.name)) return join(directory, entry.name);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findFile(join(directory, entry.name), pattern, depth - 1);
    if (found) return found;
  }
  return null;
}

/** Resolves Forge and Java from FORGE_JAR / FORGE_JAVA, else from .tools/ (scripts/setup-forge.sh), else `java` on PATH. */
export function resolveForgeConfig(root: string, env: NodeJS.ProcessEnv = process.env): ForgeLabConfig {
  const tools = join(root, ".tools");
  const forgeJar = env.FORGE_JAR || findFile(tools, /^forge-gui-desktop-.*-jar-with-dependencies\.jar$/, 2);
  const bundledJava = [join(tools, "jre-17", "bin", "java"), join(tools, "jre-17", "Contents", "Home", "bin", "java")].find(existsSync);
  return {
    forgeJar: forgeJar || null,
    java: env.FORGE_JAVA || bundledJava || "java",
    runsDirectory: join(root, "runs", "lab"),
  };
}

function checkJava(java: string): Promise<string | null> {
  return new Promise((complete) => {
    execFile(java, ["-version"], { timeout: 15_000 }, (error, _stdout, stderr) => {
      if (error) return complete(`Java could not start (${java}). Run scripts/setup-forge.sh or set FORGE_JAVA.`);
      const major = /version "(\d+)/.exec(stderr)?.[1];
      if (major && Number(major) < 17) return complete(`Forge needs Java 17+, found Java ${major}.`);
      complete(null);
    });
  });
}

function slug(name: string): string {
  return name.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "deck";
}

function parseDeck(value: unknown, label: string): RunDeckInput {
  if (typeof value !== "object" || value === null) throw new Error(`${label} deck is missing.`);
  const { name, dck } = value as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || name.length > MAX_NAME_LENGTH) throw new Error(`${label} deck needs a name up to ${MAX_NAME_LENGTH} characters.`);
  if (typeof dck !== "string" || !/^\[Main\]$/m.test(dck)) throw new Error(`${label} deck is not Forge .dck text.`);
  if (new TextEncoder().encode(dck).byteLength > MAX_DECK_BYTES) throw new Error(`${label} deck is too large.`);
  return { name: name.trim(), dck };
}

const hasCommander = (deck: RunDeckInput) => /^\[Commander\]$/m.test(deck.dck);

/** Validates an untrusted run request body. */
export function parseRunRequest(body: unknown): RunRequest {
  if (typeof body !== "object" || body === null) throw new Error("Request body must be a JSON object.");
  const raw = body as Record<string, unknown>;
  const games = raw.games;
  if (typeof games !== "number" || !Number.isSafeInteger(games) || games < 1 || games > MAX_GAMES_PER_RUN) {
    throw new Error(`Games must be a whole number from 1 to ${MAX_GAMES_PER_RUN}.`);
  }
  const seed = raw.seed ?? null;
  if (seed !== null && (typeof seed !== "number" || !Number.isSafeInteger(seed) || seed < 0)) throw new Error("Seed must be a non-negative whole number.");
  const primary = parseDeck(raw.primary, "Primary");
  const opponent = parseDeck(raw.opponent, "Opponent");
  if (hasCommander(primary) !== hasCommander(opponent)) throw new Error("Forge needs a commander in both decks or in neither.");
  return { primary, opponent, games, seed: seed as number | null };
}

type Simulate = (options: SimulationOptions) => Promise<SimulationReport>;

export function createForgeJobManager(config: ForgeLabConfig, simulate: Simulate = runSimulation) {
  const jobs = new Map<string, ForgeJob>();
  const stops = new Map<string, AbortController>();
  let chain: Promise<void> = Promise.resolve();
  let sequence = 0;
  let javaProblem: Promise<string | null> | null = null;

  const update = (id: string, patch: Partial<ForgeJob>) => {
    const current = jobs.get(id);
    if (current) jobs.set(id, { ...current, ...patch });
  };

  async function status(): Promise<ForgeLabStatus> {
    const problems: string[] = [];
    if (!config.forgeJar) problems.push("Forge is not installed. Run scripts/setup-forge.sh or set FORGE_JAR.");
    else if (!existsSync(config.forgeJar)) problems.push(`Forge jar not found: ${basename(config.forgeJar)}.`);
    javaProblem ??= checkJava(config.java);
    const java = await javaProblem;
    if (java) {
      problems.push(java);
      javaProblem = null; // Re-check after the user fixes it.
    }
    return { ready: problems.length === 0, forgeJar: config.forgeJar ? basename(config.forgeJar) : null, java: config.java, problems };
  }

  async function execute(id: string, request: RunRequest, signal: AbortSignal) {
    if (signal.aborted) return;
    update(id, { state: "running" });
    try {
      const forgeJar = config.forgeJar;
      if (!forgeJar) throw new Error("Forge is not installed.");
      const directory = join(config.runsDirectory, id);
      const decks = join(directory, "decks");
      await mkdir(decks, { recursive: true });
      // File names carry the deck names into report.json; the opponent gets a suffix if they match.
      const primaryName = slug(request.primary.name);
      let opponentName = slug(request.opponent.name);
      if (opponentName === primaryName) opponentName = `${opponentName}-opponent`;
      const primaryDeck = join(decks, `${primaryName}.dck`);
      const opponentDeck = join(decks, `${opponentName}.dck`);
      await Promise.all([writeFile(primaryDeck, request.primary.dck), writeFile(opponentDeck, request.opponent.dck)]);
      let finished = 0;
      const report = await simulate({
        primaryDeck,
        opponentDeck,
        forgeJar,
        javaExecutable: config.java,
        games: request.games,
        batchSize: Math.min(BATCH_SIZE, request.games),
        baseSeed: request.seed,
        includeGameLog: true,
        engineClockSeconds: 120,
        hostTimeoutSeconds: 180,
        outputDirectory: directory,
        format: hasCommander(request.primary) ? "commander" : undefined,
        signal,
        onGame: () => update(id, { finishedGames: ++finished }),
      });
      if (signal.aborted) update(id, { state: "stopped", report: finished ? report : null });
      else update(id, { state: "done", finishedGames: request.games, report });
    } catch (error) {
      update(id, { state: "failed", error: error instanceof Error ? error.message : String(error) });
    }
  }

  function start(request: RunRequest): ForgeJob {
    if (stops.size >= MAX_UNFINISHED) throw new Error("Forge is busy: several runs are already waiting. Try again when one is done.");
    // Whoever knows the id can read and stop the run, so it cannot be guessed.
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${++sequence}-${randomBytes(6).toString("hex")}`;
    const job: ForgeJob = {
      id,
      state: "queued",
      primaryName: request.primary.name,
      opponentName: request.opponent.name,
      requestedGames: request.games,
      finishedGames: 0,
      error: null,
      report: null,
    };
    jobs.set(id, job);
    const stop = new AbortController();
    stops.set(id, stop);
    chain = chain.then(() => execute(id, request, stop.signal)).finally(() => stops.delete(id));
    return job;
  }

  /** Ends a queued run at once and a running one as soon as Forge has exited. */
  function stop(id: string): ForgeJob | null {
    stops.get(id)?.abort();
    if (jobs.get(id)?.state === "queued") update(id, { state: "stopped" });
    return jobs.get(id) ?? null;
  }

  return { status, start, stop, get: (id: string) => jobs.get(id) ?? null };
}

export type ForgeJobManager = ReturnType<typeof createForgeJobManager>;
