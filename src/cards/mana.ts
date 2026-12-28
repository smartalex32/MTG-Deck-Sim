import { COLORS, type Color, type ManaKind } from "./types.ts";

const symbolsOf = (cost: string) => [...cost.toUpperCase().matchAll(/\{([^}]+)\}/g)].map((match) => match[1]!.split("/"));

/** Colors that can pay for a part of the cost. Joined costs ("{1}{R} // {1}{U}") count as one. */
export function colorsOf(cost: string): Color[] {
  const found = new Set(symbolsOf(cost).flat());
  return COLORS.filter((color) => found.has(color));
}

/** Colored (and strictly colorless) symbols per color. A hybrid symbol counts for each of its colors. */
export function pips(cost: string): Record<ManaKind, number> {
  const count: Record<ManaKind, number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  for (const parts of symbolsOf(cost)) {
    const colors = COLORS.filter((color) => parts.includes(color));
    for (const color of colors) count[color] += 1;
    if (!colors.length && parts.includes("C")) count.C += 1;
  }
  return count;
}
