// Local input adapter only. Never fetch cards or write into the Forge installation.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { scriptIndex } from "./forge-scripts.mjs";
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
const lookup = scriptIndex(scripts);
const read = (p) => readFileSync(p, "utf8");
const typesPath = join(root, "forge-2.0.14/res/lists/TypeLists.txt");
const catalog = new Catalog(
  (name, token) => {
    if (token) {
      if (!/^[a-z0-9_-]+$/i.test(name)) return;
      const path = join(tokens, name + ".txt");
      if (existsSync(path)) return read(path);
    } else return lookup(name);
  },
  existsSync(typesPath) ? read(typesPath) : undefined,
);
const data = JSON.parse(read(join(folder, "decks.json")));
const decks = data.map((d) => ({ ...catalog.deck(d.game), name: d.name }));
for (const d of decks) {
  const missing = [...new Set([...d.commanders, ...d.main])].filter((c) =>
    c.missing.includes("script missing"),
  );
  for (const c of missing) {
    const commander = d.commanders.includes(c);
    console.error(
      "WARNING",
      d.name,
      commander ? "MISSING COMMANDER SCRIPT" : "MISSING CARD SCRIPT",
      c.name,
    );
    if (commander && mode === "coverage") process.exitCode = 1;
  }
}
if (mode === "coverage") console.log(JSON.stringify(coverage(decks)));
else if (mode === "play") {
  const { play } = await import("../src/sim/play.ts");
  for (const id of ["r_1_1_goblin", "c_a_treasure_sac"]) catalog.get(id, true);
  const cardUse = process.env.CARD_USE ?? "forge";
  if (!["all", "forge"].includes(cardUse))
    throw Error("CARD_USE must be forge or all");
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
          false,
          cardUse,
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
            name: c.printedName ?? c.name,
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
