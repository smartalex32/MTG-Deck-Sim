import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("the CLI rotates four starts, replays game seeds and retains the duel record shape", (t) => {
  const root = mkdtempSync(join(tmpdir(), "decklab-sim-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "forge-scripts"));
  mkdirSync(join(root, "forge-2.0.14/res/tokenscripts"), { recursive: true });
  writeFileSync(
    join(root, "forge-scripts/field.txt"),
    "Name:Field\nTypes:Basic Land Plains\nManaCost:no cost",
  );
  const decks = [8, 9, 10, 11].map((qty, i) => ({
    name: String(i),
    game: {
      format: "commander",
      commanders: [],
      main: [{ qty, card: { faces: [{ name: "Field" }] } }],
    },
  }));
  writeFileSync(join(root, "decks.json"), JSON.stringify(decks));
  writeFileSync(join(root, "pods.json"), JSON.stringify([[3, 2, 1, 0, 410]]));
  writeFileSync(join(root, "pairs.json"), JSON.stringify([[0, 1]]));
  const run = (games: number, seed?: number, file?: string) => {
    const env: NodeJS.ProcessEnv = { ...process.env, FORGE_TOOLS: root };
    delete env.SEED;
    delete env.MISSES;
    if (seed !== undefined) env.SEED = String(seed);
    const stdout = execFileSync(
      process.execPath,
      [
        "--experimental-strip-types",
        fileURLToPath(new URL("../../scripts/script-sim.mjs", import.meta.url)),
        "play",
        root,
        String(games),
        ...(file ? [join(root, file)] : []),
      ],
      { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] },
    );
    return stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  };
  const games = run(4);
  assert.equal(games.length, 4);
  assert.equal(new Set(games.map((r) => r.gameSeed)).size, 4);
  assert.deepEqual(games.map((r) => r.first).sort(), [0, 1, 2, 3]);
  for (const game of games) {
    assert.equal(game.seed, 410);
    assert.deepEqual(game.names, ["3", "2", "1", "0"]);
    assert.equal(game.s.length, 4);
    assert.equal(game.s[3].lost[0], game.turns);
    assert.equal(game.s[3].lost[1], "library");
  }
  assert.deepEqual(run(1, games[2].gameSeed)[0], games[2]);
  assert.deepEqual(Object.keys(run(1, 1, "pairs.json")[0]), [
    "a",
    "b",
    "win",
    "status",
    "first",
    "s",
  ]);
});
