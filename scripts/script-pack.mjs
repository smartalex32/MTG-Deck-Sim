// Local-only prototype. Forge 2.0.14 scripts, Card-Forge contributors, GPL-3.0.
// Run with an empty output directory outside the repository. No server needed.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { scriptEntries } from "./forge-scripts.mjs";
import { Catalog } from "../src/sim/deck.ts";
import { loadDeckScripts, scriptPath } from "../src/sim/pack.ts";

const [out, input] = process.argv.slice(2);
if (!out || (existsSync(out) && readdirSync(out).length))
  throw Error(
    "Expected an empty output directory and optional benchmark input directory",
  );
const read = (path) => readFileSync(path, "utf8");
const root = process.env.FORGE_TOOLS ?? ".tools",
  res = join(root, "forge-2.0.14/res");
const raw = scriptEntries(join(root, "forge-scripts"));
const types = read(join(res, "lists/TypeLists.txt"));
const tokenText = new Map();
const catalog = new Catalog((name, token) => {
  if (!token) return raw.get(name);
  const file = join(res, "tokenscripts", name + ".txt");
  if (!/^[a-z0-9_-]+$/i.test(name) || !existsSync(file)) return;
  const text = read(file);
  tokenText.set(name, text);
  return text;
}, types);
const files = new Map();
for (const key of raw.keys()) {
  const path = scriptPath(key);
  if (!files.has(path)) files.set(path, []);
  files.get(path).push(key);
}
const sizes = new Map();
function save(path, data) {
  const bytes = Buffer.from(JSON.stringify(data));
  writeFileSync(join(out, path), bytes);
  sizes.set(path, [bytes.length, gzipSync(bytes).length]);
}
function closure(ids) {
  const seen = new Set();
  function visit(id) {
    if (seen.has(id)) return;
    seen.add(id);
    for (const child of catalog.get(id, true).tokens) visit(child);
  }
  for (const id of ids) visit(id);
  return Object.fromEntries(
    [...seen]
      .filter((id) => tokenText.has(id))
      .map((id) => [id, tokenText.get(id)]),
  );
}
mkdirSync(out, { recursive: true });
save("common.json", {
  types,
  cards: {},
  tokens: closure(["r_1_1_goblin", "c_a_treasure_sac", "c_a_clue_draw"]),
});
for (const [path, keys] of files) {
  mkdirSync(join(out, path.slice(0, 2)), { recursive: true });
  save(path, {
    cards: Object.fromEntries(keys.map((k) => [k, raw.get(k)])),
    tokens: closure(keys.flatMap((k) => catalog.get(k).tokens)),
  });
}
function size(paths) {
  let bytes = 0,
    gzip = 0;
  for (const p of paths.keys()) {
    const [n, g] = sizes.get(p);
    bytes += n;
    gzip += g;
  }
  return { files: paths.size, bytes, gzip };
}
console.log(JSON.stringify({ pack: size(sizes), keys: raw.size }));
if (input) {
  const decks = JSON.parse(read(join(input, "decks.json")));
  const pairs = JSON.parse(read(join(input, "pairs.json")));
  const timings = [];
  for (const [a, b] of pairs) {
    const pair = [decks[a].game, decks[b].game],
      data = new Map();
    await loadDeckScripts(pair, async (p) => {
      const text = read(join(out, p));
      data.set(p, text);
      return text;
    });
    const start = performance.now();
    await loadDeckScripts(pair, async (p) => data.get(p));
    timings.push({ ...size(data), ms: performance.now() - start });
  }
  const stats = (q) =>
    Object.fromEntries(
      Object.keys(timings[0]).map((key) => [
        key,
        timings.map((r) => r[key]).sort((a, b) => a - b)[
          Math.floor(q * timings.length)
        ],
      ]),
    );
  console.log(
    JSON.stringify({
      pairs: pairs.length,
      median: stats(0.5),
      p95: stats(0.95),
    }),
  );
}
