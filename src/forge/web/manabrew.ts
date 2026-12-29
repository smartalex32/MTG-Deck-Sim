import { engineRoot, loadWasm, type Manifest } from "./assets.ts";
import { runMatchup, workerCount, type GameEngine, type MatchupDeck, type Outcome } from "./matchup.ts";

type Card = { identity: { name: string }; count: number };

/** DeckLab exports by name, with one section per zone. */
export function readDck(text: string) {
  const main: Card[] = [], commanders: Card[] = [], sideboard: Card[] = [];
  let zone: Card[] | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const header = /^\[(.+)\]$/.exec(line)?.[1].toLowerCase();
    if (header) {
      zone = header === "main" ? main : header === "commander" ? commanders : header === "sideboard" ? sideboard : undefined;
    } else if (zone && line && !line.startsWith("#")) {
      const entry = /^(\d+)\s+([^|]+)/.exec(line);
      if (!entry || !Number.isSafeInteger(+entry[1]) || +entry[1] < 1) throw new Error(`Check this Forge deck entry: ${line}`);
      // Forge indexes split cards by either half ("Fire" resolves to "Fire // Ice").
      const name = entry[2].split(" // ")[0].trim();
      zone.push({ count: +entry[1], identity: { name } });
    }
  }
  if (!main.length) throw new Error("Add cards to the main deck before running Forge.");
  return { format: commanders.length ? "commander" : "standard", cards: main, commanders, sideboard };
}

interface GameView { gameOver: boolean; winnerId?: string | null; turn: number }

export function finalOutcome(event: string, view?: GameView, message?: string): Omit<Outcome, "elapsedMs"> {
  if (event === "game:forced_end") throw new Error(message || "Forge ended the game unexpectedly.");
  if (event !== "game:over" || view?.gameOver !== true || !Number.isSafeInteger(view.turn) || view.turn < 0) {
    throw new Error("Forge stopped without a final game state.");
  }
  const { winnerId } = view;
  if (winnerId != null && winnerId !== "player-0" && winnerId !== "player-1") throw new Error("Forge returned an unknown winner.");
  // Manabrew counts individual turns. Java Forge's Game Outcome counts pairs of turns.
  return { winner: winnerId === "player-0" ? "primary" : winnerId === "player-1" ? "opponent" : null, turns: Math.ceil(view.turn / 2) };
}

type EngineConstructor = new (platform: object, callbacks: object) => {
  startMultiplayerGame(args: object): Promise<unknown>;
  dispose(): void;
};

// Use the upstream engine and seat protocol with our own URL binding. Its forge.js
// entry expects bundler-only ?url imports and only forwards worker errors during init.
function adapter(Engine: EngineConstructor, root: URL, wasm: string): GameEngine {
  let view: GameView | undefined;
  let finish: (result: Omit<Outcome, "elapsedMs">) => void;
  let fail: (error: unknown) => void;
  const engine = new Engine({
    locations: () => ({ launcher: new URL("forgeharness.js", root).href, wasm }),
    unsupported: () => null,
    spawnWorker() {
      const worker = new Worker(new URL("forge-engine.worker.js", root));
      return {
        postMessage: (message: unknown) => worker.postMessage(message),
        terminate: () => worker.terminate(),
        onMessage: (receive: (data: unknown) => void) => { worker.onmessage = (event) => receive(event.data); },
        onError: (reject: (error: Error) => void) => {
          worker.onerror = (event) => {
            const error = new Error(event.message || "The Forge worker could not start. Check the engine files.");
            reject(error);
            fail(error);
          };
          worker.onmessageerror = () => fail(new Error("Forge sent an unreadable message."));
        },
      };
    },
  }, {
    onState(state: { gameView: GameView }) { view = state.gameView; },
    onError(error: unknown) { fail(error); },
    onEvent(event: string, payload: { message?: string }) {
      if (event !== "game:over" && event !== "game:forced_end") return;
      try { finish(finalOutcome(event, view, payload?.message)); } catch (error) { fail(error); }
    },
  });
  return {
    async play(primary, opponent, seed, signal) {
      signal.throwIfAborted();
      view = undefined;
      const started = performance.now();
      const outcome = await new Promise<Omit<Outcome, "elapsedMs">>((resolve, reject) => {
        finish = resolve;
        fail = reject;
        const decks = [readDck(primary.dck), readDck(opponent.dck)];
        void engine.startMultiplayerGame({
          decks, playerNames: ["Primary", "Opponent"], enginePlayerIndex: 0, forgeAiSeats: [0, 1],
          seed, snapshotRecording: false, startingLife: decks[0].commanders.length ? 40 : 20,
        }).catch(reject);
      });
      return { ...outcome, elapsedMs: Math.round(performance.now() - started) };
    },
    dispose: () => engine.dispose(),
  };
}

export async function playInBrowser(manifest: Manifest, primary: MatchupDeck, opponent: MatchupDeck, games: number,
  signal: AbortSignal, download: (loaded: number) => void, progress: (finished: number) => void) {
  if (readDck(primary.dck).format !== readDck(opponent.dck).format) throw new Error("Choose two Commander decks or two decks without commanders.");
  const root = engineRoot(manifest);
  const url = new URL("engine.js", root).href;
  signal.throwIfAborted();
  const { ForgeEngine } = await import(/* @vite-ignore */ url).catch(() => {
    throw new Error("Forge could not load its engine files. Check your connection and try again.");
  });
  const blob = await loadWasm(manifest, signal, download);
  signal.throwIfAborted();
  const wasm = URL.createObjectURL(blob);
  try {
    progress(0);
    return await runMatchup({
      primary, opponent, games, signal, progress, workers: workerCount(navigator),
      engine: { name: "Manabrew Forge", version: manifest.version, upstream: manifest.upstream },
      create: () => adapter(ForgeEngine, root, wasm),
    });
  } finally {
    URL.revokeObjectURL(wasm);
  }
}
