import type { CardData } from "../cards/types.ts";
import type { Board, CardLookup, CategoryDef, Deck, DeckEntry } from "./types.ts";
import { canBeCommander, canPair } from "./commander.ts";

export const MAX_QTY = 999;

/** Random id. Works on plain http too, where crypto.randomUUID is missing. */
export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createDeck(init: Partial<Omit<Deck, "id">> = {}): Deck {
  const now = new Date().toISOString();
  return {
    name: "New deck",
    format: "commander",
    description: "",
    folder: "",
    tags: [],
    coverEntryId: null,
    createdAt: now,
    updatedAt: now,
    entries: [],
    unresolved: [],
    categories: [],
    ...init,
    id: newId(),
  };
}

const toQty = (value: number) => Math.min(MAX_QTY, Math.max(0, Math.trunc(value) || 0));
const sameCategory = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function uniqueNames(names: readonly string[]): string[] {
  const clean = names.map((name) => name.trim()).filter(Boolean);
  return clean.filter((name, i) => clean.findIndex((other) => sameCategory(other, name)) === i);
}

/** Joins entries that are the same printing, finish and board. Drops empty ones. */
export function mergeSame(deck: Deck): Deck {
  const merged = new Map<string, DeckEntry>();
  const movedTo = new Map<string, string>();
  for (const entry of deck.entries) {
    if (entry.qty < 1) continue;
    const key = `${entry.printingId}|${entry.oracleId}|${entry.foil}|${entry.board}`;
    const first = merged.get(key);
    movedTo.set(entry.id, first?.id ?? entry.id);
    const note = [...new Set([first?.note, entry.note].filter(Boolean))].join("\n") || undefined;
    merged.set(
      key,
      first
        ? { ...first, qty: toQty(first.qty + entry.qty), categories: uniqueNames([...first.categories, ...entry.categories]), ...(note !== undefined && { note }) }
        : entry,
    );
  }
  return { ...deck, entries: [...merged.values()], coverEntryId: movedTo.get(deck.coverEntryId ?? "") ?? null };
}

/** Changes `qty` copies of an entry (all when omitted), splitting it when some copies stay as they were. */
function change(deck: Deck, ids: string | readonly string[], patch: (entry: DeckEntry) => Partial<DeckEntry>, qty?: number): Deck {
  const wanted = new Set(typeof ids === "string" ? [ids] : ids);
  const entries = deck.entries.flatMap((entry) => {
    if (!wanted.has(entry.id)) return [entry];
    const count = qty === undefined ? entry.qty : Math.min(entry.qty, toQty(qty));
    if (count === 0) return [entry];
    if (count === entry.qty) return [{ ...entry, ...patch(entry) }];
    return [{ ...entry, qty: entry.qty - count }, { ...entry, ...patch(entry), id: newId(), qty: count }];
  });
  return mergeSame({ ...deck, entries });
}

/** Adds definitions for category names the deck does not have yet. */
function withCategories(deck: Deck, names: readonly string[]): Deck {
  const missing = uniqueNames(names).filter((name) => !deck.categories.some((category) => sameCategory(category.name, name)));
  return missing.length ? { ...deck, categories: [...deck.categories, ...missing.map((name) => ({ name, inDeck: true, inPrice: true }))] } : deck;
}

export interface AddOptions {
  readonly qty?: number;
  readonly board?: Board;
  readonly categories?: readonly string[];
  readonly foil?: boolean;
  readonly id?: string;
}

/** The finish this printing can really have, closest to the one asked for. */
function finishFor(card: CardData, foil: boolean): boolean {
  if (foil) return !card.finishes.length || card.finishes.some((finish) => finish !== "nonfoil");
  return card.finishes.length > 0 && !card.finishes.includes("nonfoil");
}

