import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
// @ts-expect-error The standalone CLI adapter is JavaScript.
import { scriptIndex } from "../../scripts/forge-scripts.mjs";

test("recursive Forge catalog resolves variant and face names, protecting real front faces", (t) => {
  const root = mkdtempSync(join(tmpdir(), "scripts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, "forge-scripts", "upcoming", "set");
  mkdirSync(folder, { recursive: true });
  mkdirSync(join(root, "forge-2.0.14/res/tokenscripts"), { recursive: true });
  const raw =
    "Name:Example\nVariant:Branch:FlavorName:A Hero’s Tale\nALTERNATE\nName:Journey";
  writeFileSync(join(folder, "alpha.txt"), raw);
  writeFileSync(join(folder, "beta.txt"), "Name:Journey");
  const find = scriptIndex(join(root, "forge-scripts"));
  assert.equal(find("A Hero's Tale"), raw);
  assert.equal(find("Example//Journey"), raw);
  assert.equal(find("Journey"), "Name:Journey");
  const entry = (name: string) => ({
    qty: 1,
    card: { faces: [{ name }], colorIdentity: [] },
  });
  writeFileSync(
    join(root, "decks.json"),
    JSON.stringify([
      {
        name: "Sample",
        game: { commanders: [entry("Absent")], main: [entry("Other")] },
      },
    ]),
  );
  const r = spawnSync(
    process.execPath,
    ["scripts/script-sim.mjs", "coverage", root],
    { env: { ...process.env, FORGE_TOOLS: root }, encoding: "utf8" },
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /MISSING COMMANDER SCRIPT Absent/);
  assert.match(r.stderr, /MISSING CARD SCRIPT Other/);
  assert.equal(JSON.parse(r.stdout).totals.none, 2);
});

test("worker adapter only reads requested buckets, and compiles shared cards and tokens once", async () => {
  const { loadDeckScripts, scriptPath } = await import("../../src/sim/pack.ts");
  const entry = {
    qty: 2,
    card: { faces: [{ name: "Hero’s Call" }], colorIdentity: [] },
  };
  const d = {
    name: "Demo",
    commanders: [],
    main: [entry],
  } as unknown as import("../../src/deck/types.ts").GameDeckCopy;
  const reads: string[] = [];
  const { decks, tokens } = await loadDeckScripts([d, d], async (path) => {
    reads.push(path);
    return JSON.stringify(
      path === "common.json"
        ? { cards: {}, tokens: {} }
        : {
            cards: {
              "hero's call":
                "Name:Hero's Call\nTypes:Sorcery\nManaCost:1\nA:SP$ Token | TokenScript$ fake",
            },
            tokens: {
              fake: "Name:Pet\nManaCost:no cost\nTypes:Creature\nPT:1/1",
            },
          },
    );
  });
  assert.deepEqual(reads, ["common.json", scriptPath("hero's call")]);
  assert.equal(decks[0].main[0], decks[1].main[1]);
  assert.deepEqual(decks[0].main[0].missing, []);
  assert.equal(tokens.get("fake")?.power, 1);
  await assert.rejects(
    loadDeckScripts([d], async () => '{"cards":{},"tokens":{}}'),
    /Missing packed script/,
  );
});
