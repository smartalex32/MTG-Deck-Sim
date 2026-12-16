export type ManaColor = "W" | "U" | "B" | "R" | "G";

export type CommanderLegality = "legal" | "banned" | "not_legal";

export type ImageAvailability = "available" | "missing";

export type CardLayout = "normal" | "modal_dfc" | "transform" | "reversible_card" | "split";

export type RoleTag = "Ramp" | "Card draw" | "Interaction" | "Tutor" | "Win con";

export const ROLE_TAGS: readonly RoleTag[] = ["Ramp", "Card draw", "Interaction", "Tutor", "Win con"];

/** Gameplay-level mana metadata, independent of Card printing. Absent = Unknown. */
export interface CardManaRecord {
  readonly manaValue: number;
  /** Mana-cost symbols, e.g. ["2", "G", "G"] or ["X", "U"]. Empty for lands/free spells. */
  readonly manaSymbols: readonly string[];
  /** Colors this card can produce as a mana source (empty = none/colorless only). */
  readonly producedColors: readonly ManaColor[];
}

export interface CardPrintingRecord {
  readonly printingId: string;
  readonly setCode: string;
  readonly collectorNumber: string;
  readonly label: string;
  readonly artist: string | null;
  readonly artKey: string | null;
  readonly imageAvailability: ImageAvailability;
}

export interface CardRecord {
  readonly gameplayId: string;
  readonly rootOracleId: string | null;
  readonly faceOracleIds?: readonly string[];
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly layout: CardLayout;
  readonly typeLine: string;
  readonly colorIdentity: readonly ManaColor[];
  readonly isBasicLand: boolean;
  readonly allowAnyQuantity: boolean;
  readonly canBeCommander: boolean;
  readonly commanderLegality: CommanderLegality;
  /** Gameplay-level mana data; undefined when the fixture lacks it (tracked as Unknown). */
  readonly mana?: CardManaRecord;
  /** Curated role tags; undefined when not curated (tracked as Unknown), [] when curated with no role. */
  readonly roles?: readonly RoleTag[];
  readonly defaultPrintingId: string;
  readonly printings: readonly CardPrintingRecord[];
}

export interface PrintingHint {
  readonly setCode?: string;
  readonly collectorNumber?: string;
  readonly printingId?: string;
}

export type CardLookupResult =
  | { readonly status: "exact"; readonly card: CardRecord }
  | { readonly status: "ambiguous"; readonly candidates: readonly CardRecord[] }
  | { readonly status: "unknown" };

/** Port isolating Commander deck import/draft logic from external card providers. */
export interface CardCatalog {
  lookupByName(query: string): CardLookupResult;
  search(query: string, limit?: number): readonly CardRecord[];
  getByGameplayId(gameplayId: string): CardRecord | undefined;
  getDefaultPrinting(gameplayId: string): CardPrintingRecord;
  resolvePrinting(gameplayId: string, hint?: PrintingHint): CardPrintingRecord;
}

/** Normalizes card names across apostrophe variants and extra spacing. */
export function normalizeCardName(value: string): string {
  return value
    .replace(/[’‘`]/g, "'")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}
