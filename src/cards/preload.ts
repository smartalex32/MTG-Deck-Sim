import type { GameDeckCopy } from "../deck/types.ts";

/** Fetches your own deck's card images in the background, so a drawn card is never blank. */
export function preloadDeck(deck: GameDeckCopy) {
  for (const { card } of [...deck.commanders, ...deck.main]) {
    if (!card.faces[0].image) continue;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.fetchPriority = "low";
    image.src = card.faces[0].image;
  }
}
