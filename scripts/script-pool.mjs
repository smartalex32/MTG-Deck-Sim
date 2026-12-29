// Forge 2.0.14 edition and script formats, Card-Forge contributors (GPL-3.0).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { commanderWeights } from "./commander-weights.mjs";
import { scriptFiles } from "./forge-scripts.mjs";
import { Catalog } from "../src/sim/deck.ts";
import { bits } from "../src/sim/compile.ts";
const root = process.env.FORGE_TOOLS ?? ".tools";
const res = join(root, "forge-2.0.14/res");
const read = (file) => readFileSync(file, "utf8");
const random = (seed) => (n) =>
  Math.floor(
    n * ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32),
  );
function excluded() {
  const banned = new Set(
    read(join(res, "formats/Casual/Commander.txt"))
      .match(/^Banned:(.*)$/m)[1]
      .split(/;\s*/),
  );
  const paper = new Set(),
    other = new Set();
  for (const file of readdirSync(join(res, "editions")).sort()) {
    if (!file.endsWith(".txt")) continue;
    const text = read(join(res, "editions", file));
    const set =
      /^Type=(Funny|Online)\s*$/im.test(text) ||
      /^(Alchemy|Unfinity|Unhinged|Unglued|Unstable|Unsanctioned)/i.test(file)
        ? other
        : paper;
    for (const [, name] of text.matchAll(/^(?:\S+ )?[CULRMSTB] ([^@\r\n]+)/gm))
      set.add(name.trim().split(" // ")[0]);
  }
  for (const name of other) if (!paper.has(name)) banned.add(name);
  return banned;
}
const exclude = excluded(),
  raw = new Map();
const source = join(root, "forge-scripts");
for (const path of scriptFiles(source)) {
  const text = read(path),
    name = text.match(/^Name:(.+)$/m)?.[1].trim();
  const types = text.match(/^Types:(.+)$/m)?.[1] ?? "";
  if (
    !name ||
    name.startsWith("A-") ||
    exclude.has(name) ||
    raw.has(name) ||
    !/\b(Land|Creature|Artifact|Enchantment|Planeswalker|Instant|Sorcery|Battle)\b/.test(
      types,
    ) ||
    /\b(Conspiracy|Plane|Scheme|Vanguard|Phenomenon|Attraction|Contraption)\b/.test(
      types,
    )
  )
    continue;
  raw.set(name, text);
}
const typesPath = join(root, "forge-2.0.14/res/lists/TypeLists.txt");
const catalog = new Catalog(
  (name, token) => {
    if (!token) return raw.get(name);
    const path = join(res, "tokenscripts", name + ".txt");
    if (/^[a-z0-9_-]+$/i.test(name) && existsSync(path)) return read(path);
  },
  existsSync(typesPath) ? read(typesPath) : undefined,
);
const cards = [...raw.keys()].map((name) => catalog.get(name));
// CardRules.canBeCommander, using only front-face metadata for legality.
function commander(c) {
  const front = raw.get(c.name).split(/^ALTERNATE/m)[0];
  return (
    /^Oracle:.*can be your commander/m.test(front) ||
    c.types.includes("Background") ||
    (c.types.includes("Legendary") &&
      (c.types.includes("Creature") ||
        c.types.includes("Vehicle") ||
        (c.types.includes("Spacecraft") && /^PT:/m.test(front)) ||
        /^S:(?=.*CharacteristicDefining\$ True)(?=.*AddType\$ Creature)/m.test(
          front,
        )))
  );
}
function rank(priority, snapshot) {
  const ranked = new Map(),
    full = [];
  const weights = priority
    ? commanderWeights(readFileSync(join(res, "deckgendecks/Commander.dat")))
    : new Map();
  const previous = snapshot ? JSON.parse(read(snapshot)).missing : undefined;
  const commanders = { full: 0, total: 0 },
    popularity = {
      full: 0,
      total: 0,
      matched: 0,
      unmatched: [...weights.values()].reduce((a, b) => a + b, 0),
    };
  for (const c of cards) {
    const missing = previous ? (previous[c.name] ?? []) : c.missing;
    const cmd = commander(c),
      weight = weights.get(c.name) ?? 0;
    if (cmd) commanders.total++;
    popularity.total += weight;
    popularity.unmatched -= weight;
    if (weight) popularity.matched++;
    if (!missing.length) {
      full.push(c.name);
      if (cmd) commanders.full++;
      popularity.full += weight;
    }
    for (const name of missing) {
      const entry = ranked.get(name) ?? {
        name,
        alone: 0,
        total: 0,
        commanders: 0,
        commanderAlone: 0,
        weight: 0,
        weightAlone: 0,
        pair: 0,
        commanderPair: 0,
        weightPair: 0,
      };
      entry.total++;
      if (cmd) entry.commanders++;
      entry.weight += weight;
      if (missing.length === 1) {
        entry.alone++;
        if (cmd) entry.commanderAlone++;
        entry.weightAlone += weight;
      } else if (missing.length === 2) {
        // Both blockers share this weight. Do not sum it across names.
        entry.pair++;
        if (cmd) entry.commanderPair++;
        entry.weightPair += weight;
      }
      ranked.set(name, entry);
    }
  }
  return {
    commanders,
    popularity: priority ? popularity : undefined,
    pool: cards.length,
    full: full.length,
    ranked: [...ranked.values()].sort(
      (a, b) =>
        (priority &&
          (b.commanderAlone - a.commanderAlone ||
            b.weightAlone - a.weightAlone)) ||
        b.alone - a.alone ||
        b.total - a.total ||
        a.name.localeCompare(b.name),
    ),
    names: full,
    missing:
      previous ??
      Object.fromEntries(
        cards.filter((c) => c.missing.length).map((c) => [c.name, c.missing]),
      ),
  };
}
const [mode = "rank", arg, seed = "20261229"] = process.argv.slice(2);
if (mode === "rank" || mode === "priority")
  console.log(JSON.stringify(rank(mode === "priority", arg)));
