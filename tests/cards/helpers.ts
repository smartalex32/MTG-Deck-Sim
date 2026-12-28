import { readFileSync } from "node:fs";
import type { CardData } from "../../src/cards/types.ts";
import { isPrinting, withName, type CardMatch, type CardMiss } from "../../src/cards/scryfall.ts";
import { createCardStore, type CardStore } from "../../src/cards/store.ts";

/** Real cards, saved from Scryfall. */
export const fixtures = JSON.parse(readFileSync(new URL("./fixtures.json", import.meta.url), "utf8")) as CardData[];

export function card(name: string): CardData {
  const found = withName(fixtures, name)[0];
  if (!found) throw new Error(`No fixture for ${name}`);
  return found;
}

export const online = { value: true };

/** A store whose "Scryfall" only knows the fixtures. */
export function fixtureStore(): CardStore {
  return createCardStore({
    backend: Promise.resolve(null),
    api: {
      async fetchByIds(ids) {
        if (!online.value) throw new Error("offline");
        const cards = fixtures.filter((item) => ids.includes(item.id));
        return { cards, notFound: ids.filter((id) => !cards.some((item) => item.id === id)) };
      },
      async fetchByNames(refs) {
        const matches: CardMatch[] = [];
        const notFound: CardMiss[] = [];
        for (const ref of refs) {
          const found = online.value ? withName(fixtures, ref.name)[0] : undefined;
          if (found) matches.push({ ref, card: found, how: isPrinting(ref, found) ? "printing" : "name" });
          else if (ref.name === "Lightnin Bolt" && online.value) matches.push({ ref, card: card("Lightning Bolt"), how: "fuzzy" });
          else notFound.push({ ref, reason: online.value ? "unknown" : "offline", suggestions: [] });
        }
        return { cards: matches.map((match) => match.card), matches, notFound };
      },
    },
  });
}
