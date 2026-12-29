import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { groupImportedReports, parseReport } from "../../src/forge/report.ts";
import { downloadSize, loadWasm, parseManifest, sha256, verifyPart } from "../../src/forge/web/assets.ts";
import { finalOutcome, readDck } from "../../src/forge/web/manabrew.ts";
import { runMatchup, workerCount, type GameEngine, type Outcome } from "../../src/forge/web/matchup.ts";

const upstream = "b".repeat(40);
const settings = {
  primary: { name: "Green", dck: "[Main]\n60 Forest\n" },
  opponent: { name: "Blue", dck: "[Main]\n60 Island\n" },
  games: 3, baseSeed: 17, workers: 1, signal: new AbortController().signal, progress() {},
  engine: { name: "Manabrew Forge", version: "0.3.0", upstream },
};
const win: Outcome = { winner: "primary", turns: 6, elapsedMs: 100 };

function fake(play: GameEngine["play"]) {
  let created = 0;
  const disposed: number[] = [];
  return {
    create() {
      const id = ++created;
      return { play, dispose: () => { disposed.push(id); } };
    },
    disposed,
  };
}

test("the two seats, odd and even turns, draws and forced ends use the terminal game view", () => {
  const view = { gameOver: true, turn: 11, winnerId: "player-0" };
  assert.deepEqual(finalOutcome("game:over", view), { winner: "primary", turns: 6 });
  assert.deepEqual(finalOutcome("game:over", { ...view, turn: 12, winnerId: "player-1" }), { winner: "opponent", turns: 6 });
  assert.deepEqual(finalOutcome("game:over", { gameOver: true, turn: 10 }), { winner: null, turns: 5 });
  assert.throws(() => finalOutcome("game:forced_end", view, "Runaway game"), /Runaway game/);
  assert.throws(() => finalOutcome("game:over"));
  assert.throws(() => finalOutcome("game:over", { ...view, gameOver: false }));
  assert.throws(() => finalOutcome("game:over", { ...view, winnerId: "player-2" }));
});

test("Forge deck zones include both partners, sideboard, front faces and split-card lookup names", () => {
  const deck = readDck("[metadata]\r\nName=Partners\r\n[Commander]\r\n1 Tymna the Weaver\n1 Thrasios, Triton Hero\n[Main]\n2 A // B\n1 Fire // Ice|APC\n[Sideboard]\n3 Island\n[Other]\n1 Swamp");
  assert.equal(deck.format, "commander");
  assert.deepEqual(deck.commanders.map((entry) => entry.identity.name), ["Tymna the Weaver", "Thrasios, Triton Hero"]);
  assert.deepEqual(deck.cards, [{ count: 2, identity: { name: "A" } }, { count: 1, identity: { name: "Fire" } }]);
  assert.deepEqual(deck.sideboard, [{ count: 3, identity: { name: "Island" } }]);
  assert.equal(readDck(settings.primary.dck).format, "standard");
  assert.throws(() => readDck("[Main]\n"));
});

test("workers are reused, seeds are distinct, progress counts finished games and reports reopen", async () => {
  const seeds: number[] = [], finished: number[] = [];
  const engine = fake(async (primary, opponent, seed) => {
    assert.equal(primary, settings.primary);
    assert.equal(opponent, settings.opponent);
    seeds.push(seed);
    return { ...win, winner: seed === 18 ? null : win.winner };
  });
  const result = await runMatchup({ ...settings, ...engine, progress: (n) => finished.push(n) });
  assert.deepEqual(engine.disposed, [1]);
  assert.deepEqual(seeds, [17, 18, 19]);
  assert.deepEqual(finished, [1, 2, 3]);
  assert.equal(result.games[1].status, "draw");
  assert.equal(result.games[0].stdoutPath, null);
  assert.equal(result.forgeJar, null);
  const report = parseReport(JSON.stringify(result));
  assert.deepEqual(report.summary, result.summary);
  assert.equal(report.provenance.primaryDeckPin?.sha256, result.primaryDeckPin.sha256);
  assert.match(report.provenance.forgeBuildLabel, /Manabrew Forge 0.3.0 .*browser/);
  const java = parseReport(JSON.stringify({ ...result, executionMode: "isolated", browserEngine: undefined, forgeJar: "forge.jar" }));
  const group = (second: typeof report) => groupImportedReports({
    existing: null, mode: "replace", revision: 1, incoming: [{ fileName: "a", report }, { fileName: "b", report: second }],
  });
  assert.equal(group(report).combinedSummary.drawnGames, 2);
  assert.throws(() => group(java), /different Forge builds/);
});

test("timeout and engine failure each retire the worker before the next game", async () => {
  const engine = fake(async (_a, _b, seed) => {
    if (seed === 17) return new Promise<never>(() => {});
    if (seed === 18) throw new Error("Worker crashed");
    return win;
  });
  const report = await runMatchup({ ...settings, ...engine, timeoutMs: 10 });
  assert.deepEqual(report.games.map((game) => game.status), ["timed_out", "failed", "completed"]);
  assert.equal(report.games[1].failureReason, "Worker crashed");
  assert.deepEqual(engine.disposed, [1, 2, 3]);
});

