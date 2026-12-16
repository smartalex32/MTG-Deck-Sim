export type ManaColor = "W" | "U" | "B" | "R" | "G";

export type CommanderLegality = "legal" | "banned" | "not_legal";

export type ImageAvailability = "available" | "missing";

export type CardLayout = "normal" | "modal_dfc" | "transform" | "reversible_card" | "split";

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
