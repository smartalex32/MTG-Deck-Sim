// Plays AI games with a built engine before it is packaged. Manabrew's own check
// answers prompts as a human seat and fails on the opening dice roll, a path DeckLab
// never uses. This one plays the way DeckLab does.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { finalOutcome, readDck } from "../../src/forge/web/manabrew.ts";

const source = process.argv[2] === "--release" ? "manabrew/target/npm/forge-wasm" : ".tools/forge-web";
const { createForgeEngine } = await import(pathToFileURL(resolve(source, "node.js")).href);
const decks = ["mono-green-landfall", "dimir-midrange"].map((name) => readDck(readFileSync(join("fixtures", name + ".dck"), "utf8")));

const timer = setTimeout(() => { console.error("Forge did not finish in 5 minutes."); process.exit(1); }, 300_000);
let view, finish, fail;
const engine = await createForgeEngine({
  onState(state) { view = state.gameView; },
  onError(error) { fail(error); },
  onEvent(event, payload) {
    if (event !== "game:over" && event !== "game:forced_end") return;
    try { finish(finalOutcome(event, view, payload?.message)); } catch (error) { fail(error); }
  },
});
// More than one, because DeckLab reuses a worker for successive games.
for (const seed of [1, 2, 3]) {
  view = undefined;
  const { winner, turns } = await new Promise((resolve, reject) => {
    finish = resolve;
    fail = reject;
    engine.startMultiplayerGame({
      decks, playerNames: ["Primary", "Opponent"], enginePlayerIndex: 0, forgeAiSeats: [0, 1],
      seed, snapshotRecording: false, startingLife: 20,
    }).catch(reject);
  });
  if (!turns) throw new Error("Forge ended the game before the first turn.");
  console.log(`Game ${seed}: ${winner ?? "draw"}, ${turns} turns.`);
}
clearTimeout(timer);
engine.dispose();
