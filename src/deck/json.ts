// DeckLab's own file format, and the checks that let untrusted JSON become a Deck.
import { BOARDS, type Board, type CategoryDef, type Deck, type DeckEntry, type FormatId, type UnresolvedLine } from "./types.ts";
import { MAX_QTY, createDeck, newId } from "./model.ts";
import { FORMATS } from "./formats.ts";

type Json = Record<string, unknown>;
export const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
export const objects = (value: unknown) => (Array.isArray(value) ? value.filter(isObject) : []);
/** Dates are compared as text, so only one form may get in. */
const date = (value: unknown, fallback: string) => {
  const time = Date.parse(str(value));
  return Number.isNaN(time) ? fallback : new Date(time).toISOString();
};
const quantity = (value: unknown) => (Number.isInteger(value) ? Math.min(MAX_QTY, Math.max(1, value as number)) : 1);
const board = (value: unknown): Board => (BOARDS.includes(value as Board) ? (value as Board) : "main");
export const asFormat = (value: unknown): FormatId | undefined => (typeof value === "string" && Object.hasOwn(FORMATS, value) ? (value as FormatId) : undefined);

const printing = (raw: Json): Partial<UnresolvedLine> => ({
  ...(str(raw.set) && { set: str(raw.set) }),
  ...(str(raw.collectorNumber) && { collectorNumber: str(raw.collectorNumber) }),
  ...(str(raw.printingId) && { printingId: str(raw.printingId) }),
  ...(raw.foil === true && { foil: true }),
});

function readEntry(raw: Json): DeckEntry | UnresolvedLine {
  const name = str(raw.name);
  const base = { id: str(raw.id) || newId(), qty: quantity(raw.qty), board: board(raw.board), categories: strings(raw.categories) };
  if (!str(raw.oracleId) || !str(raw.printingId)) return { ...base, raw: `${base.qty} ${name}`, query: name, ...printing(raw), reason: "offline", suggestions: [] };
  return { ...base, name, oracleId: str(raw.oracleId), printingId: str(raw.printingId), foil: raw.foil === true, ...(str(raw.note) && { note: str(raw.note) }) };
}

/** Reads a deck from JSON, or null when it is not one. Damaged entries become lines to fix, not losses. */
export function readDeck(raw: unknown): Deck | null {
  if (!isObject(raw) || !Array.isArray(raw.entries)) return null;
  const items = objects(raw.entries).map(readEntry);
  const base = createDeck();
  const created = date(raw.createdAt, base.createdAt);
  return {
    ...base,
    id: str(raw.id) || base.id,
    name: str(raw.name) || base.name,
    format: asFormat(raw.format) ?? base.format,
    description: str(raw.description),
    folder: str(raw.folder),
    tags: strings(raw.tags),
    coverEntryId: typeof raw.coverEntryId === "string" ? raw.coverEntryId : null,
    createdAt: created,
    updatedAt: date(raw.updatedAt, created),
    entries: items.filter((item): item is DeckEntry => "oracleId" in item),
    unresolved: [
      ...items.filter((item): item is UnresolvedLine => "query" in item),
      ...objects(raw.unresolved).map(
        (line): UnresolvedLine => ({
          id: str(line.id) || newId(),
          raw: str(line.raw),
          qty: quantity(line.qty),
          query: str(line.query),
          board: board(line.board),
          categories: strings(line.categories),
          reason: (["unknown", "ambiguous", "invalid", "offline"] as const).find((reason) => reason === line.reason) ?? "unknown",
          suggestions: strings(line.suggestions),
          ...printing(line),
        }),
      ),
    ],
    categories: objects(raw.categories).flatMap((category): CategoryDef[] =>
      str(category.name)
        ? [{ name: str(category.name), inDeck: category.inDeck !== false, inPrice: category.inPrice !== false, ...(typeof category.target === "number" && { target: category.target }) }]
        : [],
    ),
  };
}

export const writeDeckFile = (deck: Deck) => JSON.stringify({ decklab: "deck", version: 1, deck }, null, 1);

export const writeLibraryFile = (decks: readonly Deck[]) =>
  JSON.stringify({ decklab: "library", version: 1, exportedAt: new Date().toISOString(), decks }, null, 1);

/** The decks in a DeckLab file, or null when it is some other JSON. */
export function readDeckFile(raw: unknown): Deck[] | null {
  if (!isObject(raw)) return null;
  const list = raw.decklab === "deck" ? [raw.deck] : raw.decklab === "library" && Array.isArray(raw.decks) ? raw.decks : null;
  return list && list.map(readDeck).filter((deck) => deck !== null);
}
