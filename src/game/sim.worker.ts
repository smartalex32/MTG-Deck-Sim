// Runs simulations off the main thread. One job at a time; post "cancel" to stop it.
//   const worker = new Worker(new URL("./sim.worker.ts", import.meta.url), { type: "module" });
import type { GameDeckCopy } from "../deck/types.ts";
import { aggregate, gameSeed, goldfishReport, goldfishRun, playGame } from "./simulate.ts";
import type { GameOptions, GameResult, GoldfishReport, GoldfishRun, MatchSummary } from "./simulate.ts";

export type SimRequest =
  | { readonly type: "match"; readonly job: number; readonly decks: readonly GameDeckCopy[]; readonly games: number; readonly seed: number; readonly options?: Omit<GameOptions, "seed"> }
  | { readonly type: "goldfish"; readonly job: number; readonly deck: GameDeckCopy; readonly runs: number; readonly seed: number }
  | { readonly type: "cancel" };

/** "progress" carries the result so far. "done" follows also after a cancel, with what was finished. */
export type SimResponse =
  | { readonly type: "progress" | "done"; readonly job: number; readonly done: number; readonly total: number; readonly cancelled: boolean; readonly match?: MatchSummary; readonly goldfish?: GoldfishReport }
  | { readonly type: "error"; readonly job: number; readonly message: string };

const scope = self as unknown as { postMessage(message: SimResponse): void; onmessage: ((event: MessageEvent<SimRequest>) => void) | null };
const PROGRESS_MS = 150;
let current = 0;

async function run<T>(job: number, total: number, play: (index: number) => T, report: (results: readonly T[]) => Partial<SimResponse>): Promise<void> {
  const token = ++current;
  const results: T[] = [];
  let shown = performance.now();
  const post = (type: "progress" | "done") => scope.postMessage({ type, job, done: results.length, total, cancelled: token !== current, ...report(results) } as SimResponse);
  try {
    while (results.length < total && token === current) {
      results.push(play(results.length));
      if (performance.now() - shown < PROGRESS_MS) continue;
      post("progress");
      // Let a cancel message in.
      await new Promise((resolve) => setTimeout(resolve, 0));
      shown = performance.now();
    }
    post("done");
  } catch (error) {
    scope.postMessage({ type: "error", job, message: error instanceof Error ? error.message : "The simulation stopped" });
  }
}

scope.onmessage = ({ data }) => {
  if (data.type === "cancel") current++;
  else if (data.type === "match") {
    void run<GameResult>(data.job, data.games, (i) => playGame(data.decks, { ...data.options, seed: gameSeed(data.seed, i) }), (results) => ({ match: aggregate(results, data.decks.length) }));
  } else void run<GoldfishRun>(data.job, data.runs, (i) => goldfishRun(data.deck, gameSeed(data.seed, i)), (results) => ({ goldfish: goldfishReport(results) }));
};
