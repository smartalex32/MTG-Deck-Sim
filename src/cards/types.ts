// Shared card contract. One CardData = one Scryfall printing.
export type Color = "W" | "U" | "B" | "R" | "G";
export type ManaKind = Color | "C";
export const COLORS: readonly Color[] = ["W", "U", "B", "R", "G"];
export const COLOR_NAMES = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colorless" } as const;

export type Legality = "legal" | "not_legal" | "banned" | "restricted";
export type Rarity = "common" | "uncommon" | "rare" | "mythic" | "special" | "bonus";

export interface CardFace {
  readonly name: string;
  readonly manaCost: string; // "{2}{G}"; "" when none
  readonly typeLine: string;
  readonly oracleText: string;
  readonly power?: string;
  readonly toughness?: string;
  readonly loyalty?: string;
  readonly defense?: string;
  readonly colors?: readonly Color[];
  /** Full card image (~488px wide). Empty string when no image exists. */
  readonly image: string;
  /** Small full-card image (~146px wide). */
  readonly imageSmall: string;
  /** Artwork-only crop. */
  readonly art: string;
}

/** Tokens and other game pieces this card can make. */
export interface RelatedToken {
  readonly id: string; // Scryfall id of the token printing
  readonly name: string;
  readonly typeLine: string;
}

export interface CardPrices {
  readonly usd: number | null;
  readonly usdFoil: number | null;
  readonly eur: number | null;
}

export interface CardData {
  readonly id: string; // Scryfall printing id
  readonly oracleId: string;
  readonly name: string; // full name, "Front // Back" for multi-face cards
  readonly layout: string;
  /** Always at least one. Cards with two images (transform, modal_dfc...) have two faces with images. */
  readonly faces: readonly CardFace[];
  readonly cmc: number;
  readonly colors: readonly Color[];
  readonly colorIdentity: readonly Color[];
  readonly producedMana: readonly ManaKind[];
  readonly keywords: readonly string[];
  readonly legalities: Readonly<Record<string, Legality>>;
  readonly set: string; // lowercase code
  readonly setName: string;
  readonly collectorNumber: string;
  readonly releasedAt: string;
  readonly rarity: Rarity;
  readonly artist: string;
  readonly finishes: readonly string[]; // "nonfoil" | "foil" | "etched"
  readonly prices: CardPrices;
  readonly gameChanger: boolean;
  readonly edhrecRank: number | null;
  readonly tokens: readonly RelatedToken[];
}
