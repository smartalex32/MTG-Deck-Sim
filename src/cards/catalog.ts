import { collapseName, closestNames, isCloseName, isExtra, isPrinting, nameKey } from "./names.ts";
import { search } from "./search.ts";
import type { Row } from "./codec.ts";
import type { CardMatch, CardMiss, CardRef, NamesResult, SearchOptions } from "./scryfall.ts";
import type { CardData } from "./types.ts";

export function createCatalog(rows: Row[]) {
  const ids = new Map<string, CardData>();
  const tokens = new Map<string, CardData>();
  const oracle = new Map<string, CardData>();
  const names = new Map<string, CardData>();
  const faces = new Map<string, CardData[]>();
  const aliases = new Map<string, CardData>();
  const keywords = new Set<string>();
  const formats = new Set<string>();
  for (const { card, tokenIds, hidden } of rows) {
    for (const id of tokenIds ?? []) tokens.set(id, card);
    ids.set(card.id, card);
    oracle.set(card.oracleId, card);
    for (const keyword of card.keywords) keywords.add(keyword.toLowerCase());
    for (const format in card.legalities) formats.add(format);
    if (isExtra(card) || card.layout === "front_card") continue;
    const key = nameKey(card.name);
    // A plane or a challenge deck piece can have the same name as a regular card.
    if (!hidden || !names.has(key)) names.set(key, card);
    if (card.faces.length > 1) for (const face of card.faces) {
      const key = nameKey(face.name);
      faces.set(key, [...(faces.get(key) ?? []), card]);
    }
  }
  // A real name always wins over another card's alternate one.
  for (const { card, aka, hidden } of rows) if (!hidden) for (const name of aka ?? []) if (!names.has(name) && !faces.has(name)) aliases.set(name, card);
  const all = [...names.values()].map((card) => card.name);
  function resolve(refs: readonly CardRef[]): NamesResult {
    const matches: CardMatch[] = [];
    const notFound: CardMiss[] = [];
    for (const ref of refs) {
      const name = collapseName(ref.name);
      const key = nameKey(name);
      const exact = names.get(key);
      const parts = faces.get(key) ?? [];
      const front = parts.find((part) => nameKey(part.faces[0].name) === key);
      const card = exact ?? front ?? (parts.length === 1 ? parts[0] : undefined) ?? aliases.get(key);
      if (card) {
        matches.push({ ref, card, how: isPrinting(ref, card) ? "printing" : "name" });
        continue;
      }
      const suggestions = parts.length ? parts.map((part) => part.name) : closestNames(name, all);
      const close = suggestions.length === 1 && names.get(nameKey(suggestions[0]));
      if (close && [close.name, ...close.faces.map((face) => face.name)].some((candidate) => isCloseName(name, candidate))) {
        matches.push({ ref, card: close, how: "fuzzy" });
      } else notFound.push({ ref, reason: suggestions.length > 1 ? "ambiguous" : "unknown", suggestions });
    }
    return { matches, notFound, cards: [...new Set(matches.map((match) => match.card))] };
  }
  return {
    resolve,
    byIds: (keys: readonly string[]) => keys.flatMap((key) => ids.get(key) ?? []),
    byTokens: (keys: readonly string[]) => keys.map((key) => ids.get(key) ?? tokens.get(key)),
    byOracle: (keys: readonly string[]) => keys.flatMap((key) => oracle.get(key) ?? []),
    autocomplete(query: string) {
      const wanted = nameKey(query);
      if (wanted.length < 2) return [];
      return [...names].filter(([key]) => key.includes(wanted))
        .sort(([a], [b]) => a.indexOf(wanted) - b.indexOf(wanted) || a.length - b.length || a.localeCompare(b))
        .slice(0, 20).map(([, card]) => card.name);
    },
    search: (query: string, options: SearchOptions) => search(rows, { keywords, formats }, query, options) ?? null,
  };
}

export type Catalog = ReturnType<typeof createCatalog>;
