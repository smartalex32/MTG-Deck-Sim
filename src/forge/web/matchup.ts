import { summarizeGames } from "../metrics.ts";
import type { GameResult, SimulationReport } from "../types.ts";
import { sha256 } from "./assets.ts";

export interface MatchupDeck { name: string; dck: string }
export interface Outcome { winner: GameResult["winner"]; turns: number; elapsedMs: number }

/** An engine owns one worker. It may play again after a normal finish. */
export interface GameEngine {
  play(primary: MatchupDeck, opponent: MatchupDeck, seed: number, signal: AbortSignal): Promise<Outcome>;
  dispose(): void;
}

interface Matchup {
  primary: MatchupDeck;
  opponent: MatchupDeck;
  games: number;
  engine: NonNullable<SimulationReport["browserEngine"]>;
  create: () => GameEngine;
  signal: AbortSignal;
  progress: (finished: number) => void;
  workers: number;
  timeoutMs?: number;
  baseSeed?: number;
}

export function workerCount(device: Pick<Navigator, "hardwareConcurrency" | "userAgent" | "maxTouchPoints"> & { deviceMemory?: number }) {
  // One instance can grow past 2 GB. Be conservative on touch devices and when memory is unknown.
  if (device.maxTouchPoints > 1 || /Android|Mobile/i.test(device.userAgent)) return 1;
  return device.hardwareConcurrency >= 8 && (device.deviceMemory ?? 0) >= 8 ? 2 : 1;
}

async function pin(deck: MatchupDeck) {
  const name = deck.name.replace(/[/\\:]/g, " ").trim() || "Untitled deck";
  return { path: name + ".dck", sha256: await sha256(new TextEncoder().encode(deck.dck).buffer), fixture: null };
}

export async function runMatchup(options: Matchup): Promise<SimulationReport> {
  const { primary, opponent, games, signal, engine, timeoutMs = 180_000 } = options;
  // The upstream worker interprets zero as a request for a clock seed.
  const baseSeed = options.baseSeed ?? 1 + Math.floor(Math.random() * (2147483646 - games));
  if (!Number.isSafeInteger(games) || games < 1 || games > 100 || !Number.isSafeInteger(baseSeed) || baseSeed < 1 || baseSeed + games > 2147483647) {
    throw new Error("Choose 1 to 100 games with positive 31-bit seeds.");
  }
  const [primaryDeckPin, opponentDeckPin] = await Promise.all([pin(primary), pin(opponent)]);
  const startedAt = new Date().toISOString();
  const results: GameResult[] = [];
  const stop = new AbortController();
  const runSignal = AbortSignal.any([signal, stop.signal]);
  let next = 1;

  async function worker() {
    let instance: GameEngine | undefined;
    try {
      while (!runSignal.aborted && next <= games) {
        const gameNumber = next++;
        const seed = baseSeed + gameNumber - 1;
        const start = performance.now();
        const limit = new AbortController();
        const timer = setTimeout(() => limit.abort(), timeoutMs);
        const gameSignal = AbortSignal.any([runSignal, limit.signal]);
        // A hung engine may never acknowledge cancellation. Disposal must not wait for it.
        let cancel: () => void;
        const cancelled = new Promise<never>((_, reject) => {
          cancel = () => reject(gameSignal.reason);
          gameSignal.addEventListener("abort", cancel, { once: true });
        });
        let outcome: Pick<GameResult, "status" | "winner" | "turns" | "elapsedMs" | "failureReason">;
        try {
          instance ??= options.create();
          const result = await Promise.race([instance.play(primary, opponent, seed, gameSignal), cancelled]);
          outcome = { ...result, status: result.winner ? "completed" : "draw", failureReason: null };
        } catch (error) {
          instance?.dispose();
          instance = undefined;
          if (runSignal.aborted) return;
          outcome = {
            winner: null, turns: null, elapsedMs: Math.round(performance.now() - start),
            status: limit.signal.aborted ? "timed_out" : "failed",
            failureReason: limit.signal.aborted ? "Game time limit reached" : error instanceof Error ? error.message : String(error),
          };
        } finally {
          clearTimeout(timer);
          gameSignal.removeEventListener("abort", cancel!);
        }
        if (runSignal.aborted) return;
        results.push({
          gameNumber, seed, ...outcome, peakRssKb: null, exitCode: null, stdoutPath: null, stderrPath: null,
          batchNumber: null, diagnostics: [], telemetryPath: null, telemetryEventCount: 0, telemetryEventCounts: {},
        });
        options.progress(results.length);
      }
    } finally {
      instance?.dispose();
    }
  }

  try {
    const count = Math.max(1, Math.min(games, options.workers, 2));
    await Promise.all(Array.from({ length: count }, worker));
  } finally {
    stop.abort();
  }
  results.sort((a, b) => a.gameNumber - b.gameNumber);
  return {
    schemaVersion: 1, startedAt, completedAt: new Date().toISOString(),
    primaryDeck: primaryDeckPin.path, opponentDeck: opponentDeckPin.path, primaryDeckPin, opponentDeckPin,
    executionMode: "browser", browserEngine: engine, forgeJar: null, engineClockSeconds: null,
    hostTimeoutSeconds: Math.ceil(timeoutMs / 1000), batchSize: null, baseSeed,
    games: results, summary: summarizeGames(results),
  };
}