export function addCard(deck: Deck, card: CardData, { qty = 1, board = "main", categories = [], foil = false, id = newId() }: AddOptions = {}): Deck {
  const entry: DeckEntry = {
    id,
    name: card.name,
    oracleId: card.oracleId,
    printingId: card.id,
    qty: toQty(qty),
    board,
    categories: uniqueNames(categories),
    foil: finishFor(card, foil),
  };
  return mergeSame({ ...withCategories(deck, entry.categories), entries: [...deck.entries, entry] });
}

/** Zero removes the entry. */
export function setQty(deck: Deck, entryId: string, qty: number): Deck {
  return mergeSame({ ...deck, entries: deck.entries.map((entry) => (entry.id === entryId ? { ...entry, qty: toQty(qty) } : entry)) });
}

export function moveBoard(deck: Deck, entryIds: string | readonly string[], board: Board, qty?: number): Deck {
  return change(deck, entryIds, () => ({ board }), qty);
}

/** Switches all copies, or `qty` of them, to another printing. */
export function setPrinting(deck: Deck, entryIds: string | readonly string[], card: CardData, qty?: number): Deck {
  return change(deck, entryIds, (entry) => ({ name: card.name, oracleId: card.oracleId, printingId: card.id, foil: finishFor(card, entry.foil) }), qty);
}

export function setFoil(deck: Deck, entryIds: string | readonly string[], foil: boolean, qty?: number): Deck {
  return change(deck, entryIds, () => ({ foil }), qty);
}

export function setCategories(deck: Deck, entryIds: string | readonly string[], categories: readonly string[]): Deck {
  return change(withCategories(deck, categories), entryIds, () => ({ categories: uniqueNames(categories) }));
}

export function setNote(deck: Deck, entryId: string, note: string): Deck {
  return change(deck, entryId, () => ({ note: note || undefined }));
}

/* ---------- categories ---------- */

export function addCategory(deck: Deck, name: string, options: Partial<Omit<CategoryDef, "name">> = {}): Deck {
  const next = withCategories(deck, [name]);
  return next === deck ? deck : updateCategory(next, name.trim(), options);
}

export function updateCategory(deck: Deck, name: string, patch: Partial<Omit<CategoryDef, "name">>): Deck {
  return { ...deck, categories: deck.categories.map((category) => (sameCategory(category.name, name) ? { ...category, ...patch } : category)) };
}

const recategorize = (deck: Deck, edit: (names: readonly string[]) => readonly string[]): Pick<Deck, "entries" | "unresolved"> => ({
  entries: deck.entries.map((entry) => ({ ...entry, categories: uniqueNames(edit(entry.categories)) })),
  unresolved: deck.unresolved.map((line) => ({ ...line, categories: uniqueNames(edit(line.categories)) })),
});

/** Renaming onto an existing category joins the two. */
export function renameCategory(deck: Deck, from: string, to: string): Deck {
  const name = to.trim();
  if (!name) return deck;
  const taken = deck.categories.some((category) => sameCategory(category.name, name) && !sameCategory(category.name, from));
  const categories = taken
    ? deck.categories.filter((category) => !sameCategory(category.name, from))
    : deck.categories.map((category) => (sameCategory(category.name, from) ? { ...category, name } : category));
  return { ...deck, categories, ...recategorize(deck, (names) => names.map((old) => (sameCategory(old, from) ? name : old))) };
}

/** Cards in it stay in the deck. */
export function removeCategory(deck: Deck, name: string): Deck {
  return {
    ...deck,
    categories: deck.categories.filter((category) => !sameCategory(category.name, name)),
    ...recategorize(deck, (names) => names.filter((old) => !sameCategory(old, name))),
  };
}

/* ---------- commanders ---------- */

/**
 * Makes one copy of the entry a commander. It joins the current commander when the two may
 * pair up, and otherwise replaces it: the old one goes back to the main deck.
 */
