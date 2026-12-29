// Derived from Forge 2.0.14 card scripts (Card-Forge contributors, GPL-3.0).
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { scriptEntries } from "./forge-scripts.mjs";
import { Catalog } from "../src/sim/deck.ts";
import {
  digest,
  loadDeckScripts,
  scriptPath,
  SHARDS,
} from "../src/sim/pack.ts";
const [out = "public/card-scripts", input] = process.argv.slice(2);
const read = (path) => readFileSync(path, "utf8");
const root = process.env.FORGE_TOOLS ?? ".tools";
const forge = join(root, "forge-2.0.14"),
  res = join(forge, "res");
const raw = scriptEntries(join(root, "forge-scripts"));
const types =
  "[CreatureTypes]\n" +
  read(join(res, "lists/TypeLists.txt"))
    .split("[CreatureTypes]")[1]
    .split("[")[0]
    .trim()
    .replaceAll("\r", "");
const clean = (text) =>
  text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter(
      (line) =>
        line &&
        !/^(?:#|Oracle:|Deck(?:Hints|Has|Needs):|Picture:|Flavor|Variant:|SetInfo:)/.test(
          line,
        ),
    )
    .map((line) =>
      line.startsWith("Text:")
        ? "Text:1"
        : line
            .replace(
              /\s*\|\s*(?:Description|SpellDescription|StackDescription|TriggerDescription|TgtPrompt)\$[^|]*/g,
              "",
            )
            .trimEnd(),
    )
    .join("\n");
const usable = (text) =>
  /^Name:\s*\S/m.test(text) && /^Types:\s*\S/m.test(text);
const cards = new Map();
for (const [key, text] of raw) {
  const body = clean(text);
  if (
    !usable(body) ||
    !/^Types:.*\b(?:Land|Creature|Artifact|Enchantment|Planeswalker|Instant|Sorcery|Battle)\b/m.test(
      body,
    )
  )
    continue;
  cards.set(key, body);
}
if (!cards.size) throw Error("No card scripts found");
const tokens = new Map();
const catalog = new Catalog((name, token) => {
  if (!token) return cards.get(name);
  const file = join(res, "tokenscripts", name + ".txt");
  if (!/^[a-z0-9_-]+$/i.test(name) || !existsSync(file)) return;
  const text = clean(read(file));
  if (!usable(text)) return;
  tokens.set(name, text);
  return text;
}, types);
function closure(ids) {
  const seen = new Set();
  function visit(id) {
    if (seen.has(id)) return;
    seen.add(id);
    for (const next of catalog.get(id, true).tokens) visit(next);
  }
  for (const id of ids) visit(id);
  return Object.fromEntries(
    [...seen].filter((id) => tokens.has(id)).map((id) => [id, tokens.get(id)]),
  );
}
const implicit = ["r_1_1_goblin", "c_a_treasure_sac", "c_a_clue_draw"];
function pack(count) {
  const groups = Array.from({ length: count }, () => []);
  for (const name of cards.keys())
    groups[Number(scriptPath(name, count).slice(0, -5))].push(name);
  const files = new Map();
  for (const [i, keys] of groups.entries()) {
    const refs = keys.flatMap((key) => catalog.get(key).tokens);
    files.set(
      i + ".json",
      JSON.stringify({
        cards: Object.fromEntries(keys.map((k) => [k, cards.get(k)])),
        tokens: closure(refs),
      }),
    );
  }
  files.set(
    "common.json",
    JSON.stringify({ cards: {}, tokens: closure(implicit), types }),
  );
  return files;
}
const notices = new Map([
  ["GPL-3.0.txt", read(join(forge, "LICENSE.txt"))],
  [
    "NOTICE.txt",
    "Forge 2.0.14, Card-Forge contributors. GPL version 3.\nSource: https://github.com/Card-Forge/forge/tree/forge-2.0.14\nDeckLab, 2026-12-29: removed display metadata and grouped rules scripts and referenced tokens. Rebuild with scripts/script-pack.mjs in the DeckLab source.\nMagic: The Gathering belongs to Wizards of the Coast. This is unofficial fan content.\n\n" +
      read(join(forge, "CONTRIBUTORS.txt")),
  ],
]);
async function build(count) {
  const files = pack(count);
  const hashes = await Promise.all([...files.values()].map(digest));
  const build = await digest(JSON.stringify(hashes));
  const manifest = JSON.stringify({ version: 1, build, hashes });
  const sizes = new Map(
    [...files, ...notices, ["manifest.json", manifest]].map(([key, text]) => [
      key,
      [Buffer.byteLength(text), gzipSync(text).length],
    ]),
  );
  function size(keys) {
    let bytes = 0,
      gzip = 0;
    for (const key of keys.keys()) {
      const [n, g] = sizes.get(key);
      bytes += n;
      gzip += g;
    }
    return { requests: keys.size, bytes, gzip };
  }
  console.log(
    JSON.stringify({
      count,
      build,
      pack: size(sizes),
      keys: cards.size,
      largest: Math.max(...[...sizes.values()].map((x) => x[0])),
    }),
  );
  if (input) {
    const decks = JSON.parse(read(join(input, "decks.json")));
    const timings = [];
    for (const [a, b] of JSON.parse(read(join(input, "pairs.json")))) {
      const paths = new Set(["manifest.json"]);
      const start = performance.now();
      await loadDeckScripts(
        [decks[a].game, decks[b].game],
        async (path) => {
          paths.add(path);
          return files.get(path);
        },
        count,
      );
      timings.push({ ...size(paths), ms: performance.now() - start });
    }
    const stats = (q) =>
      Object.fromEntries(
        Object.keys(timings[0]).map((k) => [
          k,
          timings.map((r) => r[k]).sort((a, b) => a - b)[
            Math.floor(q * timings.length)
          ],
        ]),
      );
    console.log(
      JSON.stringify({
        pairs: timings.length,
        median: stats(0.5),
        p95: stats(0.95),
      }),
    );
  }
  if (count !== SHARDS) return;
  let total = sizes.size;
  if (resolve(out) === resolve("public/card-scripts")) {
    for (const path of readdirSync("public", { recursive: true })) {
      const file = join("public", path);
      if (path.startsWith("card-scripts/") || !statSync(file).isFile())
        continue;
      if (statSync(file).size > 25 * 1024 * 1024)
        throw Error("Oversize public asset: " + path);
      total++;
    }
  }
  // Leave room for Vite's application chunks and HTML.
  if (total + 256 > 20000 || [...sizes.values()].some(([n]) => n > 1024 * 1024))
    throw Error("Static hosting budget exceeded");
  mkdirSync(join(out, build), { recursive: true });
  for (const [path, text] of files) writeFileSync(join(out, build, path), text);
  for (const [path, text] of notices) writeFileSync(join(out, path), text);
  writeFileSync(join(out, "manifest.tmp"), manifest);
  renameSync(join(out, "manifest.tmp"), join(out, "manifest.json"));
  for (const entry of readdirSync(out, { withFileTypes: true }))
    if (
      entry.isDirectory() &&
      /^[0-9a-f]{64}$/.test(entry.name) &&
      entry.name !== build
    )
      rmSync(join(out, entry.name), { recursive: true });
}
if (input) await build(SHARDS === 4096 ? 2048 : 4096);
await build(SHARDS);
