// Decks you can sit down with: your library plus the starters, addressed by one id.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { cardStore } from "../../cards/store.ts";
import { COLORS, type CardFace, type Color } from "../../cards/types.ts";
import { captureGameDeck } from "../../deck/capture.ts";
import { FORMATS } from "../../deck/formats.ts";
import { buildDeck, importDecklist } from "../../deck/import.ts";
import { library } from "../../deck/library.ts";
import { deckSize } from "../../deck/model.ts";
import { STARTER_DECKS } from "../../deck/starters.ts";
import type { Deck, FormatId, GameDeckCopy } from "../../deck/types.ts";
import { plural } from "../../format.ts";

export interface DeckInfo {
  readonly id: string;
  readonly name: string;
  readonly format: FormatId;
  readonly starter: boolean;
  readonly commanders: readonly string[];
  readonly cards: number;
  /** Why it can't be played yet. */
  readonly problem: string | null;
  readonly updatedAt: string | null;
  readonly cover: { readonly name: string; readonly printingId?: string; readonly oracleId?: string } | null;
}

export type DeckKind = "commander" | "sixty";
export const kindOf = (deck: Pick<DeckInfo, "format">): DeckKind => (FORMATS[deck.format].commander ? "commander" : "sixty");

const starters: readonly DeckInfo[] = STARTER_DECKS.map((starter) => {
  const { lines } = importDecklist(starter.list);
  const commanders = lines.filter((line) => line.board === "commander").map((line) => line.name);
  return {
    id: starter.id, name: starter.name, format: starter.format, starter: true, commanders, problem: null, updatedAt: null,
    cards: lines.reduce((sum, line) => sum + (line.board === "side" ? 0 : (line.qty ?? 0)), 0),
    cover: { name: commanders[0] ?? lines[0].name },
  };
});

function describe(deck: Deck): DeckInfo {
  const commanders = deck.entries.filter((entry) => entry.board === "commander");
  const cover = deck.entries.find((entry) => entry.id === deck.coverEntryId) ?? commanders[0] ?? deck.entries.find((entry) => entry.board === "main") ?? null;
  const unknown = deck.unresolved.length;
  const cards = deckSize(deck);
  return {
    id: deck.id, name: deck.name || "Untitled deck", format: deck.format, starter: false, commanders: commanders.map((entry) => entry.name), cards, cover, updatedAt: deck.updatedAt,
    problem: unknown ? `${plural(unknown, "unknown card")} to fix` : cards ? null : "No cards yet",
  };
}

let seen = -1;
let list: readonly DeckInfo[] = starters;
/** Your decks first, then the starters. */
export function allDecks(): readonly DeckInfo[] {
  if (library.version() !== seen) {
    seen = library.version();
    list = [...library.list().map(describe), ...starters];
  }
  return list;
}
export const findDeck = (id: string | null | undefined) => allDecks().find((deck) => deck.id === id);

const useCards = () => useSyncExternalStore(cardStore.subscribe, cardStore.version);

/** All decks, kept current, with their cover cards loading in the background. */
export function useDecks(): readonly DeckInfo[] {
  const decks = useSyncExternalStore(library.subscribe, allDecks);
  useCards();
  useEffect(() => {
    void cardStore.ensure(decks.flatMap((deck) => deck.cover?.printingId ?? []));
    void cardStore.resolveNames(starters.map((deck) => ({ name: deck.cover!.name })));
  }, [decks]);
  return decks;
}

const coverCard = ({ cover }: DeckInfo) =>
  cover ? (cover.printingId ? cardStore.lookup({ printingId: cover.printingId, oracleId: cover.oracleId ?? "" }) : cardStore.getByName(cover.name)) : undefined;
export const coverFace = (deck: DeckInfo | undefined): CardFace | undefined => deck && coverCard(deck)?.faces[0];
export function deckColors(deck: DeckInfo): readonly Color[] {
  const cards = deck.commanders.length ? deck.commanders.map(cardStore.getByName) : [coverCard(deck)];
  return COLORS.filter((color) => cards.some((card) => card?.colorIdentity.includes(color)));
}

/** Art for cards known only by name, such as the commanders at a table. */
export function useNamedArt(names: readonly string[]): (name: string | undefined) => string | undefined {
  useCards();
  const key = [...new Set(names)].sort().join("\n");
  useEffect(() => { if (key) void cardStore.resolveNames(key.split("\n").map((name) => ({ name }))); }, [key]);
  return useMemo(() => (name) => (name ? cardStore.getByName(name)?.faces[0].art || undefined : undefined), []);
}

const built = new Map<string, Promise<Deck>>();
function starterDeck(id: string): Promise<Deck> {
  const starter = STARTER_DECKS.find((item) => item.id === id);
  if (!starter) return Promise.reject(new Error("That deck is no longer here. Pick another one."));
  let deck = built.get(id);
  if (!deck) {
    deck = buildDeck(importDecklist(starter.list), cardStore, { name: starter.name, format: starter.format }).then((result) => {
      if (result.deck.unresolved.length) throw new Error(`${starter.name} could not be loaded. Check your connection and try again.`);
      return { ...result.deck, id };
    });
    built.set(id, deck);
    deck.catch(() => built.delete(id));
  }
  return deck;
}

/** The full deck, cards included. Rejects with a message for the player. */
export async function loadDeck(id: string): Promise<Deck> {
  await library.ready;
  const own = library.get(id);
  if (!own) return starterDeck(id);
  await cardStore.ensureDeck(own);
  return own;
}

export async function loadGameDeck(id: string): Promise<GameDeckCopy> {
  const deck = await loadDeck(id);
  try {
    return captureGameDeck(deck, cardStore.lookup);
  } catch (error) {
    if (deck.entries.some((entry) => !cardStore.lookup(entry))) throw new Error(`Some cards in ${deck.name} could not be loaded. Check your connection and try again.`);
    throw error;
  }
}

export const RANDOM = "random";
/** Turns "random" into a playable deck of the same kind. */
export function pickRandom(kind: DeckKind, avoid: readonly string[] = []): string {
  const options = allDecks().filter((deck) => kindOf(deck) === kind && !deck.problem);
  const fresh = options.filter((deck) => !avoid.includes(deck.id));
  const from = fresh.length ? fresh : options;
  return from[Math.floor(Math.random() * from.length)].id;
}

/** Starters of one kind in a steady order, own deck last, so default opponents differ from it. */
export function defaultOpponents(kind: DeckKind, count: number, own: string | null): string[] {
  const options = starters.filter((deck) => kindOf(deck) === kind).sort((a, b) => Number(a.id === own) - Number(b.id === own));
  const others = options.filter((deck) => deck.id !== own);
  return Array.from({ length: count }, (_, index) => others[index % others.length].id);
}
