import { checkDeck } from "./formats.ts";
import { isPlayed } from "./model.ts";
import type { CardLookup, Deck, DeckEntry, GameDeckCopy } from "./types.ts";

/** Fixes the deck as it is now for a game. Throws a message for the player when it can't be played yet. */
export function captureGameDeck(deck: Deck, lookup: CardLookup): GameDeckCopy {
  if (deck.unresolved.length) throw new Error("Fix the unknown cards in this deck first.");
  const take = (entries: readonly DeckEntry[]) =>
    entries.map((entry) => {
      const card = lookup(entry);
      if (!card) throw new Error("Some cards are still loading. Try again in a moment.");
      return { card, qty: entry.qty };
    });
  const played = deck.entries.filter((entry) => isPlayed(deck, entry));
  if (!played.length) throw new Error("This deck has no cards yet.");
  return {
    deckId: deck.id,
    name: deck.name,
    format: deck.format,
    capturedAt: new Date().toISOString(),
    commanders: take(played.filter((entry) => entry.board === "commander")),
    main: take(played.filter((entry) => entry.board === "main")),
    side: take(deck.entries.filter((entry) => entry.board === "side")),
    warnings: checkDeck(deck, lookup).map((issue) => issue.message),
  };
}
