// Static adapter for Forge 2.0.14 card scripts (Card-Forge, GPL-3.0).
// The caller supplies the transport. A worker only needs these two modules.
import type { GameDeckCopy } from "../deck/types.ts";
import { Catalog } from "./deck.ts";

export const scriptKey = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/\s*\/\/\s*/g, " // ")
    .trim()
    .toLowerCase();

// Stable filenames avoid downloading a catalog of all names. Each bucket
// keeps its original keys, so hash collisions never select the wrong card.
export function scriptPath(key: string) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++)
    hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  const id = (hash >>> 0).toString(16).padStart(8, "0");
  return id.slice(0, 2) + "/" + id + ".json";
}

export type ScriptBucket = {
  cards: Record<string, string>;
  tokens: Record<string, string>;
  types?: string;
};

export async function loadDeckScripts(
  decks: GameDeckCopy[],
  read: (path: string) => Promise<string>,
) {
  const files = new Set(["common.json"]);
  for (const d of decks)
    for (const { card } of [...d.commanders, ...d.main])
      files.add(scriptPath(scriptKey(card.faces[0].name)));
  const cards = new Map<string, string>(),
    tokens = new Map<string, string>();
  let types: string | undefined;
  const queue = files.values();
  async function load() {
    for (const path of queue) {
      const data: ScriptBucket = JSON.parse(await read(path));
      for (const [key, text] of Object.entries(data.cards))
        cards.set(key, text);
      for (const [key, text] of Object.entries(data.tokens))
        tokens.set(key, text);
      if (data.types) types = data.types;
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, files.size) }, load));
  const catalog = new Catalog(
    (name, token) => (token ? tokens.get(name) : cards.get(scriptKey(name))),
    types,
  );
  const compiled = decks.map((d) => catalog.deck(d));
  for (const [id] of tokens) catalog.get(id, true);
  for (const def of catalog.cards.values())
    if (def.missing.includes("script missing"))
      throw Error("Missing packed script for " + def.name);
  return { decks: compiled, tokens: catalog.tokens };
}
