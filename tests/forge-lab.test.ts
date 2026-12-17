import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { draftToForgeDck } from "../src/decks/forge-deck.ts";
import { fixtureCatalog } from "../src/decks/fixture-catalog.ts";
import { acceptDeckImport, reviewPastedDecklist } from "../src/decks/import.ts";
import { createForgeJobManager, parseRunRequest, resolveForgeConfig } from "../src/lab-server/forge-jobs.ts";
import { forgeSimArgs, forgeUserEnvironment } from "../src/runner.ts";
import type { SimulationOptions } from "../src/simulation.ts";
import type { SimulationReport } from "../src/types.ts";

test("draftToForgeDck writes commanders and mainboard, front faces for modal DFCs", () => {
  const paste = [
    "Commander",
    "1 Thrasios, Triton Hero",
    "1 Tymna the Weaver",
    "",
    "Deck",
    "1 Sol Ring",
    "1 Bala Ged Recovery",
    "12 Island",
    "",
    "Sideboard",
    "1 Counterspell",
  ].join("\n");
  const draft = acceptDeckImport(reviewPastedDecklist(paste, fixtureCatalog, { role: "account" }), fixtureCatalog, {
    name: "Thras[os]\nTymna",
    role: "account",
  });
  const { text, commanderCount, mainCount } = draftToForgeDck(draft, fixtureCatalog);
  assert.equal(commanderCount, 2);
  assert.equal(mainCount, 14);
  assert.match(text, /^\[metadata\]\nName=Thras os Tymna\n\[Commander\]\n1 Thrasios, Triton Hero\n1 Tymna the Weaver\n\[Main\]\n/);
  assert.match(text, /^1 Bala Ged Recovery$/m);
  assert.match(text, /^12 Island$/m);
  assert.doesNotMatch(text, /Counterspell/, "sideboard is left out");
});

test("forgeUserEnvironment isolates Forge's user folder on every platform", () => {
  const win = forgeUserEnvironment("C:/run/appdata", "win32");
  assert.deepEqual(win.env, { APPDATA: "C:/run/appdata" });
  assert.deepEqual(win.jvmArgs, []);
  assert.ok(win.deckDirectories.every((dir) => dir.startsWith(join("C:/run/appdata", "Forge", "decks"))));

  const mac = forgeUserEnvironment("/run/appdata", "darwin");
  assert.ok(mac.jvmArgs.includes("-Duser.home=/run/appdata"));
  assert.ok(!mac.jvmArgs.some((arg) => arg.includes("headless")), "headless mode makes Forge sim exit silently");
  assert.deepEqual(mac.deckDirectories, [
    join("/run/appdata", "Library", "Application Support", "Forge", "decks", "constructed"),
    join("/run/appdata", "Library", "Application Support", "Forge", "decks", "commander"),
  ]);

  const linux = forgeUserEnvironment("/run/appdata", "linux");
  assert.equal(linux.deckDirectories[1], join("/run/appdata", ".forge", "decks", "commander"));
});

test("forgeSimArgs adds the Commander game type and keeps JVM args before -jar", () => {
  const args = forgeSimArgs({ forgeJar: "/f/forge.jar", jvmArgs: ["-Duser.home=/x"], gameCount: 5, engineClockSeconds: 60, seed: 9, includeGameLog: false, format: "commander" });
  assert.deepEqual(args, ["-Duser.home=/x", "-jar", "/f/forge.jar", "sim", "-d", "primary.dck", "opponent.dck", "-n", "5", "-c", "60", "-f", "Commander", "-s", "9", "-q"]);
  const constructed = forgeSimArgs({ forgeJar: "/f/forge.jar", jvmArgs: [], gameCount: 1, engineClockSeconds: 60, seed: null, includeGameLog: true });
  assert.ok(!constructed.includes("-f"));
});

const deck = (name: string) => ({ name, dck: `[metadata]\nName=${name}\n[Commander]\n1 Krenko, Mob Boss\n[Main]\n99 Mountain\n` });

test("parseRunRequest validates untrusted run requests", () => {
  const ok = parseRunRequest({ primary: deck("A"), opponent: deck("B"), games: 10, seed: 3 });
  assert.equal(ok.games, 10);
  assert.equal(ok.seed, 3);
  assert.equal(parseRunRequest({ primary: deck("A"), opponent: deck("B"), games: 1 }).seed, null);
  assert.throws(() => parseRunRequest({ primary: deck("A"), opponent: deck("B"), games: 0 }), /1 to 100/);
  assert.throws(() => parseRunRequest({ primary: deck("A"), opponent: deck("B"), games: 101 }), /1 to 100/);
  assert.throws(() => parseRunRequest({ primary: deck("A"), opponent: { name: "B", dck: "no sections" }, games: 1 }), /not Forge \.dck/);
  assert.throws(() => parseRunRequest({ primary: { name: "", dck: deck("A").dck }, opponent: deck("B"), games: 1 }), /needs a name/);
  assert.throws(() => parseRunRequest({ primary: deck("A"), opponent: deck("B"), games: 1, seed: -1 }), /Seed/);
  assert.throws(() => parseRunRequest(null), /JSON object/);
});

test("resolveForgeConfig prefers env vars, then .tools", async () => {
  const root = await mkdtemp(join(tmpdir(), "decklab-root-"));
  assert.equal(resolveForgeConfig(root, {}).forgeJar, null);
  assert.equal(resolveForgeConfig(root, {}).java, "java");
  const env = resolveForgeConfig(root, { FORGE_JAR: "/opt/forge.jar", FORGE_JAVA: "/opt/java" });
  assert.equal(env.forgeJar, "/opt/forge.jar");
  assert.equal(env.java, "/opt/java");
});

test("job manager writes decks with readable names and runs Commander jobs in order", async () => {
  const root = await mkdtemp(join(tmpdir(), "decklab-jobs-"));
  const jar = join(root, "forge.jar");
  await writeFile(jar, "");
  const seen: SimulationOptions[] = [];
  const manager = createForgeJobManager({ forgeJar: jar, java: "java", runsDirectory: root }, async (options) => {
    seen.push(options);
    for (let index = 0; index < options.games; index += 1) options.onGame?.({} as never, options.games);
    return { schemaVersion: 1, games: [] } as unknown as SimulationReport;
  });
  const first = manager.start(parseRunRequest({ primary: deck("Krenko, Mob Boss"), opponent: deck("Krenko, Mob Boss"), games: 7 }));
  const second = manager.start(parseRunRequest({ primary: deck("Yuriko"), opponent: deck("Aesi"), games: 2, seed: 4 }));
  assert.equal(first.state, "queued");
  while (manager.get(second.id)?.state !== "done") await new Promise((resolve) => setTimeout(resolve, 5));

  assert.equal(manager.get(first.id)?.finishedGames, 7);
  assert.equal(seen[0].format, "commander");
  assert.equal(seen[0].batchSize, 5);
  assert.equal(seen[0].includeGameLog, true);
  assert.match(seen[0].primaryDeck, /Krenko-Mob-Boss\.dck$/);
  assert.match(seen[0].opponentDeck, /Krenko-Mob-Boss-opponent\.dck$/, "identical names stay distinct");
  assert.match(await readFile(seen[0].primaryDeck, "utf8"), /\[Commander\]/);
  assert.equal(seen[1].baseSeed, 4);
  assert.equal(seen[1].batchSize, 2);
});
