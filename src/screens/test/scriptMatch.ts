import type { GameDeckCopy } from "../../deck/types.ts";
import {
  aggregate,
  gameSeed,
  type MatchSummary,
} from "../../game/simulate.ts";
import type { SimResult } from "../../sim/insights.ts";
import type { Prepared, Reply, Work } from "../../sim/match.worker.ts";

export interface ScriptJob {
  readonly decks: readonly GameDeckCopy[];
  readonly games: number;
  readonly seed: number;
}
export interface ScriptSummary extends MatchSummary {
  readonly averageOwnTurns?: number;
}
export interface ScriptProgress {
  done: number;
  match: ScriptSummary;
  partial: readonly string[];
}

// A limit supplies no win, loss or observation. Preserve the total attempt
// count in MatchSummary.games for progress and compatibility with old history.
export function scriptSummary(
  results: readonly SimResult[],
  seats: number,
  attempts = results.length,
): ScriptSummary {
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
    ...aggregate(measured, seats),
    // Global turns / seats undercounts rounds once a seat has left.
    averageOwnTurns: finished.length
      ? finished.reduce((sum, g) => sum + g.perSeat[0].ownTurns, 0) / finished.length
      : undefined,
    games: attempts,
    unfinished: attempts - finished.length,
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

// Load and verify the decks once. Clone the compiled graph once per additional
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
    // Sparse until each worker responds. A timed-out attempt has no record.
    const results: SimResult[] = [];
    let compiled: Prepared;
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
    function finish(index: number, result: SimResult | null, worker?: Worker) {
      if (result) results[index] = result;
      done++;
      const now = performance.now();
      if (done === 1 || done === job.games || now - shown >= 150) {
        shown = now;
        // Only received records have slots. Count timeouts in attempts.
        progress({
          done,
          partial,
          match: scriptSummary(results.filter(Boolean), job.decks.length, done),
        });
      }
      if (done === job.games) end();
      else if (!ended && next < job.games) {
        if (worker) assign(worker);
        else assign(pool.create(), compiled);
      }
    }
    function post(worker: Worker, message: Work, index = -1) {
      const fail = () => end(true);
      const loading = index < 0;
      const pod = job.decks.length === 4;
      const timeout = loading ? 15000 : (pool.gameTimeout ?? (pod ? 15000 : 5000));
      const timer = setTimeout(() => {
        if (ended || workers.get(worker) !== timer) return;
        if (loading || !pod) return fail();
        // A single complex game must not discard the rest of a pod. Replace
        // this worker with a fresh copy of the already verified scripts.
        workers.delete(worker);
        worker.terminate();
        try {
          finish(index, null);
        } catch {
          fail();
        }
      }, timeout);
      workers.set(worker, timer);
      worker.onerror = worker.onmessageerror = () => {
        if (workers.get(worker) === timer) fail();
      };
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (ended || workers.get(worker) !== timer) return;
        clearTimeout(timer);
        try {
          if (data.type === "ready" && loading) {
            partial = data.partial;
            compiled = data.prepared;
            assign(worker);
            for (let i = 1; i < Math.min(job.games, pool.count); i++)
              assign(pool.create(), compiled);
          } else if (data.type === "played" && !loading) {
            finish(index, data.result, worker);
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
