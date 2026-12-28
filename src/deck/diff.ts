import type { Board, Deck, DeckEntry } from "./types.ts";

export interface DiffLine {
  readonly name: string;
  readonly board: Board;
  readonly qty: number;
}
export interface DiffChange {
  readonly name: string;
  readonly board: Board;
  /** What changed, e.g. "1 to 4", "moved from main", "printing". */
  readonly what: string;
}
export interface DeckDiff {
  readonly added: readonly DiffLine[];
  readonly removed: readonly DiffLine[];
  readonly changed: readonly DiffChange[];
}

interface Group extends DiffLine {
  readonly oracleId: string;
  readonly look: string;
  readonly categories: string;
}

function group(entries: readonly DeckEntry[]): Map<string, Group> {
  const groups = new Map<string, Group>();
  for (const entry of entries) {
    const key = `${entry.oracleId}|${entry.board}`;
    const old = groups.get(key);
    groups.set(key, {
      name: entry.name,
      oracleId: entry.oracleId,
      board: entry.board,
      qty: (old?.qty ?? 0) + entry.qty,
      look: `${old?.look ?? ""}${entry.printingId}${entry.foil ? "*" : ""}x${entry.qty};`,
      categories: `${old?.categories ?? ""}${entry.categories.join(",")};`,
    });
  }
  return groups;
}

/** What it took to get from deck `a` to deck `b`. */
export function diff(a: Pick<Deck, "entries">, b: Pick<Deck, "entries">): DeckDiff {
  const before = group(a.entries);
  const after = group(b.entries);
  const removed = [...before].filter(([key]) => !after.has(key)).map(([, item]) => item);
  const added: Group[] = [];
  const changed: DiffChange[] = [];
  for (const [key, item] of after) {
    const old = before.get(key);
    if (!old) {
      const source = removed.findIndex((other) => other.oracleId === item.oracleId && other.qty === item.qty);
      if (source < 0) added.push(item);
      else changed.push({ name: item.name, board: item.board, what: `moved from ${removed.splice(source, 1)[0]!.board}` });
    } else if (old.qty !== item.qty) changed.push({ name: item.name, board: item.board, what: `${old.qty} to ${item.qty}` });
    else if (old.look !== item.look) changed.push({ name: item.name, board: item.board, what: "printing" });
    else if (old.categories !== item.categories) changed.push({ name: item.name, board: item.board, what: "categories" });
  }
  const line = ({ name, board, qty }: Group): DiffLine => ({ name, board, qty });
  return { added: added.map(line), removed: removed.map(line), changed };
}
