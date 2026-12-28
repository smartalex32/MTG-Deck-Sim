import { COLORS, type Color, type ManaKind } from "./types.ts";

export interface ManaSymbol {
  /** As printed, without braces: "2", "G", "W/U", "2/W", "G/P", "X", "C", "S". */
  readonly text: string;
  readonly kind: "generic" | "variable" | "colored" | "colorless" | "snow";
  /** Colors that can pay for it. Two or more = hybrid. */
  readonly colors: readonly Color[];
  readonly phyrexian: boolean;
  readonly value: number;
}

/** "{2}{G/W}{X}" to symbols. Joined costs ("{1}{R} // {1}{U}") are read in order. */
export function parseManaCost(cost: string): ManaSymbol[] {
  return [...cost.matchAll(/\{([^}]+)\}/g)].map((match) => {
    const text = match[1]!.toUpperCase();
    const parts = text.split("/");
    const colors = COLORS.filter((color) => parts.includes(color));
    const number = Number(parts[0]);
    const kind = colors.length ? "colored" : /^[XYZ]$/.test(text) ? "variable" : parts.includes("C") ? "colorless" : text === "S" ? "snow" : "generic";
    return { text, kind, colors, phyrexian: parts.includes("P"), value: kind === "variable" ? 0 : Number.isFinite(number) ? number : 1 };
  });
}

export function colorsOf(cost: string): Color[] {
  const found = new Set(parseManaCost(cost).flatMap((symbol) => symbol.colors));
  return COLORS.filter((color) => found.has(color));
}

/** Colored (and strictly colorless) symbols per color. A hybrid symbol counts for each of its colors. */
export function pips(cost: string): Record<ManaKind, number> {
  const count: Record<ManaKind, number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  for (const symbol of parseManaCost(cost)) {
    for (const color of symbol.colors) count[color] += 1;
    if (symbol.kind === "colorless") count.C += 1;
  }
  return count;
}
