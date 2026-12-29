// Static adapter for Forge 2.0.14 card scripts (Card-Forge, GPL-3.0).
import type { GameDeckCopy } from "../deck/types.ts";
import { Catalog } from "./deck.ts";

export const scriptKey = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/\s*\/\/\s*/g, " // ")
    .trim()
    .toLowerCase();

export const SHARDS = 4096;
export function scriptPath(key: string, count = SHARDS) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++)
    hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return ((hash >>> 0) % count) + ".json";
}

const record = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

export async function digest(text: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}

export async function fetchScripts(
  decks: readonly GameDeckCopy[],
  base: URL,
  request = fetch,
) {
  const read = async (name: string) => {
    const response = await request(new URL(name, base), {
      cache: name === "manifest.json" ? "no-cache" : "default",
      redirect: "error",
      mode: "same-origin",
    });
    if (!response.ok) throw Error("Missing script data");
    if (!response.body) throw Error("Empty script data");
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "",
      size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      if ((size += value.byteLength) > 1024 * 1024) {
        await reader.cancel();
        throw Error("Oversize script data");
      }
      text += decoder.decode(value, { stream: true });
    }
  };
  const manifest: unknown = JSON.parse(await read("manifest.json"));
  if (
    !record(manifest) ||
    manifest.version !== 1 ||
    !Array.isArray(manifest.hashes) ||
    manifest.hashes.length !== SHARDS + 1 ||
    !manifest.hashes.every(
      (h) => typeof h === "string" && /^[a-f0-9]{64}$/.test(h),
    )
  )
    throw Error("Invalid script manifest");
  const hashes = manifest.hashes;
  const build = await digest(JSON.stringify(hashes));
  if (build !== manifest.build) throw Error("Inconsistent script manifest");
  return loadDeckScripts(decks, async (path) => {
    const text = await read(build + "/" + path);
    const index = path === "common.json" ? SHARDS : Number(path.slice(0, -5));
    if ((await digest(text)) !== hashes[index])
      throw Error("Invalid script shard");
    return text;
  });
}

export async function loadDeckScripts(
  decks: readonly GameDeckCopy[],
  read: (path: string) => Promise<string>,
  count = SHARDS,
) {
  const files = new Set(["common.json"]);
  for (const d of decks)
    for (const { card } of [...d.commanders, ...d.main])
      files.add(scriptPath(scriptKey(card.faces[0].name), count));
  const cards = new Map<string, string>(),
    tokens = new Map<string, string>();
  let types: string | undefined;
  const queue = files.values();
  async function load() {
    for (const path of queue) {
      const data: unknown = JSON.parse(await read(path));
      if (!record(data) || !record(data.cards) || !record(data.tokens))
        throw Error("Invalid script shard");
      if (path === "common.json") {
        if (
          typeof data.types !== "string" ||
          !data.types.startsWith("[CreatureTypes]\n")
        )
          throw Error("Invalid type list");
        types = data.types;
      } else if (data.types !== undefined) throw Error("Unexpected type list");
      for (const [kind, entries] of [
        ["card", data.cards],
        ["token", data.tokens],
      ] as const) {
        for (const [key, text] of Object.entries(entries)) {
          const target = kind === "card" ? cards : tokens;
          if (
            !key ||
            (kind === "card"
              ? scriptKey(key) !== key || scriptPath(key, count) !== path
              : !/^[a-z0-9_-]+$/i.test(key)) ||
            typeof text !== "string" ||
            !/^Name:\s*\S/m.test(text) ||
            !/^Types:\s*\S/m.test(text) ||
            (target.has(key) && target.get(key) !== text)
          )
            throw Error("Invalid packed script");
          target.set(key, text);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(12, files.size) }, load));
  const catalog = new Catalog(
    (name, token) => (token ? tokens.get(name) : cards.get(scriptKey(name))),
    types,
  );
  const compiled = decks.map((d) => catalog.deck(d));
  for (const id of ["r_1_1_goblin", "c_a_treasure_sac", "c_a_clue_draw"])
    if (tokens.has(id)) catalog.get(id, true);
  // A few unknown cards only weaken the estimate, and the result lists them.
  // Without its commander, or with many unknown cards, a deck is not itself.
  const unknown = (def: { missing: readonly string[] }) =>
    def.missing.includes("script missing");
  for (const deck of compiled)
    if (deck.commanders.some(unknown) || deck.main.filter(unknown).length > 5)
      throw Error("Missing packed scripts");
  return { decks: compiled, tokens: catalog.tokens };
}
