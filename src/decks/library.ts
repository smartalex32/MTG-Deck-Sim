import type { CardCatalog, CardRecord, ManaColor } from "./catalog.ts";
import {
  evaluateDeckReadiness,
  type DeckCardCopy,
  type DeckDraft,
  type DeckDraftCard,
} from "./import.ts";

/* Draft creation */

function deepCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Independent copy of a draft: new id/name, no shared references with the source. */
export function duplicateDraft(
  source: DeckDraft,
  options: { readonly id: string; readonly now?: string; readonly name?: string },
): DeckDraft {
  return {
    ...deepCopy(source),
    id: options.id,
    name: options.name ?? `${source.name} (copy)`,
    updatedAt: options.now ?? new Date().toISOString(),
  };
}

export function createBlankDraft(options: {
  readonly id: string;
  readonly name?: string;
  readonly now?: string;
  readonly role?: DeckDraft["role"];
}): DeckDraft {
  return {
    id: options.id,
    name: options.name?.trim() || "Untitled Commander Draft",
    role: options.role ?? "account",
    updatedAt: options.now ?? new Date().toISOString(),
    cards: [],
    unresolvedEntries: [],
  };
}

function maxCopySeq(cards: readonly DeckDraftCard[]): number {
  let max = 0;
  for (const card of cards)
    for (const copy of card.copies) {
      const match = /^copy-(\d+)$/.exec(copy.copyId);
      if (match) max = Math.max(max, Number(match[1]));
    }
  return max;
}

/** Adds one catalog card to the mainboard (or increments it) using the catalog default printing. */
export function addCardToDraft(
  draft: DeckDraft,
  gameplayId: string,
  catalog: CardCatalog,
  now = new Date().toISOString(),
): DeckDraft {
  const record = catalog.getByGameplayId(gameplayId);
  if (!record) throw new Error(`Unknown card "${gameplayId}".`);
  const seq = maxCopySeq(draft.cards) + 1;
  const copy: DeckCardCopy = { copyId: `copy-${seq}`, printingId: catalog.getDefaultPrinting(gameplayId).printingId };
  const existing = draft.cards.find((card) => card.gameplayId === gameplayId && !card.commander && card.section === "mainboard");
  const cards = existing
    ? draft.cards.map((card) => (card === existing ? { ...card, copies: [...card.copies, copy] } : card))
    : [...draft.cards, { gameplayId, name: record.name, commander: false, section: "mainboard" as const, copies: [copy] }];
  return { ...draft, updatedAt: now, cards };
}

/* Printing quantity-sum assignment */

export interface PrintingAssignment {
  readonly assigned: number;
  readonly quantity: number;
  readonly valid: boolean;
}

export function printingAssignment(card: DeckDraftCard, counts: Readonly<Record<string, number>>): PrintingAssignment {
  const assigned = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return { assigned, quantity: card.copies.length, valid: assigned === card.copies.length };
}

export function printingCounts(card: DeckDraftCard): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const copy of card.copies) counts[copy.printingId] = (counts[copy.printingId] ?? 0) + 1;
  return counts;
}

/**
 * Applies per-printing counts to a card's copies. Counts must sum to the card quantity;
 * copy ids and gameplay identity are unchanged. Guests cannot change printings.
 */
export function setDraftPrintingCounts(
  draft: DeckDraft,
  gameplayId: string,
  counts: Readonly<Record<string, number>>,
  catalog: CardCatalog,
  now = new Date().toISOString(),
): DeckDraft {
  if (draft.role === "guest") {
    throw new Error("Guests always play with default card art and cannot change Card printings.");
  }
  const record = catalog.getByGameplayId(gameplayId);
  if (!record) throw new Error(`Unknown card "${gameplayId}".`);
  const card = draft.cards.find((item) => item.gameplayId === gameplayId);
  if (!card) throw new Error(`Card "${gameplayId}" was not found in the Deck draft.`);
  for (const [printingId, count] of Object.entries(counts)) {
    if (!record.printings.some((printing) => printing.printingId === printingId)) {
      throw new Error(`Printing "${printingId}" is not available for "${record.name}".`);
    }
    if (!Number.isSafeInteger(count) || count < 0) throw new Error("Printing counts must be whole numbers.");
  }
  const { assigned, quantity, valid } = printingAssignment(card, counts);
  if (!valid) throw new Error(`Assigned ${assigned}/${quantity}: printing counts must sum to the card quantity.`);
  const sequence = Object.entries(counts).flatMap(([printingId, count]) => Array<string>(count).fill(printingId));
  return {
    ...draft,
    updatedAt: now,
    cards: draft.cards.map((item) =>
      item === card ? { ...item, copies: item.copies.map((copy, index) => ({ ...copy, printingId: sequence[index]! })) } : item,
    ),
  };
}

