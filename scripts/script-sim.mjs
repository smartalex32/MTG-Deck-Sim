// Local input adapter only. Never fetch cards or write into the Forge installation.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Catalog, coverage } from "../src/sim/deck.ts";
const [mode, folder] = process.argv.slice(2);
if (!folder) throw Error("Expected coverage <directory with decks.json>");
const root = process.env.FORGE_TOOLS ?? ".tools";
const scripts = join(root, "forge-scripts"),
  tokens = join(root, "forge-2.0.14/res/tokenscripts");
if (!existsSync(scripts) || !existsSync(tokens))
  throw Error(
    "Set FORGE_TOOLS to a directory containing forge-scripts and forge-2.0.14/res/tokenscripts",
  );
const normalized = (s) =>
  s
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const files = new Map();
for (const letter of "abcdefghijklmnopqrstuvwxyz") {
  const path = join(scripts, letter);
  if (!existsSync(path)) continue;
  for (const file of readdirSync(path))
    if (file.endsWith(".txt")) {
      const key = normalized(file.slice(0, -4));
      if (!files.has(key)) files.set(key, []);
      files.get(key).push(join(path, file));
    }
}
const read = (p) => readFileSync(p, "utf8");
const catalog = new Catalog((name, token) => {
  if (token) {
    if (!/^[a-z0-9_-]+$/i.test(name)) return;
    const path = join(tokens, name + ".txt");
    if (existsSync(path)) return read(path);
  } else
    for (const path of files.get(normalized(name)) ??
      [...files]
        .filter(([k]) => k.startsWith(normalized(name)))
        .flatMap(([, paths]) => paths)) {
      const text = read(path);
      if (text.match(/^Name:(.+)$/m)?.[1].trim() === name) return text;
    }
});
const data = JSON.parse(read(join(folder, "decks.json")));
const decks = data.map((d) => ({ ...catalog.deck(d.game), name: d.name }));
if (mode === "coverage") console.log(JSON.stringify(coverage(decks)));
else if (mode === "play") {
  const { play } = await import("../src/sim/play.ts");
  for (const id of ["r_1_1_goblin", "c_a_treasure_sac"]) catalog.get(id, true);
  const games = Number(process.argv[4] ?? 100);
  const path = process.argv[5] ?? join(folder, "pairs.json");
  const pairs = existsSync(path)
    ? JSON.parse(read(path))
    : decks.flatMap((d, i) =>
        decks.flatMap((e, j) =>
          j > i && e.commander === d.commander ? [[i, j]] : [],
        ),
      );
  if (
    !Number.isSafeInteger(Number(process.env.SEED ?? 1)) ||
    !pairs.length ||
    pairs.some(
      ([a, b]) =>
        !Number.isInteger(a) ||
        !Number.isInteger(b) ||
        !decks[a] ||
        !decks[b] ||
        decks[a].commander !== decks[b].commander,
    ) ||
    !Number.isInteger(games) ||
    games < 1 ||
    (process.argv[5] && !existsSync(path))
  )
    throw Error("Check game count and pairs path");
  const totals = {},
    counts = new Map();
  let elapsed = 0,
    played = 0;
  for (const [a, b] of pairs) {
    for (let i = 0; i < games; i++) {
      const seed = Number(process.env.SEED ?? 1) + i * 7919;
      const start = performance.now();
      try {
        const { record, misses } = play(
          [decks[a], decks[b]],
          catalog.tokens,
          seed,
          process.env.TRACE ? console.error : undefined,
        );
        elapsed += performance.now() - start;
        totals[record.status] = (totals[record.status] ?? 0) + 1;
        for (const [c, n] of misses) counts.set(c, (counts.get(c) ?? 0) + n);
        if (record.status !== "completed")
          console.error(JSON.stringify({ a, b, seed, status: record.status }));
        console.log(JSON.stringify(record));
        played++;
      } catch (e) {
        console.error("Failed at pair", a, b, "seed", seed);
        throw e;
      }
    }
  }
  if (process.env.MISSES) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(
      process.env.MISSES,
      JSON.stringify(
        [...counts]
          .map(([c, n]) => ({
            name: c.name,
            encounters: n,
            missing: c.missing,
          }))
          .sort((a, b) => b.encounters - a.encounters),
      ),
    );
  }
  console.error(
    JSON.stringify({ played, totals, msPerGame: elapsed / played }),
  );
} else throw Error("Expected coverage or play");