else if (mode === "audit") {
  const before = new Set(JSON.parse(read(arg)).names),
    pick = random(+seed);
  const added = cards.filter((c) => !c.missing.length && !before.has(c.name));
  for (let i = 0; i < 60 && added.length; i++) {
    const [c] = added.splice(pick(added.length), 1);
    console.log(
      i + 1,
      raw
        .get(c.name)
        .split(/\r?\n/)
        .filter((l) => !/^(Oracle|Deck|AI:|#)/.test(l))
        .join("\n"),
    );
  }
} else if (mode === "stress") {
  const { play } = await import("../src/sim/play.ts");
  const count = Number(arg ?? 5000);
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(+seed))
    throw Error("Expected stress <games> <seed>");
  // Include both faces, printed colored costs, color indicators, basic types
  // and rules symbols outside reminder text. Colorless mana adds no color.
  const identity = new Map();
  for (const c of cards) {
    const text = raw.get(c.name);
    let mask = c.colors | c.basicMana;
    for (const [, line] of text.matchAll(
      /^(?:ManaCost|Colors|Types|Oracle):(.+)$/gm,
    )) {
      const body = line.replace(/\([^()]*\)/g, "");
      for (const [symbol] of body.matchAll(
        /\{[WUBRGP2/]+\}|\b(?:[WUBRG](?:\/[WUBRGP])?|[2WUBRG][WUBRGP])\b/g,
      ))
        for (const k of symbol) mask |= bits[k] ?? 0;
    }
    for (const [, types] of text.matchAll(/^Types:(.+)$/gm))
      for (const [i, k] of [
        "Plains",
        "Island",
        "Swamp",
        "Mountain",
        "Forest",
      ].entries())
        if (types.split(" ").includes(k)) mask |= 1 << i;
    for (const [, colors] of text.matchAll(/^Colors:(.+)$/gm))
      for (const [i, k] of ["white", "blue", "black", "red", "green"].entries())
        if (colors.toLowerCase().includes(k)) mask |= 1 << i;
    identity.set(c, mask & 31);
  }
  const commanders = cards.filter(
    (c) =>
      c.types.includes("Legendary") &&
      c.types.includes("Creature") &&
      identity.get(c) &&
      !c.cost.noCost,
  );
  const pools = new Map();
  function pool(mask) {
    if (!pools.has(mask)) {
      const allowed = cards.filter((c) => !(identity.get(c) & ~mask));
      const basics = allowed.filter(
        (c) =>
          c.types.includes("Land") &&
          c.types.includes("Basic") &&
          !c.types.includes("Snow") &&
          c.basicMana,
      );
      const lands = allowed.filter(
        (c) =>
          (c.types.includes("Land") &&
            !c.types.includes("Basic") &&
            c.rules.some((r) => r.op === "Mana" && !r.blocked)) ||
          (c.types.includes("Land") &&
            !c.types.includes("Basic") &&
            c.basicMana),
      );
      const spells = allowed.filter((c) => !c.types.includes("Land"));
      pools.set(mask, { basics, lands, spells });
    }
    return pools.get(mask);
  }
  function deck(pick, seat) {
    const commander = commanders[pick(commanders.length)],
      mask = identity.get(commander);
    const { basics, lands, spells } = pool(mask);
    const chosen = new Set([commander]);
    function add(list, n) {
      const left = chosen.size + n;
      if (list.length < n) throw Error("insufficient pool");
      while (chosen.size < left) chosen.add(list[pick(list.length)]);
    }
    add(lands, 12);
    add(spells, 62);
    chosen.delete(commander);
    const main = [...chosen];
    for (let i = 0; i < 25; i++) main.push(basics[i % basics.length]);
    if (
      main.length !== 99 ||
      main.filter((c) => c.types.includes("Land")).length !== 37 ||
      main.some((c) => identity.get(c) & ~mask)
    )
      throw Error("invalid deck");
    return {
      name: String(seat),
      commander: true,
      identity: mask,
      main,
      commanders: [commander],
    };
  }
  let crashes = 0,
    limits = 0,
    elapsed = 0;
  const statuses = {};
  for (let i = 0; i < count; i++) {
    const gameSeed = (+seed + Math.imul(i, 7919)) >>> 0,
      pick = random(gameSeed);
    const decks = [deck(pick, 0), deck(pick, 1)];
    const start = performance.now();
    try {
      const { record } = play(
        decks,
        catalog.tokens,
        gameSeed,
        process.env.TRACE ? console.error : undefined,
        true,
      );
      statuses[record.status] = (statuses[record.status] ?? 0) + 1;
      if (record.status !== "completed") {
        limits++;
        console.error(
          JSON.stringify({
            gameSeed,
            status: record.status,
            turns: record.s.map((x) => x.t),
          }),
        );
      }
    } catch (e) {
      crashes++;
      console.error(JSON.stringify({ gameSeed, error: e.stack }));
    }
    elapsed += performance.now() - start;
  }
  console.log(
    JSON.stringify({
      count,
      seed: +seed,
      crashes,
      limits,
      statuses,
      msPerGame: elapsed / count,
    }),
  );
  if (crashes || limits / count >= 0.001) process.exitCode = 1;
} else
  throw Error(
    "Expected rank, priority [snapshot], audit <before.json> [seed] or stress [games] [seed]",
  );
