import type { MatchSummary, GoldfishReport } from "../../game/simulate.ts";
import type { SimRequest, SimResponse } from "../../game/sim.worker.ts";

type Job = SimRequest extends infer R ? (R extends { job: number } ? Omit<R, "job"> : never) : never;
export interface Progress { readonly done: number; readonly match?: MatchSummary; readonly goldfish?: GoldfishReport }

/** Runs one simulation in its own worker. An abort resolves with whatever was finished. */
export function simulate(job: Job, onProgress: (progress: Progress) => void, signal: AbortSignal): Promise<Progress> {
  return new Promise((resolve, reject) => {
    let latest: Progress = { done: 0 };
    if (signal.aborted) return resolve(latest);
    const worker = new Worker(new URL("../../game/sim.worker.ts", import.meta.url), { type: "module" });
    const stop = () => { worker.terminate(); resolve(latest); };
    const end = () => { signal.removeEventListener("abort", stop); worker.terminate(); };
    signal.addEventListener("abort", stop, { once: true });
    worker.onerror = () => { end(); reject(new Error("The simulation could not start. Reload the page and try again.")); };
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
