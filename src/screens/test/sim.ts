import type { MatchSummary, GoldfishReport } from "../../game/simulate.ts";
import { browserPool, scriptMatch, type PoolOptions } from "./scriptMatch.ts";
import type { SimRequest, SimResponse } from "../../game/sim.worker.ts";

type Job = SimRequest extends infer R ? (R extends { job: number } ? Omit<R, "job"> : never) : never;
export type Simulator = "table" | "script";
export interface Progress { readonly engine?: Simulator; readonly partial?: readonly string[]; readonly fallback?: boolean; readonly done: number; readonly match?: MatchSummary; readonly goldfish?: GoldfishReport }

/** Runs one simulation in its own worker. An abort resolves with whatever was finished. */
function original(job: Job, onProgress: (progress: Progress) => void, signal: AbortSignal): Promise<Progress> {
  return new Promise((resolve, reject) => {
    let latest: Progress = { done: 0 };
    if (signal.aborted) return resolve(latest);
    const worker = new Worker(new URL("../../game/sim.worker.ts", import.meta.url), { type: "module" });
    const stop = () => { worker.terminate(); resolve(latest); };
    const end = () => { signal.removeEventListener("abort", stop); worker.terminate(); };
    signal.addEventListener("abort", stop, { once: true });
    worker.onerror = worker.onmessageerror = () => { end(); reject(new Error("The simulation could not start. Reload the page and try again.")); };
    worker.onmessage = ({ data }: MessageEvent<SimResponse>) => {
      if (data.type === "error") { end(); reject(new Error(`The simulation stopped: ${data.message}`)); return; }
      latest = data;
      onProgress(latest);
      if (data.type === "done") { end(); resolve(latest); }
    };
    worker.postMessage({ ...job, job: 1 } as SimRequest);
  });
}

export const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export function usesScripts(job: Job) {
  return job.type === "match" && (job.decks.length === 2 || job.decks.length === 4) && job.decks.every(deck => deck.format === "commander");
}

// Retry the entire matchup on failure. Never combine two simulators' games.
export async function simulate(job: Job, onProgress: (progress: Progress) => void, signal: AbortSignal,
  pool: () => PoolOptions = browserPool, legacy = original): Promise<Progress> {
  const attempt = job.type === "match" && usesScripts(job);
  let latest: Progress = {done: 0};
  if (attempt && !signal.aborted) {
    try {
      if (job.decks.some(deck => !deck.commanders.length)) throw Error("Missing commander");
      await scriptMatch(job, p => {
        latest = {...p, engine:"script"};
        onProgress(latest);
      }, signal, pool());
      return latest;
    } catch {
      if (signal.aborted) return latest;
      // Clear any provisional result before a retry, even if Stop follows immediately.
      latest = { done: 0, engine: "table", fallback: true };
      onProgress(latest);
    }
  }
  if(signal.aborted) return latest;
  const tag = (p:Progress): Progress => ({...p,engine:"table",fallback:attempt});
  return tag(await legacy(job, p=>onProgress(tag(p)),signal));
}
