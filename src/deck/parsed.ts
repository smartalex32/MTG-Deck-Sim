import type { Board, CategoryDef, Deck, FormatId } from "./types.ts";

/** One card line of an imported list, before any card lookup. */
export interface ParsedLine {
  readonly line: number; // 1-based
  readonly raw: string;
  /** Null when the quantity is unusable; `error` says why. */
  readonly qty: number | null;
  readonly name: string;
  readonly set?: string;
  readonly collectorNumber?: string;
  /** Scryfall printing id, when the source knows it. */
  readonly printingId?: string;
  readonly foil: boolean;
  readonly board: Board;
  readonly categories: readonly string[];
  readonly error?: string;
}

export interface ParsedDeck {
  readonly name?: string;
  readonly format?: FormatId;
  readonly description?: string;
  readonly lines: readonly ParsedLine[];
  /** What the text looked like, for the player: "Arena list", "CSV"... */
  readonly detected: string;
  readonly categories: readonly CategoryDef[];
  /** Things left out on purpose, e.g. tokens. */
  readonly notes: readonly string[];
  /** Complete decks from a DeckLab file. `lines` is empty then. */
  readonly decks?: readonly Deck[];
}

const BOARD_CATEGORIES: readonly (readonly [RegExp, Board])[] = [
  [/^commanders?$/i, "commander"],
  [/^(sideboard|side)$/i, "side"],
  [/^(maybeboard|maybe|considering)$/i, "maybe"],
];

/** Archidekt keeps boards as categories: splits them from the real ones. */
export function boardFromCategories(categories: readonly string[]): { board?: Board; categories: string[] } {
  let board: Board | undefined;
  const rest = categories.filter((name) => {
    const match = BOARD_CATEGORIES.find(([pattern]) => pattern.test(name));
    if (match) board ??= match[1];
    return !match;
  });
  return { ...(board && { board }), categories: rest };
}

export function formatFromName(name: string): FormatId | undefined {
  const key = name.toLowerCase().replace(/[^a-z]/g, "");
  const names: Record<string, FormatId> = {
    commander: "commander", edh: "commander", commanderedh: "commander", brawl: "brawl", historicbrawl: "brawl", oathbreaker: "oathbreaker",
    paupercommander: "paupercommander", pauperedh: "paupercommander", pdh: "paupercommander", standard: "standard", pioneer: "pioneer", modern: "modern",
    legacy: "legacy", vintage: "vintage", pauper: "pauper", casual: "casual", custom: "casual",
  };
  return Object.hasOwn(names, key) ? names[key] : undefined;
}
