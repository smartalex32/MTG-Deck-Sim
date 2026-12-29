import type { GameDeckCopy } from "../../deck/types.ts";
import {
  aggregate,
  gameSeed,
  type GameResult,
  type MatchSummary,
} from "../../game/simulate.ts";
import type { Prepared, Reply, Work } from "../../sim/match.worker.ts";

export interface ScriptJob {
  readonly decks: readonly GameDeckCopy[];
  readonly games: number;
  readonly seed: number;
}
export interface ScriptProgress {
  done: number;
  match: MatchSummary;
  partial: readonly string[];
}

// A limit supplies no win, loss or observation. Preserve the total attempt
// count in MatchSummary.games for progress and compatibility with old history.
export function scriptSummary(results: readonly GameResult[]): MatchSummary {
  const finished = results.filter(
    (r) => r.reason === "win" || r.reason === "draw",
  );
  const measured = finished.map((game) => ({
    ...game,
    perSeat: game.perSeat.map((s) => ({
      ...s,
      // Printed mana alone misses alternative costs and discounts. Do not
      // infer a color problem, a stranded card or unused mana from it.
      problems: s.problems.filter((p) => p !== "stuck" && p !== "color"),
      stuckCards: [],
      colorScrew: false,
      unspentMana: null,
    })),
  }));
  return {
    ...aggregate(measured, 2),
    games: results.length,
    unfinished: results.length - finished.length,
  };
}

export interface PoolOptions {
  base: string;
  count: number;
  create: () => Worker;
  gameTimeout?: number;
}
export const browserPool = (): PoolOptions => ({
  base: new URL("./card-scripts/", document.baseURI).href,
  count: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 3) - 1)),
  create: () =>
    new Worker(new URL("../../sim/match.worker.ts", import.meta.url), {
      type: "module",
    }),
});

// Load and verify the pair once. Clone the compiled graph once per additional
// worker. Each worker has at most one game in flight, so a hung game is killable.
export function scriptMatch(
  job: ScriptJob,
  progress: (p: ScriptProgress) => void,
  signal: AbortSignal,
  pool: PoolOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve();
    const workers = new Map<Worker, ReturnType<typeof setTimeout>>();
    const results: GameResult[] = [];
    let next = 0,
      done = 0,
      shown = 0,
      ended = false;
    let partial: readonly string[] = [];
    function end(failed = false) {
      if (ended) return;
      ended = true;
      signal.removeEventListener("abort", stop);
      for (const [worker, timer] of workers) {
        clearTimeout(timer);
        worker.terminate();
      }
      if (failed) reject(Error("Simulator unavailable"));
      else resolve();
    }
    const stop = () => end();
    signal.addEventListener("abort", stop, { once: true });
    function assign(worker: Worker, prepared?: Prepared) {
      const index = next++;
      post(
        worker,
        { type: "game", seed: gameSeed(job.seed, index), prepared },
        index,
      );
    }
    function post(worker: Worker, message: Work, index = -1) {
      const fail = () => end(true);
      workers.set(
        worker,
        setTimeout(fail, index < 0 ? 15000 : (pool.gameTimeout ?? 5000)),
      );
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (ended) return;
        clearTimeout(workers.get(worker));
        try {
          if (data.type === "ready" && index < 0) {
            partial = data.partial;
            assign(worker);
            for (let i = 1; i < Math.min(job.games, pool.count); i++)
              assign(pool.create(), data.prepared);
          } else if (data.type === "played" && index >= 0) {
            results[index] = data.result;
            done++;
            const now = performance.now();
            if (done === 1 || done === job.games || now - shown >= 150) {
              shown = now;
              // Aggregate in game index order regardless of which worker finished first.
              progress({
                done,
                partial,
                match: scriptSummary(results.filter(Boolean)),
              });
            }
            if (done === job.games) end();
            else if (!ended && next < job.games) assign(worker);
          } else fail();
        } catch {
          fail();
        }
      };
      worker.postMessage(message);
    }
    try {
      post(pool.create(), { type: "load", decks: job.decks, base: pool.base });
    } catch {
      end(true);
    }
  });
}
