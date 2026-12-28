import { primaryType, PRIMARY_TYPES, ROLES, rolesOf } from "../../cards/classify.ts";
import type { CardData } from "../../cards/types.ts";
import type { Board, CardLookup, CategoryDef, Deck, DeckEntry } from "../../deck/types.ts";
import type { Settings } from "../../app/settings.ts";
import { autoCategory, entryPrice, sameName } from "./edits.ts";

export const GROUPS = { category: "Category", type: "Type", mana: "Mana value", color: "Colour", role: "Role", rarity: "Rarity", none: "No groups" } as const;
export type GroupBy = keyof typeof GROUPS;
export const SORTS = { mana: "Mana value", name: "Name", price: "Price", color: "Colour", type: "Type", rarity: "Rarity", set: "Set", qty: "Quantity", category: "Category" } as const;
export type SortBy = keyof typeof SORTS;

export interface Item { readonly entry: DeckEntry; readonly card: CardData | undefined }
export interface Group {
  /** Also the category name when grouping by category. */
  readonly name: string;
  readonly board: Board;
  readonly items: readonly Item[];
  readonly count: number;
  readonly category?: CategoryDef;
  /** Cards that carry this category anywhere, counted against its target. */
  readonly tagged?: number;
}

const COLOR_NAMES = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" } as const;
const COLOR_ORDER = [...Object.values(COLOR_NAMES), "Multicolour", "Colourless", "Lands"];
const RARITIES = ["mythic", "rare", "uncommon", "common", "special", "bonus"];
const RARITY_ORDER = RARITIES.map((rarity) => rarity[0].toUpperCase() + rarity.slice(1));
const sum = (items: readonly Item[]) => items.reduce((total, { entry }) => total + entry.qty, 0);

const isLand = (card: CardData) => primaryType(card) === "Land";
function colorGroup(card: CardData): string {
  if (isLand(card)) return "Lands";
  return card.colors.length > 1 ? "Multicolour" : card.colors[0] ? COLOR_NAMES[card.colors[0]] : "Colourless";
}

function groupName({ entry, card }: Item, by: GroupBy): string {
  if (by === "none") return "Cards";
  if (by === "category") return entry.categories[0] ?? autoCategory(card);
  if (!card) return "Loading";
  if (by === "type") return primaryType(card);
  if (by === "mana") return isLand(card) ? "Lands" : `Mana value ${card.cmc}`;
  if (by === "color") return colorGroup(card);
  if (by === "role") return rolesOf(card)[0] ?? (isLand(card) ? "Land" : "No role");
  return card.rarity[0].toUpperCase() + card.rarity.slice(1);
}

const at = (list: readonly string[], value: string) => { const index = list.indexOf(value); return index < 0 ? list.length : index; };
function groupRank(name: string, by: GroupBy, own: readonly CategoryDef[]): number {
  if (name === "Loading") return 1000;
  if (by === "category") {
    const place = own.findIndex((category) => sameName(category.name, name));
    if (place >= 0) return place;
    return name === "Land" ? 900 : 500;
  }
  if (name === "Lands" || name === "Land") return 900;
  if (by === "type") return at(PRIMARY_TYPES, name);
  if (by === "mana") return Number(name.split(" ").at(-1));
  if (by === "color") return at(COLOR_ORDER, name);
  if (by === "role") return at(ROLES, name);
  if (by === "rarity") return at(RARITY_ORDER, name);
  return 0;
}

export function sortItems(items: readonly Item[], by: SortBy, down: boolean, currency: Settings["currency"]): Item[] {
  const value = ({ entry, card }: Item): number | string => {
    switch (by) {
      case "name": return entry.name;
      case "qty": return entry.qty;
      case "category": return entry.categories[0] ?? "\uffff";
      case "price": return entryPrice(entry, card, currency) ?? -1;
      case "mana": return card ? (isLand(card) ? 99 : card.cmc) : 100;
      case "color": return card ? at(COLOR_ORDER, colorGroup(card)) : 100;
      case "type": return card ? at(PRIMARY_TYPES, primaryType(card)) : 100;
      case "rarity": return card ? at(RARITIES, card.rarity) : 100;
      case "set": return card ? card.set : "\uffff";
    }
  };
  const keyed = items.map((item) => ({ item, key: value(item) }));
  keyed.sort((a, b) => {
    const order = typeof a.key === "number" ? a.key - (b.key as number) : a.key.localeCompare(b.key as string);
    return (down ? -order : order) || a.item.entry.name.localeCompare(b.item.entry.name);
  });
  return keyed.map(({ item }) => item);
}

/** The cards of one board in display order: own categories as the player ordered them, then the rest. Empty categories are kept so they can be filled. */
export function groupBoard(deck: Deck, board: Board, lookup: CardLookup, options: { group: GroupBy; sort: SortBy; down: boolean; currency: Settings["currency"]; only?: ReadonlySet<string> | null }): Group[] {
  const { group: by, sort, down, currency, only } = options;
  const items = deck.entries.filter((entry) => entry.board === board && (!only || only.has(entry.id))).map((entry): Item => ({ entry, card: lookup(entry) }));
  if (board === "commander") return items.length ? [{ name: "Commander", board, items: sortItems(items, "name", false, currency), count: sum(items) }] : [];
  const groups = new Map<string, { name: string; items: Item[]; category?: CategoryDef }>();
  if (by === "category" && board === "main" && !only) for (const category of deck.categories) groups.set(category.name.toLowerCase(), { name: category.name, items: [], category });
  for (const item of items) {
    const name = groupName(item, by);
    const key = name.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name, items: [], category: by === "category" ? deck.categories.find((category) => sameName(category.name, name)) : undefined });
    groups.get(key)!.items.push(item);
  }
  return [...groups.values()]
    .map((group): Group => ({
      ...group,
      board,
      items: sortItems(group.items, sort, down, currency),
      count: sum(group.items),
      ...(group.category && { tagged: sum(items.filter(({ entry }) => entry.categories.some((name) => sameName(name, group.name)))) }),
    }))
    .sort((a, b) => groupRank(a.name, by, deck.categories) - groupRank(b.name, by, deck.categories) || a.name.localeCompare(b.name));
}

/** Spreads groups over columns, always continuing the shortest one. */
export function layoutColumns(groups: readonly Group[], columns: number, height: (group: Group) => number): Group[][] {
  const result = Array.from({ length: columns }, () => ({ groups: [] as Group[], height: 0 }));
  for (const group of groups) {
    const target = result.reduce((best, column) => (column.height < best.height - 1 ? column : best));
    target.groups.push(group);
    target.height += height(group);
  }
  return result.map((column) => column.groups);
}
