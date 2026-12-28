// Three-way merge of a deck: two sets of edits that started from the same version.
import type { Deck } from "./types.ts";
import { isObject } from "./json.ts";
import { mergeSame } from "./model.ts";

/** Compares by content. Decks read from storage list their fields in another order. */
const text = (value: unknown) => JSON.stringify(value, (_, item: unknown) => (isObject(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item));
const same = (a: unknown, b: unknown) => text(a) === text(b);

/** Each field keeps the side that changed it; `mine` wins when both did. */
function mergeFields<T extends object>(base: T | undefined, mine: T, theirs: T): T {
  const pick = (key: string) => {
    const [was, a, b] = [base, mine, theirs].map((side) => (side as Record<string, unknown> | undefined)?.[key]);
    return same(a, was) ? b : a;
  };
  const keys = new Set([...Object.keys(theirs), ...Object.keys(mine)]);
  return Object.fromEntries([...keys].map((key) => [key, pick(key)] as const).filter(([, value]) => value !== undefined)) as T;
}

/** An item removed on one side stays removed, unless the other side changed it. */
function mergeList<T extends object>(base: readonly T[], mine: readonly T[], theirs: readonly T[], id: (item: T) => string): T[] {
  const [was, a, b] = [base, mine, theirs].map((list) => new Map(list.map((item) => [id(item), item])));
  const order = same(base.map(id), theirs.map(id)) ? [...mine, ...theirs] : [...theirs, ...mine];
  return [...new Set(order.map(id))].flatMap((key) => {
    const [old, left, right] = [was!.get(key), a!.get(key), b!.get(key)];
    if (left && right) return [mergeFields(old, left, right)];
    const only = (left ?? right)!;
    return old && same(old, only) ? [] : [only];
  });
}

/** Applies the edits that led from `base` to `mine` on top of `theirs`. Without a base, both sides are kept. */
export function mergeDecks(base: Deck | undefined, mine: Deck, theirs: Deck): Deck {
  return mergeSame({
    ...mergeFields(base, mine, theirs),
    entries: mergeList(base?.entries ?? [], mine.entries, theirs.entries, (entry) => entry.id),
    unresolved: mergeList(base?.unresolved ?? [], mine.unresolved, theirs.unresolved, (line) => line.id),
    categories: mergeList(base?.categories ?? [], mine.categories, theirs.categories, (category) => category.name.toLowerCase()),
  });
}
