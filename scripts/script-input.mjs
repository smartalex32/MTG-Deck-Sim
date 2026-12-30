// Local input adapter only. Never fetch cards or write into the Forge installation.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { scriptIndex } from "./forge-scripts.mjs";
import { Catalog } from "../src/sim/deck.ts";
export function localCatalog(root = process.env.FORGE_TOOLS ?? ".tools") {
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
  return catalog;
}
export function localDecks(catalog, folder, strict = false) {
  const read = (p) => readFileSync(p, "utf8");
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
      if (commander && strict) process.exitCode = 1;
    }
  }
  return decks;
}