export function setCommander(deck: Deck, entryId: string, lookup: CardLookup): Deck {
  const entry = deck.entries.find((item) => item.id === entryId);
  if (!entry || entry.board === "commander") return deck;
  const card = lookup(entry);
  const current = deck.entries.filter((item) => item.board === "commander");
  const partner = current.length === 1 && current[0]!.qty === 1 ? lookup(current[0]!) : undefined;
  const joins = card !== undefined && partner !== undefined && canPair(card, partner, deck.format);
  const cleared = joins ? deck : { ...deck, entries: deck.entries.map((item) => (item.board === "commander" ? { ...item, board: "main" as const } : item)) };
  return change(cleared, entryId, () => ({ board: "commander" }), 1);
}

export function unsetCommander(deck: Deck, entryId: string): Deck {
  return deck.entries.some((entry) => entry.id === entryId && entry.board === "commander") ? moveBoard(deck, entryId, "main") : deck;
}

export { canBeCommander, canPair };

/* ---------- whole deck ---------- */

export function duplicateDeck(deck: Deck, name = `${deck.name} copy`): Deck {
  const now = new Date().toISOString();
  return { ...deck, id: newId(), name, createdAt: now, updatedAt: now };
}

/** Adds everything in `from` to a deck. A deck that has a commander keeps it. */
export function combineDecks(into: Deck, from: Deck): Deck {
  const led = into.entries.some((entry) => entry.board === "commander");
  const place = (board: Board) => (led && board === "commander" ? "main" : board);
  const known = { ...into, categories: [...into.categories, ...from.categories.filter((category) => !into.categories.some((own) => sameCategory(own.name, category.name)))] };
  return mergeSame({
    ...withCategories(known, from.entries.flatMap((entry) => entry.categories)),
    entries: [...into.entries, ...from.entries.map((entry) => ({ ...entry, id: newId(), board: place(entry.board) }))],
    unresolved: [...into.unresolved, ...from.unresolved.map((line) => ({ ...line, id: newId(), board: place(line.board) }))],
  });
}

export function resolveUnresolved(deck: Deck, lineId: string, card: CardData): Deck {
  const line = deck.unresolved.find((item) => item.id === lineId);
  if (!line) return deck;
  // Two tabs can fix the same line. Keeping its id makes that one card, not two.
  return addCard(dropUnresolved(deck, lineId), card, { id: lineId, qty: line.qty, board: line.board, categories: line.categories, foil: line.foil });
}

export function dropUnresolved(deck: Deck, lineId: string): Deck {
  return { ...deck, unresolved: deck.unresolved.filter((line) => line.id !== lineId) };
}

function primaryCategory(deck: Pick<Deck, "categories">, entry: Pick<DeckEntry, "categories">): CategoryDef | undefined {
  const name = entry.categories[0];
  return name === undefined ? undefined : deck.categories.find((category) => sameCategory(category.name, name));
}

/** Whether the entry is part of the deck as played: main deck or commander, and not in a category kept outside. */
export function isPlayed(deck: Pick<Deck, "categories">, entry: DeckEntry): boolean {
  return (entry.board === "main" || entry.board === "commander") && (primaryCategory(deck, entry)?.inDeck ?? true);
}

export function isPriced(deck: Pick<Deck, "categories">, entry: DeckEntry): boolean {
  return entry.board !== "maybe" && (primaryCategory(deck, entry)?.inPrice ?? true);
}

export const countCards = (entries: readonly Pick<DeckEntry, "qty">[]) => entries.reduce((sum, entry) => sum + entry.qty, 0);

/** Main deck plus commanders, the number format rules look at. */
export const deckSize = (deck: Deck) => countCards(deck.entries.filter((entry) => isPlayed(deck, entry)));

export function coverEntry(deck: Deck): DeckEntry | undefined {
  return deck.entries.find((entry) => entry.id === deck.coverEntryId) ?? deck.entries.find((entry) => entry.board === "commander") ?? deck.entries[0];
}
