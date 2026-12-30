// Local input adapter only. Never fetch cards or write into the Forge installation.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { localCatalog, localDecks } from "./script-input.mjs";
import { coverage } from "../src/sim/deck.ts";
const [mode, folder] = process.argv.slice(2);
if (!folder)
  throw Error(
    "Expected coverage, play or combat and a directory with decks.json",
  );
const read = (p) => readFileSync(p, "utf8");
const catalog = localCatalog();
const decks = localDecks(catalog, folder, mode === "coverage");
if (mode === "coverage") console.log(JSON.stringify(coverage(decks)));
else if (mode === "combat") {
  const { compare } = await import("./script-combat.mjs");
  compare(folder, decks, catalog, Number(process.argv[4] ?? 1));
} else if (mode === "play") {
  const { play } = await import("../src/sim/play.ts");
  for (const id of ["r_1_1_goblin", "c_a_treasure_sac"]) catalog.get(id, true);
  const cardUse = process.env.CARD_USE ?? "forge";
  if (!["all", "forge"].includes(cardUse))
    throw Error("CARD_USE must be forge or all");
  const games = Number(process.argv[4] ?? 100);
  const pods = join(folder, "pods.json");
  const path =
    process.argv[5] ?? (existsSync(pods) ? pods : join(folder, "pairs.json"));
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
    pairs.some((row) => {
      if (!Array.isArray(row) || ![2, 5].includes(row.length)) return true;
      const seats = row.length === 5 ? row.slice(0, 4) : row;
      return (
        (row.length === 5 && !Number.isSafeInteger(row[4])) ||
        seats.some(
          (i) =>
            !Number.isInteger(i) ||
            !decks[i] ||
            decks[i].commander !== decks[seats[0]].commander,
        )
      );
    }) ||
    !Number.isInteger(games) ||
    games < 1 ||
    (process.argv[5] && !existsSync(path))
  )
    throw Error("Check game count and pairs path");
  const totals = {},
    counts = new Map();
  let elapsed = 0,
    worst = 0,
    played = 0;
  for (const row of pairs) {
    const pod = row.length === 5;
    const p = row.slice(0, 4),
      group = p.map((i) => decks[i]);
    const base = Number(process.env.SEED ?? (pod ? 1 + row[4] * 31 : 1));
    for (let i = 0; i < games; i++) {
      const seed = base + i * 7919;
      const start = performance.now();
      try {
        const { record, misses, result } = play(
          group,
          catalog.tokens,
          seed,
          process.env.TRACE ? console.error : undefined,
          false,
          cardUse,
        );
        const duration = performance.now() - start;
        elapsed += duration;
        worst = Math.max(worst, duration);
        totals[record.status] = (totals[record.status] ?? 0) + 1;
        for (const [c, n] of misses) counts.set(c, (counts.get(c) ?? 0) + n);
        if (record.status !== "completed")
          console.error(JSON.stringify({ p, seed, status: record.status }));
        console.log(
          JSON.stringify(
            pod
              ? {
                  seed: row[4],
                  gameSeed: seed,
                  p,
                  names: group.map((d) => d.name),
                  win: record.win,
                  status: record.status,
                  first: record.first,
                  turns: result.turns,
                  s: record.s.map(({ hand, ...stats }, i) => {
                    const { board, eliminatedBy } = result.perSeat[i];
                    return {
                      ...stats,
                      life: board.life,
                      lost: eliminatedBy ? [result.turns, eliminatedBy] : null,
                    };
                  }),
                }
              : record,
          ),
        );
        played++;
      } catch (e) {
        console.error("Failed at seats", p, "seed", seed);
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
    JSON.stringify({ played, totals, msPerGame: elapsed / played, worst }),
  );
} else throw Error("Expected coverage, combat or play");
