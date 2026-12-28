import { isLand, primaryType, ROLES, rolesOf } from "../../cards/classify.ts";
import type { CardData } from "../../cards/types.ts";
import { FORMATS } from "../../deck/formats.ts";
import { addCard, canBeCommander, moveBoard, setCategories, setCommander, setQty, updateCategory, type AddOptions } from "../../deck/model.ts";
import { ROLE_TARGETS } from "../../deck/stats.ts";
import type { Board, CardLookup, Deck, DeckEntry } from "../../deck/types.ts";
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
  return addCard(deck, card, leads ? { ...options, board: "commander" } : options);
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

export const removeEntries = (deck: Deck, ids: readonly string[]): Deck => ids.reduce((next, id) => setQty(next, id, 0), deck);

/** The name an entry is grouped under when it has no category of its own. */
export const autoCategory = (card: CardData | undefined) => (card ? primaryType(card) : "Loading");

/** Moves cards to a board, and to a category as their primary one when given. */
export function placeEntries(deck: Deck, ids: readonly string[], board: Board, category: string | null, lookup: CardLookup): Deck {
  let next = deck;
  if (board === "commander") return ids.slice(0, 2).reduce((result, id) => setCommander(result, id, lookup), deck);
  if (category !== null) {
    for (const id of ids) {
      const entry = next.entries.find((item) => item.id === id);
      if (!entry || sameName(entry.categories[0] ?? autoCategory(lookup(entry)), category)) continue;
      const rest = entry.categories.slice(1).filter((name) => !sameName(name, category));
      const automatic = !rest.length && sameName(autoCategory(lookup(entry)), category) && !next.categories.some((own) => sameName(own.name, category));
      next = setCategories(next, id, automatic ? [] : [category, ...rest]);
    }
  }
  return moveBoard(next, ids, board);
}

/** Swaps a category with its neighbour in the display order. */
export function moveCategory(deck: Deck, name: string, by: -1 | 1): Deck {
  const from = deck.categories.findIndex((category) => sameName(category.name, name));
  const to = from + by;
  if (from < 0 || !deck.categories[to]) return deck;
  const categories = [...deck.categories];
  [categories[from], categories[to]] = [categories[to], categories[from]];
  return { ...deck, categories };
}

/** Gives every card without a category the main role its text suggests. */
export function categoriseByRole(deck: Deck, lookup: CardLookup): { deck: Deck; count: number } {
  const byRole = new Map<string, string[]>();
  for (const entry of deck.entries) {
    const card = lookup(entry);
    if (!card || entry.categories.length || entry.board === "commander" || entry.board === "side") continue;
    const role = isLand(card) ? "Land" : rolesOf(card)[0];
    if (role) byRole.set(role, [...(byRole.get(role) ?? []), entry.id]);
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

const formats = new Map<string, Intl.NumberFormat>();
export function money(value: number | null, currency: Settings["currency"], whole = false): string {
  if (value === null) return "–";
  const key = `${currency}${whole}`;
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: whole ? 0 : 2, minimumFractionDigits: whole ? 0 : 2 }));
  return formats.get(key)!.format(value);
}