test("aborting keeps only finished games and disposes every active worker", async () => {
  const stop = new AbortController();
  const engine = fake(async (_a, _b, seed, signal) => {
    if (seed !== 17) await delay(1000, undefined, { signal });
    return win;
  });
  const result = await runMatchup({ ...settings, ...engine, signal: stop.signal, workers: 2, progress: () => stop.abort() });
  assert.deepEqual(result.games.map((g) => g.gameNumber), [1]);
  assert.deepEqual(engine.disposed.sort(), [1, 2]);
  assert.deepEqual(parseReport(JSON.stringify(result)).summary, result.summary);
  await runMatchup({ ...settings, ...engine, signal: stop.signal });
  assert.equal(engine.disposed.length, 2);
});

test("parallelism stays bounded and results stay ordered even when games finish out of order", async () => {
  const desktop = { userAgent: "Desktop", hardwareConcurrency: 12, maxTouchPoints: 0, deviceMemory: 16 };
  assert.equal(workerCount(desktop), 2);
  assert.equal(workerCount({ ...desktop, userAgent: "Mobile" }), 1);
  assert.equal(workerCount({ ...desktop, deviceMemory: 4 }), 1);
  assert.equal(workerCount({ ...desktop, hardwareConcurrency: 4 }), 1);
  assert.equal(workerCount({ ...desktop, deviceMemory: undefined }), 1);
  let active = 0, peak = 0;
  const engine = fake(async (_a, _b, seed) => {
    peak = Math.max(peak, ++active);
    await delay(seed === 17 ? 15 : 1);
    active--;
    return win;
  });
  const result = await runMatchup({ ...settings, ...engine, workers: 40 });
  assert.equal(peak, 2);
  assert.deepEqual(result.games.map((game) => game.seed), [17, 18, 19]);
  assert.deepEqual(engine.disposed.sort(), [1, 2]);
});

test("a throwing progress callback still releases the worker", async () => {
  const engine = fake(async () => win);
  await assert.rejects(runMatchup({ ...settings, ...engine, progress() { throw new Error("gone"); } }), /gone/);
  assert.deepEqual(engine.disposed, [1]);
});

test("the manifest constrains paths, sizes and hashes, and corrupt or truncated parts fail verification", async () => {
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const part = { file: "wasm-0.part", size: 3, sha256: await sha256(bytes) };
  const manifest = { upstream, sourceUrl: `https://github.com/witchesofthehill/manabrew/tree/${upstream}`, version: "0.3.0", parts: [part] };
  assert.equal(downloadSize(parseManifest(manifest)), 3);
  for (const invalid of [{ file: "../worker" }, { size: 20 * 1024 * 1024 + 1 }, { size: 0 }, { sha256: "bad" }]) {
    assert.throws(() => parseManifest({ ...manifest, parts: [{ ...part, ...invalid }] }));
  }
  assert.throws(() => parseManifest({ ...manifest, upstream: "main" }));
  assert.throws(() => parseManifest({ ...manifest, parts: [] }));
  await verifyPart(part, bytes);
  await assert.rejects(verifyPart(part, bytes.slice(0, 2)), /incomplete/);
  await assert.rejects(verifyPart(part, new Uint8Array([1, 2, 4]).buffer), /damaged/);
});

test("a missing part can be retried and the verified gzip stream reassembles across part boundaries", async (t) => {
  const bytes = Uint8Array.from(gzipSync("engine"));
  const pieces = [bytes.slice(0, 8), bytes.slice(8)];
  const parts = await Promise.all(pieces.map(async (part, index) => ({
    file: `wasm-${index}.part`, size: part.length, sha256: await sha256(part.buffer),
  })));
  const manifest = { upstream, version: "0.3.0", sourceUrl: "", parts };
  const progress: number[] = [];
  const files = new Map<string, Response>();
  const removed: string[] = [];
  const cache = {
    async match(url: URL) { return files.get(url.pathname)?.clone(); },
    async put(url: URL, response: Response) { files.set(url.pathname, response); },
    async delete(url: URL) { return files.delete(url.pathname); },
  };
  Object.defineProperty(globalThis, "caches", { configurable: true, value: {
    async keys() { return ["another-app", "decklab-forge-old"]; },
    async delete(key: string) { removed.push(key); },
    async open() { return cache; },
  } });
  t.after(() => { Reflect.deleteProperty(globalThis, "caches"); });
  let missing = true;
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    requests++;
    const index = url.pathname.endsWith("0.part") ? 0 : 1;
    return missing && index ? new Response(null, { status: 404 }) : new Response(pieces[index]);
  });
  Object.defineProperty(globalThis, "document", { value: { baseURI: "https://example.org/app/" }, configurable: true });
  t.after(() => { Reflect.deleteProperty(globalThis, "document"); });
  const load = () => loadWasm(manifest, settings.signal, (n) => progress.push(n));
  await assert.rejects(load(), /wasm-1.part/);
  assert.deepEqual(removed, ["decklab-forge-old"]);
  missing = false;
  assert.equal(await (await load()).text(), "engine");
  assert.equal(progress.at(-1), bytes.length);
  assert.equal(requests, 3);
  await load();
  assert.equal(requests, 3);
  const first = [...files.keys()][0];
  files.set(first, new Response(new Uint8Array(8)));
  assert.equal(await (await load()).text(), "engine");
  assert.equal(requests, 4);
});
