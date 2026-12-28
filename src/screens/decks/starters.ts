import { useEffect } from "react";
import { navigate } from "../../app/router.ts";
import { cardStore } from "../../cards/store.ts";
import { buildDeck, importDecklist } from "../../deck/import.ts";
import { library } from "../../deck/library.ts";
import { createDeck } from "../../deck/model.ts";
import { STARTER_DECKS, type StarterDeck } from "../../deck/starters.ts";
import type { FormatId } from "../../deck/types.ts";
import { toast } from "../../ui/index.tsx";

/** The commander, or the first card of a 60-card list. */
export const starterFace = (starter: StarterDeck) => importDecklist(starter.list).lines[0].name;

/** Loads the cover art of the starter decks in one request. */
export function useStarterArt() {
  useEffect(() => { void cardStore.resolveNames(STARTER_DECKS.map((starter) => ({ name: starterFace(starter) }))); }, []);
}

export async function addStarter(starter: StarterDeck) {
  const { deck } = await buildDeck(importDecklist(starter.list), cardStore, { name: starter.name, format: starter.format });
  if (deck.unresolved.some((line) => line.reason === "offline")) return toast("Starter decks need a connection the first time. Try again when you're online.", { tone: "bad" });
  navigate({ name: "deck", id: library.save({ ...deck, description: starter.description }).id });
}

export function newDeck(format: FormatId) {
  navigate({ name: "deck", id: library.save(createDeck({ format })).id });
}
