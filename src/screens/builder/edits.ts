import { isLand, primaryType, PRIMARY_TYPES, ROLES, rolesOf } from "../../cards/classify.ts";
import type { CardData } from "../../cards/types.ts";
import { FORMATS } from "../../deck/formats.ts";
import { addCard, canBeCommander, moveBoard, setCategories, setCommander, setQty, updateCategory, type AddOptions } from "../../deck/model.ts";
import { ROLE_TARGETS } from "../../deck/stats.ts";
import { BOARDS, type Board, type CardLookup, type Deck, type DeckEntry } from "../../deck/types.ts";
import type { Settings } from "../../app/settings.ts";

export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Copies of a card already in the deck, over all printings. The maybeboard does not count. */
export const copiesOf = (deck: Deck, oracleId: string) =>
  deck.entries.reduce((sum, entry) => sum + (entry.oracleId === oracleId && entry.board !== "maybe" ? entry.qty : 0), 0);

/** Adds to the printing the deck already uses. The first legend of a commander deck leads it. */
export function addCopies(deck: Deck, card: CardData, options: AddOptions = {}): Deck {
  const { qty = 1, board = "main" } = options;
  const own = deck.entries.find((entry) => entry.oracleId === card.oracleId && entry.board === board);
  if (own) {
    const next = setQty(deck, own.id, own.qty + qty);
    return options.categories ? setCategories(next, own.id, options.categories) : next;
  }
  const leads = !deck.entries.length && board === "main" && FORMATS[deck.format].commander && canBeCommander(card, deck.format);
  if (leads) return addCard(deck, card, { ...options, board: "commander" });
  // Once a type is one of the deck's categories, new cards of that type go in it.
  const type = autoCategory(card);
  return addCard(deck, card, options.categories || !hasCategory(deck, type) ? options : { ...options, categories: [type] });
}

/** Adds to a group on the board: its own category, or a type group. */
export function addToGroup(deck: Deck, card: CardData, board: Board, category: string, lookup: CardLookup, qty = 1): Deck {
  if (sameName(autoCategory(card), category)) return addCopies(deck, card, { board, qty });
  return addCopies(ownTypes(deck, category, lookup), card, { board, qty, categories: [category] });
}

export function addCommander(deck: Deck, card: CardData, lookup: CardLookup): Deck {
  const own = deck.entries.find((entry) => entry.oracleId === card.oracleId && entry.board !== "commander");
  if (own) return setCommander(deck, own.id, lookup);
  const next = addCard(deck, card);
  const added = next.entries.find((entry) => entry.oracleId === card.oracleId && entry.board !== "commander");
  return added ? setCommander(next, added.id, lookup) : deck;
}

/** Takes one copy away, last added printing first. */
export function removeCopy(deck: Deck, oracleId: string): Deck {
  const entry = [...deck.entries].reverse().find((item) => item.oracleId === oracleId && item.board !== "maybe");
  return entry ? setQty(deck, entry.id, entry.qty - 1) : deck;
}

/** Removes copies above `limit`, from the sideboard and the last printing first. */
export function trimCopies(deck: Deck, ids: readonly string[], limit: number): Deck {
  let left = limit;
  return deck.entries.filter((entry) => ids.includes(entry.id)).sort((a, b) => BOARDS.indexOf(a.board) - BOARDS.indexOf(b.board)).reduce((next, entry) => {
    const keep = Math.min(entry.qty, left);
    left -= keep;
    return setQty(next, entry.id, keep);
  }, deck);
}

/** Why a card doesn't belong in this deck, if anything speaks against it. */
export function misfit(deck: Deck, card: CardData, lookup: CardLookup): "Off-color" | "Banned" | "Not legal" | null {
  const leaders = FORMATS[deck.format].commander ? deck.entries.filter((entry) => entry.board === "commander").map(lookup) : [];
  if (leaders.length && leaders.every((leader) => leader !== undefined) && card.colorIdentity.some((color) => !leaders.some((leader) => leader.colorIdentity.includes(color)))) return "Off-color";
  const status = deck.format === "casual" ? "legal" : card.legalities[deck.format];
  return status === "banned" ? "Banned" : status === "not_legal" ? "Not legal" : null;
}

export const removeEntries = (deck: Deck, ids: readonly string[]): Deck => ids.reduce((next, id) => setQty(next, id, 0), deck);

/** The name an entry is grouped under when it has no category of its own. */
export const autoCategory = (card: CardData | undefined) => (card ? primaryType(card) : "Loading");

const hasCategory = (deck: Deck, name: string) => deck.categories.some((category) => sameName(category.name, name));
export const isType = (name: string) => PRIMARY_TYPES.some((type) => sameName(type, name));

/**
 * Turns the automatic type groups of the main deck into real categories, in the order they are shown,
 * so they can be ordered, renamed, given a target and dropped on. Does nothing when `name` needs no such step.
 */
