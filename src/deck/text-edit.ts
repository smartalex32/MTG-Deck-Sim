// Edit a deck as text: what the text does not mention (printings, categories, notes) stays.
import type { CardStore } from "../cards/store.ts";
import { isPrinting } from "../cards/scryfall.ts";
import { nameKey } from "../cards/names.ts";
import type { Deck, DeckEntry, UnresolvedLine } from "./types.ts";
import { addCard, mergeSame, newId, setCategories } from "./model.ts";
import { asTyped, exportDeck, oneLine } from "./export.ts";
import { parseText } from "./parse-text.ts";
import type { ParsedLine } from "./parsed.ts";
import { resolveLines, unresolvedLine } from "./import.ts";

export const deckToText = (deck: Deck) => exportDeck(deck, () => undefined, "text", { raw: true });

/** "0 Sol Ring" or "Sol Ring x0" takes the card out. */
const ZERO = /^(?:SB:\s*|[-*•–]\s+)?0+(?:x|[\s,;]|$)|\sx0+$/i;
const UNTOUCHED = "\u0001untouched-";

/** Makes the deck match the edited text. */
export async function replaceFromText(deck: Deck, text: string, store: CardStore, signal?: AbortSignal): Promise<Deck> {
  // A line that is still as it was keeps everything known about it, also what the text can't show.
  const waiting = [...deck.unresolved];
  const untouched: UnresolvedLine[] = [];
  // It is set aside before parsing, because it may read as a heading or a comment. Only the board comes from its new place.
  const asides: UnresolvedLine[] = [];
  const marked = text.split(/\r\n|\r|\n/).map((row) => {
    const at = row.trim() ? waiting.findIndex((old) => asTyped(old) === oneLine(row)) : -1;
    return at < 0 ? row : `1 ${UNTOUCHED}${asides.push(waiting.splice(at, 1)[0]!) - 1}`;
  });
  const lines = parseText(marked.join("\n")).lines.filter((line) => {
    const old = line.name.startsWith(UNTOUCHED) ? asides[Number(line.name.slice(UNTOUCHED.length))] : undefined;
    if (old) untouched.push({ ...old, board: line.board });
    return !old && !ZERO.test(line.raw);
  });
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
  const pending = lines.map((line) => ({ line, need: line.qty ?? 0, matches: line.error ? [] : named(line) }));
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
  let next: Deck = { ...deck, entries, unresolved: untouched, coverEntryId: ids.has(deck.coverEntryId ?? "") ? deck.coverEntryId : null };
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
