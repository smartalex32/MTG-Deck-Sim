// Worker protocol for the Commander Forge script interpreter (Card-Forge, GPL-3.0).
import type { GameDeckCopy } from "../deck/types.ts";
import { fetchScripts } from "./pack.ts";
import { play } from "./play.ts";

export type Prepared = Awaited<ReturnType<typeof fetchScripts>>;
export type Work =
  | { type: "load"; decks: readonly GameDeckCopy[]; base: string }
  | { type: "game"; seed: number; prepared?: Prepared };
export type Reply =
  | { type: "ready"; prepared: Prepared; partial: string[] }
  | { type: "played"; result: ReturnType<typeof play>["result"] }
  | { type: "failed" };

const scope = self as unknown as {
  postMessage(data: Reply): void;
  onmessage(event: MessageEvent<Work>): void;
};
let prepared: Prepared;
scope.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      prepared = await fetchScripts(data.decks, new URL(data.base));
      const mine = prepared.decks[0];
      const names = [...mine.commanders, ...mine.main]
        .filter((script) => script.missing.length)
        .map((script) => script.printedName ?? script.name);
      scope.postMessage({
        type: "ready",
        prepared,
        partial: [...new Set(names)].sort(),
      });
    } else {
      if (data.prepared) prepared = data.prepared;
      const { result } = play(
        prepared.decks,
        prepared.tokens,
        data.seed,
        undefined,
        false,
        "forge",
      );
      scope.postMessage({ type: "played", result });
    }
  } catch {
    scope.postMessage({ type: "failed" });
  }
};