export function ownTypes(deck: Deck, name: string, lookup: CardLookup): Deck {
  if (hasCategory(deck, name) || !isType(name)) return deck;
  const loose = deck.entries.filter((entry) => entry.board === "main" && !entry.categories.length && lookup(entry)).map((entry) => ({ id: entry.id, type: autoCategory(lookup(entry)) }));
  return [...new Set(loose.map((item) => item.type))].sort((a, b) => Number(a === "Land") - Number(b === "Land") || a.localeCompare(b))
    .reduce((next, type) => setCategories(next, loose.filter((item) => item.type === type).map((item) => item.id), [type]), deck);
}

/** Moves cards to a board, and to a category as their primary one when given. */
export function placeEntries(deck: Deck, ids: readonly string[], board: Board, category: string | null, lookup: CardLookup): Deck {
  let next = deck;
  if (board === "commander") return ids.slice(0, 2).reduce((result, id) => setCommander(result, id, lookup), deck);
  if (category !== null) {
    for (const id of ids) {
      const entry = next.entries.find((item) => item.id === id);
      if (!entry || sameName(entry.categories[0] ?? autoCategory(lookup(entry)), category)) continue;
      const rest = entry.categories.slice(1).filter((name) => !sameName(name, category));
      const automatic = !rest.length && sameName(autoCategory(lookup(entry)), category) && !hasCategory(next, category);
      next = automatic ? setCategories(next, id, []) : setCategories(ownTypes(next, category, lookup), id, [category, ...rest]);
    }
  }
  return moveBoard(next, ids, board);
}

/** Whether dropping these cards there would change anything. */
export function canPlace(deck: Deck, ids: readonly string[], board: Board, category: string | null, lookup: CardLookup): boolean {
  const entries = deck.entries.filter((entry) => ids.includes(entry.id));
  if (board === "commander") return entries.length <= 2 && entries.some((entry) => entry.board !== board) && entries.every((entry) => { const card = lookup(entry); return card !== undefined && canBeCommander(card, deck.format); });
  return entries.some((entry) => entry.board !== board || (category !== null && !sameName(entry.categories[0] ?? autoCategory(lookup(entry)), category)));
}

/** Swaps a category with its neighbor in the display order. */
export function moveCategory(deck: Deck, name: string, by: -1 | 1): Deck {
  const from = deck.categories.findIndex((category) => sameName(category.name, name));
  const to = from + by;
  if (from < 0 || !deck.categories[to]) return deck;
  const categories = [...deck.categories];
  [categories[from], categories[to]] = [categories[to], categories[from]];
  return { ...deck, categories };
}

/** Adds a category to a card's list. A card only filed under its type moves to the new one, so the change is seen on the board. */
export const withCategory = (list: readonly string[], name: string): readonly string[] =>
  list.length === 1 && isType(list[0]) ? [name] : [...list, name];

/** Gives every card without a category, or only filed under its type, the main role its text suggests. */
export function categorizeByRole(deck: Deck, lookup: CardLookup): { deck: Deck; count: number } {
  const byRole = new Map<string, string[]>();
  for (const entry of deck.entries) {
    const card = lookup(entry);
    const [first, ...more] = entry.categories;
    if (!card || more.length || (first && !sameName(first, autoCategory(card))) || entry.board === "commander" || entry.board === "side") continue;
    const role = isLand(card) ? "Land" : rolesOf(card)[0];
    if (role && role !== first) byRole.set(role, [...(byRole.get(role) ?? []), entry.id]);
  }
  let next = deck;
  for (const role of [...ROLES, "Land"]) {
    const ids = byRole.get(role);
    if (!ids) continue;
    const isNew = !next.categories.some((category) => sameName(category.name, role));
    next = setCategories(next, ids, [role]);
    const target = ROLE_TARGETS[role as keyof typeof ROLE_TARGETS];
    if (isNew && target && FORMATS[deck.format].min === 100) next = updateCategory(next, role, { target });
  }
  return { deck: next, count: [...byRole.values()].flat().length };
}

export function entryPrice(entry: Pick<DeckEntry, "foil">, card: CardData | undefined, currency: Settings["currency"]): number | null {
  if (!card) return null;
  if (currency === "eur") return card.prices.eur;
  return entry.foil ? card.prices.usdFoil ?? card.prices.usd : card.prices.usd ?? card.prices.usdFoil;
}

export const PRINT_SORTS = { newest: "Newest first", cheap: "Cheapest first", dear: "Most expensive first" } as const;
/** Expects newest first. Printings without a price go last. */
export function sortPrintings(list: readonly CardData[], by: keyof typeof PRINT_SORTS, price: (card: CardData) => number | null): readonly CardData[] {
  if (by === "newest") return list;
  const none = by === "cheap" ? Infinity : -Infinity;
  const value = (card: CardData) => price(card) ?? none;
  return [...list].sort((a, b) => (value(a) === value(b) ? 0 : (value(a) - value(b)) * (by === "cheap" ? 1 : -1)));
}

const formats = new Map<string, Intl.NumberFormat>();
export function money(value: number | null, currency: Settings["currency"], whole = false): string {
  if (value === null) return "–";
  const key = `${currency}${whole}`;
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: whole ? 0 : 2, minimumFractionDigits: whole ? 0 : 2 }));
  return formats.get(key)!.format(value);
}
