import type { CardRef } from "./scryfall.ts";
import type { CardData } from "./types.ts";

/** Not a card a deck can hold, though Scryfall also finds these by name ("Knight", "Treasure"). */
export const isExtra = (card: Pick<CardData, "layout">) => /^(token|double_faced_token|emblem|art_series)$/.test(card.layout);

export const isPrinting = (ref: CardRef, card: CardData) =>
  !ref.set || (card.set === ref.set.toLowerCase() && (!ref.collectorNumber || card.collectorNumber.toLowerCase() === ref.collectorNumber.toLowerCase()));

/** Comparable form of a card name: ignores case, accents, spacing and curly quotes. */
export function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/æ/gi, "ae")
    .replace(/\s*\/+\s*/g, " // ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Letters to add, drop, change or swap with their neighbour. */
function editDistance(a: string, b: string): number {
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2]! + 1 : Infinity;
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), swapped));
    }
    before = row;
    row = next;
  }
  return row[b.length]!;
}

const letters = (value: string) => nameKey(value).replace(/[^\p{L}\p{N} ]/gu, "").replace(/ +/g, " ").trim();

/** Whether `typed` is plausibly a slip or a shortened form of `name`: a few letters off, or made of pieces of its words in order. */
export function isCloseName(typed: string, name: string): boolean {
  const [a, b] = [letters(typed), letters(name)];
  return a !== "" && (editDistance(a, b) <= Math.max(1, Math.floor(a.length / 4)) || isShortened(a, b));
}

function isShortened(typed: string, name: string): boolean {
  const target = name.split(" ");
  let from = 0;
  return typed.split(" ").every((word) => (from = target.findIndex((other, i) => i >= from && other.startsWith(word)) + 1) > 0);
}

/** The names most like what was typed, best first. Empty when none comes near. */
export function closestNames(typed: string, names: readonly string[], limit = 5): string[] {
  const wanted = letters(typed);
  if (!wanted) return [];
  const words = wanted.split(" ").length;
  const most = Math.max(1.5, Math.floor(wanted.length / 3) + 1);
  const distance = (name: string) => {
    if (isShortened(wanted, name)) return ` ${name} `.includes(` ${wanted} `) ? 1 : 1.5;
    // "Atraxa Preators" is close to the start of a longer name.
    const start = name.split(" ").slice(0, words).join(" ");
    const near = (other: string, extra: number) => (Math.abs(other.length - wanted.length) + extra > most ? Infinity : editDistance(wanted, other) + extra);
    return Math.min(near(name, 0), start === name ? Infinity : near(start, 1));
  };
  const near = names
    .map((name) => ({ name, off: Math.min(...[name, ...name.split(" // ")].map((face) => distance(letters(face)))) }))
    .filter(({ off }) => off <= most)
    .sort((a, b) => a.off - b.off || a.name.length - b.name.length);
  // Once one is nearly right, the far ones are only noise.
  return [...new Set(near.filter(({ off }) => off <= near[0]!.off + 1).map(({ name }) => collapseName(name)))].slice(0, limit);
}

/** "Sol Ring // Sol Ring" (reversible prints) is just "Sol Ring". */
export function collapseName(name: string): string {
  return [...new Set(name.split(" // "))].join(" // ");
}