/* Library listing */

export type LibraryFilter = "all" | "drafts" | "ready" | "house-rule";

export interface LibraryEntry {
  readonly id: string;
  readonly name: string;
  readonly ready: boolean;
  readonly houseRule: boolean;
  readonly unresolvedCount: number;
  readonly totalCards: number;
  readonly commanderNames: readonly string[];
  readonly commanderArtKeys: readonly (string | null)[];
}

export function buildLibraryEntry(draft: DeckDraft, catalog: CardCatalog): LibraryEntry {
  const readiness = evaluateDeckReadiness(draft, catalog);
  const commanders = draft.cards.filter((card) => card.commander);
  return {
    id: draft.id,
    name: draft.name,
    ready: readiness.ready,
    houseRule: readiness.isHouseRuleDeck,
    unresolvedCount: draft.unresolvedEntries.length,
    totalCards: draft.cards.filter((c) => c.commander || c.section === "mainboard").reduce((sum, c) => sum + c.copies.length, 0),
    commanderNames: commanders.map((card) => card.name),
    commanderArtKeys: commanders.map((card) => {
      const record = catalog.getByGameplayId(card.gameplayId);
      if (!record) return null;
      // Library thumbnails always use the default printing (Guest-safe, deterministic).
      return catalog.getDefaultPrinting(card.gameplayId).artKey;
    }),
  };
}

export function filterLibrary(entries: readonly LibraryEntry[], filter: LibraryFilter): readonly LibraryEntry[] {
  switch (filter) {
    case "drafts":
      return entries.filter((entry) => !entry.ready);
    case "ready":
      return entries.filter((entry) => entry.ready);
    case "house-rule":
      return entries.filter((entry) => entry.houseRule);
    default:
      return entries;
  }
}

export function libraryFilterCounts(entries: readonly LibraryEntry[]): Record<LibraryFilter, number> {
  return {
    all: entries.length,
    drafts: filterLibrary(entries, "drafts").length,
    ready: filterLibrary(entries, "ready").length,
    "house-rule": filterLibrary(entries, "house-rule").length,
  };
}

/* Builder helpers */

export function combinedColorIdentity(draft: DeckDraft, catalog: CardCatalog): readonly ManaColor[] {
  const order: ManaColor[] = ["W", "U", "B", "R", "G"];
  const colors = new Set<ManaColor>();
  for (const card of draft.cards) {
    if (!card.commander) continue;
    for (const color of catalog.getByGameplayId(card.gameplayId)?.colorIdentity ?? []) colors.add(color);
  }
  return order.filter((color) => colors.has(color));
}

export function deckCardTotal(draft: DeckDraft): number {
  return draft.cards.filter((c) => c.commander || c.section === "mainboard").reduce((sum, c) => sum + c.copies.length, 0);
}

export type TypeFilter = "all" | "creatures" | "ramp" | "interaction" | "lands";

const rampNames = /sol ring|signet|talisman|cultivate|rampant growth|kodama|farseek|mana (?:vault|crypt)|worn powerstone|thought vessel|llanowar|birds of paradise/i;
const interactionNames = /swords|counterspell|path to exile|swan song|negate|doom blade|cyclonic|beast within|chaos warp|wrath/i;

export function classifyCard(record: CardRecord | undefined): Exclude<TypeFilter, "all"> | "other" {
  if (!record) return "other";
  const type = record.typeLine.toLowerCase();
  if (type.includes("land")) return "lands";
  if (rampNames.test(record.name)) return "ramp";
  if (type.includes("creature")) return "creatures";
  if (interactionNames.test(record.name) || type.includes("instant")) return "interaction";
  return "other";
}

export function matchesTypeFilter(card: DeckDraftCard, filter: TypeFilter, catalog: CardCatalog): boolean {
  return filter === "all" || classifyCard(catalog.getByGameplayId(card.gameplayId)) === filter;
}

/** Default art key for a card regardless of stored copy printing (Guest enforcement). */
export function effectiveArtKey(role: DeckDraft["role"], card: DeckDraftCard, catalog: CardCatalog): string | null {
  const record = catalog.getByGameplayId(card.gameplayId);
  if (!record) return null;
  const printingId = role === "guest" ? record.defaultPrintingId : (card.copies[0]?.printingId ?? record.defaultPrintingId);
  const printing = record.printings.find((p) => p.printingId === printingId) ?? catalog.getDefaultPrinting(card.gameplayId);
  return printing.imageAvailability === "available" ? printing.artKey : null;
}
