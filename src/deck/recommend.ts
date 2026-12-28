import { isObject } from "./json.ts";
import { nameKey } from "../cards/names.ts";
import type { FetchLike } from "../cards/scryfall.ts";
import type { Deck } from "./types.ts";

const API = "https://json.edhrec.com/pages";

export interface Recommendation {
  readonly name: string;
  /** How much more often this commander's decks play it than others in its colors, -1..1. */
  readonly synergy: number;
  /** Share of this commander's decks that play it, 0..1. */
  readonly inclusion: number;
  /** EDHREC's list: "High Synergy Cards", "Creatures"... */
  readonly category: string;
}

/** EDHREC's page name for a commander, or for a pair in either order. */
export function commanderSlug(names: readonly string[]): string {
  return names
    .map((name) =>
      nameKey(name.split(" // ")[0]!)
        .replace(/[^a-z0-9\s-]/g, "")
        .trim()
        .replace(/[\s-]+/g, "-"),
    )
    .sort()
    .join("-");
}

/** Cards other players run with this deck's commander and this deck does not. Empty when EDHREC has nothing or can't be reached. */
export async function recommendCards(deck: Deck, options: { fetch?: FetchLike; signal?: AbortSignal } = {}): Promise<Recommendation[]> {
  const commanders = deck.entries.filter((entry) => entry.board === "commander").map((entry) => entry.name);
  if (!commanders.length) return [];
  const load = async (path: string): Promise<unknown> => {
    const response = await (options.fetch ?? fetch)(`${API}${path}.json`, { signal: options.signal });
    return response.ok ? response.json() : null;
  };
  try {
    let page = await load(`/commanders/${commanderSlug(commanders)}`);
    if (isObject(page) && typeof page.redirect === "string" && /^\/[\w/-]+$/.test(page.redirect)) page = await load(page.redirect);
    return readPage(page, new Set(deck.entries.flatMap((entry) => [nameKey(entry.name), nameKey(entry.name.split(" // ")[0]!)])));
  } catch {
    return [];
  }
}

function readPage(page: unknown, owned: ReadonlySet<string>): Recommendation[] {
  const container = isObject(page) && isObject(page.container) ? page.container : {};
  const lists = isObject(container.json_dict) && Array.isArray(container.json_dict.cardlists) ? container.json_dict.cardlists.filter(isObject) : [];
  const found = new Map<string, Recommendation>();
  for (const list of lists) {
    for (const card of Array.isArray(list.cardviews) ? list.cardviews.filter(isObject) : []) {
      if (typeof card.name !== "string") continue;
      const key = nameKey(card.name);
      if (owned.has(key) || found.has(key)) continue;
      const decks = Number(card.num_decks) || 0;
      const possible = Number(card.potential_decks) || 0;
      found.set(key, { name: card.name, synergy: Number(card.synergy) || 0, inclusion: possible ? decks / possible : 0, category: String(list.header ?? "") });
    }
  }
  return [...found.values()];
}
