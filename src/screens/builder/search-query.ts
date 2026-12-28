import type { Color, Rarity } from "../../cards/types.ts";
import type { SearchOrder } from "../../cards/scryfall.ts";
import type { FormatId } from "../../deck/types.ts";

export interface Filters {
  readonly text: string;
  /** Only cards this deck may play: legal in the format and inside the commander's colors. */
  readonly fits: boolean;
  readonly colors: readonly (Color | "C")[];
  readonly types: readonly string[];
  readonly manaValues: readonly number[];
  readonly rarities: readonly Rarity[];
  readonly role: string;
  readonly keyword: string;
  readonly rules: string;
  readonly set: string;
  readonly maxPrice: string;
}
export const NO_FILTERS: Filters = { text: "", fits: true, colors: [], types: [], manaValues: [], rarities: [], role: "", keyword: "", rules: "", set: "", maxPrice: "" };

export const CARD_TYPES = ["Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker", "Land", "Legendary"] as const;
export const ROLE_TAGS = {
  Ramp: "ramp", "Card draw": "draw", Removal: "removal", "Board wipe": "board-wipe", Counterspell: "counterspell", Tutor: "tutor", Recursion: "recursion",
  "Token maker": "repeatable-token-generator", Protection: "protection", "Sacrifice outlet": "sacrifice-outlet", Burn: "burn", Lifegain: "lifegain", "Graveyard hate": "graveyard-hate",
} as const;
export const ORDERS: Readonly<Record<string, { label: string; order: SearchOrder; dir: "auto" | "asc" | "desc" }>> = {
  popular: { label: "Most played", order: "edhrec", dir: "auto" },
  name: { label: "Name", order: "name", dir: "auto" },
  mana: { label: "Mana value", order: "cmc", dir: "asc" },
  cheap: { label: "Price, low first", order: "usd", dir: "asc" },
  dear: { label: "Price, high first", order: "usd", dir: "desc" },
  rarity: { label: "Rarity", order: "rarity", dir: "auto" },
  color: { label: "Color", order: "color", dir: "auto" },
  newest: { label: "Newest", order: "released", dir: "desc" },
};

const quote = (value: string) => `"${value.trim().replaceAll('"', "")}"`;
const any = (parts: readonly string[]) => (parts.length > 1 ? `(${parts.join(" or ")})` : parts[0] ?? "");

export const countFilters = (filters: Filters) =>
  [filters.colors.length, filters.types.length, filters.manaValues.length, filters.rarities.length, filters.role, filters.keyword.trim(), filters.rules.trim(), filters.set.trim(), filters.maxPrice].filter(Boolean).length;

/** Scryfall query for the panel. `identity` is null while the deck has no commander. */
export function buildQuery(filters: Filters, context: { format: FormatId; identity: readonly Color[] | null; pickCommander: boolean; currency: "usd" | "eur" }): string {
  const { colors } = filters;
  const plain = colors.filter((color) => color !== "C");
  const colorPart = !colors.length ? "" : !plain.length ? "c:c" : `c<=${plain.join("").toLowerCase()}${colors.includes("C") ? "" : " -c:c"}`;
  // An "or" or an open quote typed by the player must not swallow the filters.
  const text = filters.text.trim() + (filters.text.split('"').length % 2 ? "" : '"');
  const parts = [
    text && (/\bor\b/i.test(text) ? `(${text})` : text),
    context.pickCommander && "is:commander",
    filters.fits && context.format !== "casual" && `f:${context.format}`,
    filters.fits && context.identity && `id<=${context.identity.join("").toLowerCase() || "c"}`,
    colorPart,
    any(filters.types.map((type) => `t:${type.toLowerCase()}`)),
    any(filters.manaValues.map((value) => (value === 7 ? "mv>=7" : `mv=${value}`))),
    any(filters.rarities.map((rarity) => `r:${rarity}`)),
    filters.role && `otag:${ROLE_TAGS[filters.role as keyof typeof ROLE_TAGS]}`,
    filters.keyword.trim() && `kw:${quote(filters.keyword)}`,
    filters.rules.trim() && `o:${quote(filters.rules)}`,
    filters.set.trim() && `set:${quote(filters.set)}`,
    Number(filters.maxPrice) > 0 && `${context.currency}<=${Number(filters.maxPrice)}`,
    "game:paper",
  ];
  return parts.filter(Boolean).join(" ");
}

/** What to change in a search Scryfall could not read. */
export function searchFix(text: string): string {
  const count = (bracket: string) => text.replace(/"[^"]*"?/g, "").split(bracket).length - 1; // Quoted ones are plain text.
  const extra = count("(") - count(")");
  if (extra > 0) return "A bracket is still open. Add ) where the group ends, like (t:elf or t:goblin).";
  if (extra < 0) return "There is a ) too many. Remove it, or add ( where the group starts.";
  return "Try a plain card name, or a search like t:elf, o:draw or mv<=3.";
}
