// Local input adapter only. Never fetch cards or write into the Forge installation.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Catalog, coverage } from "../src/sim/deck.ts";
const [mode, folder] = process.argv.slice(2);
if (!folder) throw Error("Expected coverage <directory with decks.json>");
const root = process.env.FORGE_TOOLS ?? ".tools";
const scripts = join(root, "forge-scripts"),
  tokens = join(root, "forge-2.0.14/res/tokenscripts");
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
else throw Error("Unknown mode");
