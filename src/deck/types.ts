// Shared deck contract. See GLOSSARY.md: Deck library, Deck draft, Deck revision, Game deck copy.
import type { CardData } from "../cards/types.ts";

export type Board = "commander" | "main" | "side" | "maybe";
export const BOARDS: readonly Board[] = ["commander", "main", "side", "maybe"];

export type FormatId =
  | "commander" | "brawl" | "oathbreaker" | "paupercommander"
  | "standard" | "pioneer" | "modern" | "legacy" | "vintage" | "pauper" | "casual";

export interface DeckEntry {
  readonly id: string; // stable within the deck
  readonly name: string;
  readonly oracleId: string;
  /** Chosen Card printing (Scryfall id). Mixed printings of one card are separate entries. */
  readonly printingId: string;
  readonly qty: number; // >= 1
  readonly board: Board;
  /** Player categories, first is primary. Empty = grouped automatically. */
  readonly categories: readonly string[];
  readonly foil: boolean;
  readonly note?: string;
}

/** An imported line that is not a known card yet. Never silently dropped. */
export interface UnresolvedLine {
  readonly id: string;
  readonly raw: string;
  readonly qty: number;
  readonly query: string;
  readonly board: Board;
  readonly categories: readonly string[];
  readonly reason: "unknown" | "ambiguous" | "invalid" | "offline";
  readonly suggestions: readonly string[]; // card names
  /** The printing the list asked for, used once the card is found. */
  readonly set?: string;
  readonly collectorNumber?: string;
  readonly printingId?: string;
  readonly foil?: boolean;
}

export interface CategoryDef {
  readonly name: string;
  /** false: cards whose primary category is this do not count toward deck size, stats or play. */
  readonly inDeck: boolean;
  readonly inPrice: boolean;
  readonly target?: number; // goal count shown in the header, e.g. Ramp 10
}

export interface Deck {
  readonly id: string;
  readonly name: string;
  readonly format: FormatId;
  readonly description: string;
  readonly folder: string; // "" = none
  readonly tags: readonly string[];
  /** Entry whose art is the cover; null = first commander, else first card. */
  readonly coverEntryId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly entries: readonly DeckEntry[];
  readonly unresolved: readonly UnresolvedLine[];
  readonly categories: readonly CategoryDef[];
}

/** Resolves a card for an entry. Undefined while its data is still loading. */
export type CardLookup = (entry: Pick<DeckEntry, "printingId" | "oracleId">) => CardData | undefined;

/** Fixed list captured when a player becomes ready. Self-contained: carries its card data. */
export interface GameDeckCopy {
  readonly deckId: string;
  readonly name: string;
  readonly format: FormatId;
  readonly capturedAt: string;
  readonly commanders: readonly { readonly card: CardData; readonly qty: number }[];
  readonly main: readonly { readonly card: CardData; readonly qty: number }[];
  readonly side: readonly { readonly card: CardData; readonly qty: number }[];
  readonly warnings: readonly string[]; // non-empty = House-rule deck
}
