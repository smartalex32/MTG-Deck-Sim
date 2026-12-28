// Decks saved by DeckLab before the 2026 rewrite.
import { isPrintingId } from "../cards/scryfall.ts";
import type { Board, Deck, DeckEntry, UnresolvedLine } from "./types.ts";
import { isObject } from "./json.ts";
import { createDeck, mergeSame, newId } from "./model.ts";

export const LEGACY_KEY = "decklab.commander.drafts.v1";

const BOARD: Readonly<Record<string, Board>> = { commander: "commander", mainboard: "main", sideboard: "side", maybeboard: "maybe" };
const objects = (value: unknown) => (Array.isArray(value) ? value.filter(isObject) : []);
const boardOf = (raw: Record<string, unknown>): Board => (raw.commander === true ? "commander" : (BOARD[String(raw.section)] ?? "main"));

function convertCard(raw: Record<string, unknown>): (DeckEntry | UnresolvedLine)[] {
  const name = String(raw.name ?? "");
  const oracleId = /^scryfall-(.+)$/.exec(String(raw.gameplayId))?.[1];
  const base = { board: boardOf(raw), categories: [] };
  const copies = objects(raw.copies).map((copy) => String(copy.printingId));
  if (!copies.length) return [];
  // The old built-in sample cards had made-up ids, so those are looked up again by name.
  if (!oracleId || !copies.every(isPrintingId)) return [{ ...base, id: newId(), qty: copies.length, raw: `${copies.length} ${name}`, query: name, reason: "offline", suggestions: [] }];
  return [...new Set(copies)].map((printingId) => ({ ...base, id: newId(), name, oracleId, printingId, qty: copies.filter((id) => id === printingId).length, foil: false }));
}

function convertDraft(raw: Record<string, unknown>): Deck {
  const items = objects(raw.cards).flatMap(convertCard);
  const updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString();
  const lines = objects(raw.unresolvedEntries)
    .filter((entry) => entry.removed !== true)
    .map((entry): UnresolvedLine => ({
      id: newId(),
      raw: String(entry.rawLine ?? entry.cardQuery ?? ""),
      qty: typeof entry.quantity === "number" ? entry.quantity : 1,
      query: String(entry.cardQuery ?? ""),
      board: boardOf(entry),
      categories: [],
      reason: entry.status === "ambiguous" || entry.status === "invalid" ? entry.status : "unknown",
      suggestions: objects(entry.candidates).map((card) => String(card.name)),
    }));
  return mergeSame({
    ...createDeck({ name: String(raw.name || "Untitled deck"), createdAt: updatedAt, updatedAt }),
    id: String(raw.id),
    entries: items.filter((item): item is DeckEntry => "oracleId" in item),
    unresolved: [...items.filter((item): item is UnresolvedLine => "query" in item), ...lines],
  });
}

/** Keeps the old deck ids, so converting twice gives the same decks. */
export function readLegacyDecks(json: string | null): Deck[] {
  try {
    return objects(JSON.parse(json ?? "[]")).filter((raw) => typeof raw.id === "string" && raw.id && Array.isArray(raw.cards)).map(convertDraft);
  } catch {
    return [];
  }
}
