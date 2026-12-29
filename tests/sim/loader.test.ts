import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
} from "node:fs";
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
        ? { cards: {}, tokens: {}, types: "[CreatureTypes]\nScout" }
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
  const empty = async (path: string) =>
    JSON.stringify({
      cards: {},
      tokens: {},
      types: path === "common.json" ? "[CreatureTypes]\nScout" : undefined,
    });
  // One unknown card is reported. A deck of unknown cards, or an unknown
  // commander, is refused.
  const one = { ...d, main: [{ ...entry, qty: 1 }] } as unknown as typeof d;
  assert.deepEqual((await loadDeckScripts([one], empty)).decks[0].main[0].missing, [
    "script missing",
  ]);
  await assert.rejects(
    loadDeckScripts([{ ...one, main: Array(6).fill(one.main[0]) }], empty),
    /Missing packed script/,
  );
  await assert.rejects(
    loadDeckScripts([{ ...one, commanders: one.main }], empty),
    /Missing packed script/,
  );
});

test("release shards round trip through the worker loader and reject missing or corrupt data", async (t) => {
  const { fetchScripts, SHARDS } = await import("../../src/sim/pack.ts");
  const root = mkdtempSync(join(tmpdir(), "decklab-pack-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, "public"),
    forge = join(root, "forge-2.0.14");
  function write(name: string, text: string) {
    mkdirSync(join(name, ".."), { recursive: true });
    writeFileSync(name, text);
  }
  write(join(forge, "res/formats/Casual/Commander.txt"), "Banned:Excluded");
  write(join(forge, "res/editions/sample.txt"), "Type=Expansion");
  write(join(root, "forge-scripts/x.txt"), "Name:Excluded\nTypes:Creature");
  const card = join(root, "forge-scripts/upcoming/a.txt");
  write(
    card,
    "Name:Signal\nTypes:Legendary Creature Scout\nManaCost:2 G\nPT:1/3\nA:AB$ Token | Cost$ T | TokenScript$ small\nOracle:display only\nFlavorText:display only\nPicture:display only",
  );
  write(
    join(forge, "res/tokenscripts/small.txt"),
    "Name:Tiny\nTypes:Creature\nPT:1/1",
  );
  write(join(forge, "res/lists/TypeLists.txt"), "[CreatureTypes]\nScout");
  write(join(forge, "LICENSE.txt"), "License");
  write(join(forge, "CONTRIBUTORS.txt"), "Contributors");
  const build = () => {
    const r = spawnSync(process.execPath, ["scripts/script-pack.mjs", output], {
      env: { ...process.env, FORGE_TOOLS: root },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    return readFileSync(join(output, "manifest.json"), "utf8");
  };
  const first = build();
  assert.equal(first, build());
  const base = new URL("https://example.invalid/card-scripts/");
  const deck = (name: string) =>
    ({
      name,
      format: "commander",
      commanders: [{ card: { faces: [{ name }], colorIdentity: [] }, qty: 1 }],
      main: [],
    }) as unknown as import("../../src/deck/types.ts").GameDeckCopy;
  const request: typeof fetch = async (url) => {
    const text = readFileSync(
      join(output, new URL(String(url)).pathname.slice(base.pathname.length)),
      "utf8",
    );
    assert.doesNotMatch(text, /display only/);
    return new Response(text);
  };
  // Banned cards still turn up in casual decks.
  await fetchScripts([deck("Excluded")], base, request);
  const d = deck("Signal");
  const packed = await fetchScripts([d, d], base, request);
  assert.equal(packed.decks[0].commanders[0].power, 1);
  assert.equal(packed.tokens.get("small")?.power, 1);
  assert.equal(
    readdirSync(join(output, JSON.parse(first).build)).length,
    SHARDS + 1,
  );
  await assert.rejects(
    fetchScripts([deck("Absent")], base, request),
    /Missing packed script/,
  );
  await assert.rejects(
    fetchScripts([d], base, async () => new Response("", { status: 404 })),
    /Missing script/,
  );
  await assert.rejects(
    fetchScripts([d], base, async () => new Response("{}")),
    /manifest/,
  );
  await assert.rejects(
    fetchScripts([d], base, async (url) =>
      String(url).endsWith("manifest.json") ? request(url) : new Response("{}"),
    ),
    /Invalid script shard/,
  );
  write(
    card,
    "Name:Signal\nTypes:Legendary Creature Scout\nManaCost:G\nPT:1/2",
  );
  assert.notEqual(build(), first);
  assert.ok(!readdirSync(output).includes(JSON.parse(first).build));
});

test("a malformed shard fails validation before compilation", async () => {
  const { loadDeckScripts } = await import("../../src/sim/pack.ts");
  await assert.rejects(
    loadDeckScripts([], async () =>
      JSON.stringify({
        types: "[CreatureTypes]\nScout",
        cards: {},
        tokens: { small: 123 },
      }),
    ),
    /Invalid packed script/,
  );
});
