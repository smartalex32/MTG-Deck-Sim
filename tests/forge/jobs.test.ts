import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBatch } from "../../src/forge/batch-runner.ts";
import { createForgeJobManager, parseRunRequest, resolveForgeConfig } from "../../src/forge/jobs.ts";
import { forgeSimArgs, forgeUserEnvironment } from "../../src/forge/runner.ts";
import type { SimulationOptions } from "../../src/forge/simulation.ts";
import type { SimulationReport } from "../../src/forge/types.ts";
import { withoutFolders } from "../../vite/forge-lab.ts";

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

test("decks without commanders run as constructed games, and mixed pairs are refused", async () => {
  const root = await mkdtemp(join(tmpdir(), "decklab-jobs-"));
  const jar = join(root, "forge.jar");
  await writeFile(jar, "");
  const sixty = (name: string) => ({ name, dck: `[metadata]\nName=${name}\n[Main]\n60 Mountain\n` });
  assert.throws(() => parseRunRequest({ primary: deck("A"), opponent: sixty("B"), games: 1 }), /both decks/i);
  const seen: SimulationOptions[] = [];
  const manager = createForgeJobManager({ forgeJar: jar, java: "java", runsDirectory: root }, async (options) => {
    seen.push(options);
    return { schemaVersion: 1, games: [] } as unknown as SimulationReport;
  });
  const job = manager.start(parseRunRequest({ primary: sixty("A"), opponent: sixty("B"), games: 1 }));
  while (manager.get(job.id)?.state !== "done") await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(seen[0].format, undefined);
});

test("stopping a run kills Forge, keeps the finished games and drops queued runs", { skip: process.platform === "win32" }, async () => {
  const root = await mkdtemp(join(tmpdir(), "decklab-stop-"));
  const java = join(root, "fake-java");
  await writeFile(join(root, "forge.jar"), "");
  // The first JVM finishes its five games, the second one hangs.
  await writeFile(java, `#!/bin/sh\nif [ -f "${root}/second" ]; then exec sleep 60; fi\ntouch "${root}/second"\nfor n in 1 2 3 4 5; do echo 'Game Outcome: Turn 7'; echo "Game Result: Game $n ended in 900 ms. Ai(1)-A has won!"; done\n`);
  await chmod(java, 0o755);
  const manager = createForgeJobManager({ forgeJar: join(root, "forge.jar"), java, runsDirectory: root });
  const running = manager.start(parseRunRequest({ primary: deck("A"), opponent: deck("B"), games: 10 }));
  const queued = manager.start(parseRunRequest({ primary: deck("A"), opponent: deck("B"), games: 5 }));
  while (manager.get(running.id)!.finishedGames < 5) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(manager.stop(queued.id)?.state, "stopped");
  manager.stop(running.id);
  while (manager.get(running.id)?.state === "running") await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(manager.get(running.id)?.state, "stopped");
  assert.equal(manager.get(running.id)?.report?.summary.requestedGames, 5);
  assert.equal(manager.stop("nope"), null);
});

test("a finished batch game has no failure reason, a missing one does", { skip: process.platform === "win32" }, async () => {
  const root = await mkdtemp(join(tmpdir(), "decklab-batch-"));
  const file = (name: string) => join(root, name);
  await Promise.all([writeFile(file("a.dck"), "[Main]\n60 Forest\n"), writeFile(file("b.dck"), "[Main]\n60 Island\n"), writeFile(file("forge.jar"), "")]);
  await writeFile(file("fake-java"), "#!/bin/sh\necho 'Game Outcome: Turn 7'\necho 'Game Result: Game 1 ended in 900 ms. Ai(1)-A has won!'\n");
  await chmod(file("fake-java"), 0o755);
  const games = await runBatch({
    batchNumber: 1, firstGameNumber: 1, gameCount: 2, primaryDeck: file("a.dck"), opponentDeck: file("b.dck"), forgeJar: file("forge.jar"), javaExecutable: file("fake-java"),
    outputDirectory: file("out"), engineClockSeconds: 5, hostTimeoutSeconds: 5, seed: null, includeGameLog: true,
  });
  assert.deepEqual(games.map((game) => [game.status, game.failureReason]), [["completed", null], ["failed", "batch result not found"]]);
});

test("only a few runs may wait, and a run cannot be found by guessing", async () => {
  const root = await mkdtemp(join(tmpdir(), "decklab-jobs-"));
  const jar = join(root, "forge.jar");
  await writeFile(jar, "");
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const manager = createForgeJobManager({ forgeJar: jar, java: "java", runsDirectory: root }, async () => { await held; return { schemaVersion: 1, games: [] } as unknown as SimulationReport; });
  const request = parseRunRequest({ primary: deck("A"), opponent: deck("B"), games: 1 });
  const jobs = Array.from({ length: 4 }, () => manager.start(request));
  assert.throws(() => manager.start(request), /busy/);
  assert.match(jobs[0].id, /-1-[0-9a-f]{12}$/);
  release();
  while (manager.get(jobs[3].id)?.state !== "done") await new Promise((resolve) => setTimeout(resolve, 5));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(manager.start(request).state, "queued");
});

test("answers do not name folders on this computer", () => {
  assert.equal(withoutFolders(JSON.stringify({ a: "/Users/me/lab/runs/1.txt", b: "/Users/me/java" }), ["/Users/me/lab", "/Users/me"]), JSON.stringify({ a: "~/runs/1.txt", b: "~/java" }));
});
