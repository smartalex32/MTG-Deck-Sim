// Edit a deck as text: what the text does not mention (printings, categories, notes) stays.
import type { CardStore } from "../cards/store.ts";
import { isPrinting } from "../cards/scryfall.ts";
import { nameKey } from "../cards/names.ts";
import type { Deck, DeckEntry } from "./types.ts";
import { addCard, mergeSame, newId, setCategories } from "./model.ts";
import { exportDeck } from "./export.ts";
import { parseText } from "./parse-text.ts";
import type { ParsedLine } from "./parsed.ts";
import { resolveLines, unresolvedLine } from "./import.ts";

export const deckToText = (deck: Deck) => exportDeck(deck, () => undefined, "text");

/** Makes the deck match the edited text. */
export async function replaceFromText(deck: Deck, text: string, store: CardStore, signal?: AbortSignal): Promise<Deck> {
  const parsed = parseText(text);
  const left = new Map(deck.entries.map((entry) => [entry, entry.qty]));
  const kept: DeckEntry[] = [];
  const fresh: ParsedLine[] = [];

  const named = (line: ParsedLine) => {
    const key = nameKey(line.name);
    return deck.entries.filter((entry) => {
      if (nameKey(entry.name) !== key && nameKey(entry.name.split(" // ")[0]!) !== key) return false;
      const card = line.set ? store.get(entry.printingId) : undefined;
      return !line.set || (card !== undefined && isPrinting(line, card));
    });
  };
  const keep = (entry: DeckEntry, line: ParsedLine, qty: number) =>
    kept.push({ ...entry, id: newId(), qty, board: line.board, foil: entry.foil || line.foil, ...(line.categories.length && { categories: line.categories }) });

  // Lines take copies from their own board first, so a card moved between boards keeps its printing.
  const pending = parsed.lines.map((line) => ({ line, need: line.qty ?? 0, matches: line.error ? [] : named(line) }));
  for (const sameBoard of [true, false]) {
    for (const item of pending) {
      for (const entry of item.matches) {
        if ((entry.board === item.line.board) !== sameBoard) continue;
        const take = Math.min(item.need, left.get(entry)!);
        if (!take) continue;
        left.set(entry, left.get(entry)! - take);
        item.need -= take;
        keep(entry, item.line, take);
      }
    }
  }
  for (const { line, need, matches } of pending) {
    const model = matches.find((entry) => entry.board === line.board) ?? matches[0];
    if (model && need) keep(model, line, need);
    else if (!model) fresh.push(line);
  }

  // Entries that survive keep their id, so selection and cover art hold.
  const ids = new Set<string>();
  const entries = mergeSame({ ...deck, coverEntryId: null, entries: kept }).entries.map((entry) => {
    const old =
      deck.entries.find((item) => !ids.has(item.id) && item.printingId === entry.printingId && item.foil === entry.foil && item.board === entry.board) ??
      deck.entries.find((item) => !ids.has(item.id) && item.printingId === entry.printingId && item.foil === entry.foil);
    if (!old) return entry;
    ids.add(old.id);
    return { ...entry, id: old.id };
  });
  let next: Deck = { ...deck, entries, unresolved: [], coverEntryId: ids.has(deck.coverEntryId ?? "") ? deck.coverEntryId : null };
  for (const entry of entries) next = setCategories(next, entry.id, entry.categories);

  const found = await resolveLines(fresh, store, signal);
  for (const line of fresh) {
    const card = line.error ? undefined : found.card(line);
    const known = deck.entries.find((entry) => entry.oracleId === card?.oracleId);
    next = card
      ? addCard(next, card, { qty: line.qty!, board: line.board, foil: line.foil, categories: line.categories.length ? line.categories : known?.categories })
      : { ...next, unresolved: [...next.unresolved, unresolvedLine(line, found.miss(line))] };
  }
  return next;
}
