// Forge 2.0.14 edition and script formats, Card-Forge contributors (GPL-3.0).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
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
for (const folder of readdirSync(source).sort()) {
  if (!/^([a-z]|upcoming)$/.test(folder)) continue;
  for (const f of readdirSync(join(source, folder)).sort()) {
    if (!f.endsWith(".txt")) continue;
    const text = read(join(source, folder, f)),
      name = text.match(/^Name:(.+)$/m)?.[1].trim();
    const types = text.match(/^Types:(.+)$/m)?.[1] ?? "";
    if (
      !name ||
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
}
const catalog = new Catalog((name, token) => {
  if (!token) return raw.get(name);
  const path = join(res, "tokenscripts", name + ".txt");
  if (/^[a-z0-9_-]+$/i.test(name) && existsSync(path)) return read(path);
});
const cards = [...raw.keys()].map((name) => catalog.get(name));
function rank() {
  const ranked = new Map(),
    full = [];
  for (const c of cards) {
    if (!c.missing.length) full.push(c.name);
    for (const name of c.missing) {
      const entry = ranked.get(name) ?? { name, alone: 0, total: 0 };
      entry.total++;
      if (c.missing.length === 1) entry.alone++;
      ranked.set(name, entry);
    }
  }
  return {
    pool: cards.length,
    full: full.length,
    ranked: [...ranked.values()].sort(
      (a, b) =>
        b.alone - a.alone || b.total - a.total || a.name.localeCompare(b.name),
    ),
    names: full,
    missing: Object.fromEntries(
      cards.filter((c) => c.missing.length).map((c) => [c.name, c.missing]),
    ),
  };
}
const [mode = "rank", arg, seed = "20261229"] = process.argv.slice(2);
if (mode === "rank") console.log(JSON.stringify(rank()));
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
}
