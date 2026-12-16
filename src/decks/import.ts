import type { CardCatalog, CardRecord, ManaColor, PrintingHint } from "./catalog.ts";

export type ImportRole = "account" | "guest";

export type DeckSection = "commander" | "mainboard" | "sideboard" | "maybeboard";

export type ImportLineStatus = "resolved" | "ambiguous" | "unknown" | "invalid";

export interface ImportReviewEntry {
  readonly entryId: string;
  readonly lineNumber: number;
  readonly rawLine: string;
  readonly section: DeckSection;
  readonly quantity: number | null;
  readonly cardQuery: string;
  readonly commander: boolean;
  readonly printingHint?: PrintingHint;
  readonly status: ImportLineStatus;
  readonly gameplayId: string | null;
  readonly resolvedName: string | null;
  readonly printingIds: readonly string[];
  readonly candidates: readonly CardRecord[];
  readonly reason: string | null;
  readonly removed: boolean;
}

export interface ImportPreview {
  readonly role: ImportRole;
  readonly entries: readonly ImportReviewEntry[];
}

export interface DeckCardCopy {
  readonly copyId: string;
  readonly printingId: string;
}

export interface DeckDraftCard {
  readonly gameplayId: string;
  readonly name: string;
  readonly commander: boolean;
  readonly section: DeckSection;
  readonly copies: readonly DeckCardCopy[];
}

export type ImportRepairResolution =
  | {
      readonly action: "resolve";
      readonly gameplayId: string;
      readonly quantity?: number;
      readonly commander?: boolean;
    }
  | {
      readonly action: "update";
      readonly quantity?: number;
      readonly commander?: boolean;
    }
  | { readonly action: "remove" }
  | { readonly action: "restore" };

export type ConstructionWarningCode =
  | "missing_commander"
  | "deck_size"
  | "singleton_duplicate"
  | "color_identity"
  | "format_legality";

export interface ConstructionWarning {
  readonly code: ConstructionWarningCode;
  readonly message: string;
  readonly gameplayId?: string;
}

export type ReadinessBlocker =
  | {
      readonly code: "unresolved_entry";
      readonly entryId: string;
      readonly lineNumber: number;
      readonly rawLine: string;
      readonly status: Exclude<ImportLineStatus, "resolved">;
      readonly message: string;
    }
  | {
      readonly code: "missing_catalog_card";
      readonly gameplayId: string;
      readonly name: string;
      readonly message: string;
    }
  | {
      readonly code: "empty_deck";
      readonly message: string;
    };

export interface DeckReadiness {
  readonly ready: boolean;
  readonly blockers: readonly ReadinessBlocker[];
  readonly warnings: readonly ConstructionWarning[];
  readonly isHouseRuleDeck: boolean;
}

export interface DeckDraft {
  readonly id: string;
  readonly name: string;
  readonly role: ImportRole;
  readonly updatedAt: string;
  readonly cards: readonly DeckDraftCard[];
  readonly unresolvedEntries: readonly ImportReviewEntry[];
}

export interface GameDeckCopyCard {
  readonly gameplayId: string;
  readonly name: string;
  readonly commander: boolean;
  readonly section: DeckSection;
  readonly copies: readonly DeckCardCopy[];
}

export interface GameDeckCopy {
  readonly copyId: string;
  readonly sourceDraftId: string;
  readonly sourceDraftName: string;
  readonly capturedAt: string;
  readonly role: ImportRole;
  readonly commanders: readonly GameDeckCopyCard[];
  readonly cards: readonly GameDeckCopyCard[];
  readonly totalCards: number;
  readonly warnings: readonly ConstructionWarning[];
  readonly isHouseRuleDeck: boolean;
}

const sectionAliases: ReadonlyArray<readonly [RegExp, DeckSection]> = [
  [/^(?:commanders?|commander\s+zone)$/i, "commander"],
  [/^(?:deck|main|mainboard|maindeck|main\s+deck)$/i, "mainboard"],
  [/^sideboard$/i, "sideboard"],
  [/^(?:maybeboard|considering)$/i, "maybeboard"],
];

function parseSectionHeader(line: string): DeckSection | null {
  const cleaned = line
    .trim()
    .replace(/^\/\/\s*/, "")
    .replace(/^#\s*/, "")
    .replace(/^\[([^\]]+)\]$/, "$1")
    .replace(/:$/, "")
    .trim();
  if (!cleaned) return null;
  for (const [pattern, section] of sectionAliases) {
    if (pattern.test(cleaned)) return section;
  }
  return null;
}

function isCommentLine(line: string): boolean {
  return line.startsWith("//") || line.startsWith("#");
}

let generatedIdCounter = 0;

function nextGeneratedId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `${prefix}-${uuid}`;
  generatedIdCounter += 1;
  return `${prefix}-${Date.now()}-${generatedIdCounter}`;
}

function stripTrailingMarkers(text: string): {
  readonly body: string;
  readonly commanderTag: boolean;
} {
  let body = text.trim().replace(/[ \t]+/g, " ");
  let commanderTag = false;

  while (true) {
    const before = body;
    body = body.replace(/\s+\*(?:CMDR|Commander)\*\s*$/i, () => {
      commanderTag = true;
      return "";
    });
    body = body.replace(/\s+#Commander\b\s*$/i, () => {
      commanderTag = true;
      return "";
    });
    body = body.replace(/\s+\*(?:F|E|Foil|Etched)\*\s*$/i, "");
    body = body.replace(/\s+\^[^^]+\^\s*$/, "");
    body = body.replace(/\s+\[([^\]]+)\]\s*$/, (_match, inner: string) => {
      if (/^commander(?:\{[^}]*\})?$/i.test(inner.trim())) commanderTag = true;
      return "";
    });
    if (body === before) break;
  }

  return { body: body.trim(), commanderTag };
}

function extractPrintingHint(text: string): {
  readonly cardQuery: string;
  readonly printingHint?: PrintingHint;
} {
  const withParen = /^(.*?)\s+\(([A-Za-z0-9]{2,6})\)(?:\s+([A-Za-z0-9-]+))?$/.exec(text.trim());
  if (withParen && withParen[1].trim()) {
    return {
      cardQuery: withParen[1].trim(),
      printingHint: {
        setCode: withParen[2].toUpperCase(),
        ...(withParen[3] ? { collectorNumber: withParen[3] } : {}),
      },
    };
  }
  return { cardQuery: text.trim() };
}

function buildResolvedPrintings(
  card: CardRecord,
  quantity: number,
  role: ImportRole,
  printingHint: PrintingHint | undefined,
  catalog: CardCatalog,
): readonly string[] {
  const printing =
    role === "guest"
      ? catalog.getDefaultPrinting(card.gameplayId)
      : catalog.resolvePrinting(card.gameplayId, printingHint);
  return Array.from({ length: quantity }, () => printing.printingId);
}

/** Parses pasted decklist text line-by-line into an explicit review preview without dropping lines. */
export function reviewPastedDecklist(
  rawText: string,
  catalog: CardCatalog,
  options?: { readonly role?: ImportRole },
): ImportPreview {
  const role: ImportRole = options?.role ?? "account";
  const lines = rawText.split(/\r\n|\r|\n/);
  const entries: ImportReviewEntry[] = [];
  let currentSection: DeckSection = "mainboard";
  let entryCounter = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index];
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const sectionHeader = parseSectionHeader(trimmed);
    if (sectionHeader) {
      currentSection = sectionHeader;
      continue;
    }

    if (isCommentLine(trimmed)) continue;

    entryCounter += 1;
    const entryId = `line-${index + 1}-${entryCounter}`;
    const lineNumber = index + 1;

    const badNumberPrefix = /^(-?\d+\.\d+|-\d+|0+)x?(?:\s+(.*))?$/i.exec(trimmed);
    if (badNumberPrefix) {
      const rest = (badNumberPrefix[2] ?? "").trim();
      const { body, commanderTag } = stripTrailingMarkers(rest);
      const { cardQuery, printingHint } = extractPrintingHint(body);
      entries.push({
        entryId,
        lineNumber,
        rawLine,
        section: currentSection,
        quantity: null,
        cardQuery,
        commander: currentSection === "commander" || commanderTag,
        ...(role === "account" && printingHint ? { printingHint } : {}),
        status: "invalid",
        gameplayId: null,
        resolvedName: null,
        printingIds: [],
        candidates: [],
        reason: "Quantity must be a whole number from 1 to 999.",
        removed: false,
      });
      continue;
    }

    const qtyMatch = /^(\d+)x?\s+(.+)$/i.exec(trimmed);
    if (!qtyMatch) {
      const { body, commanderTag } = stripTrailingMarkers(trimmed);
      const { cardQuery, printingHint } = extractPrintingHint(body);
      entries.push({
        entryId,
        lineNumber,
        rawLine,
        section: currentSection,
        quantity: null,
        cardQuery,
        commander: currentSection === "commander" || commanderTag,
        ...(role === "account" && printingHint ? { printingHint } : {}),
        status: "invalid",
        gameplayId: null,
        resolvedName: null,
        printingIds: [],
        candidates: [],
        reason: "Missing or invalid leading card quantity.",
        removed: false,
      });
      continue;
    }

    const quantity = Number(qtyMatch[1]);
    const remainder = qtyMatch[2].trim();
    const { body, commanderTag } = stripTrailingMarkers(remainder);
    const { cardQuery, printingHint } = extractPrintingHint(body);
    const commander = currentSection === "commander" || commanderTag;
    const effectiveHint = role === "guest" ? undefined : printingHint;

    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) {
      entries.push({
        entryId,
        lineNumber,
        rawLine,
        section: currentSection,
        quantity: null,
        cardQuery,
        commander,
        ...(effectiveHint ? { printingHint: effectiveHint } : {}),
        status: "invalid",
        gameplayId: null,
        resolvedName: null,
        printingIds: [],
        candidates: [],
        reason: "Quantity must be a whole number from 1 to 999.",
        removed: false,
      });
      continue;
    }

    if (!cardQuery) {
      entries.push({
        entryId,
        lineNumber,
        rawLine,
        section: currentSection,
        quantity,
        cardQuery: "",
        commander,
        status: "invalid",
        gameplayId: null,
        resolvedName: null,
        printingIds: [],
        candidates: [],
        reason: "Missing card name after quantity.",
        removed: false,
      });
      continue;
    }

    const lookup = catalog.lookupByName(cardQuery);
    if (lookup.status === "exact") {
      entries.push({
        entryId,
        lineNumber,
        rawLine,
        section: currentSection,
        quantity,
        cardQuery,
        commander,
        ...(effectiveHint ? { printingHint: effectiveHint } : {}),
        status: "resolved",
        gameplayId: lookup.card.gameplayId,
        resolvedName: lookup.card.name,
        printingIds: buildResolvedPrintings(lookup.card, quantity, role, effectiveHint, catalog),
        candidates: [lookup.card],
        reason: null,
        removed: false,
      });
    } else if (lookup.status === "ambiguous") {
      entries.push({
        entryId,
        lineNumber,
        rawLine,
        section: currentSection,
        quantity,
        cardQuery,
        commander,
        ...(effectiveHint ? { printingHint: effectiveHint } : {}),
        status: "ambiguous",
        gameplayId: null,
        resolvedName: null,
        printingIds: [],
        candidates: lookup.candidates,
        reason: `Ambiguous card name (${lookup.candidates.length} matches). Select the intended card.`,
        removed: false,
      });
    } else {
      entries.push({
        entryId,
        lineNumber,
        rawLine,
        section: currentSection,
        quantity,
        cardQuery,
        commander,
        ...(effectiveHint ? { printingHint: effectiveHint } : {}),
        status: "unknown",
        gameplayId: null,
        resolvedName: null,
        printingIds: [],
        candidates: [],
        reason: `Card "${cardQuery}" was not found in the catalog.`,
        removed: false,
      });
    }
  }

  return { role, entries };
}

/** Rebinds an existing ImportPreview to a new player role while preserving repairs, removals, and commander choices. */
export function changePreviewRole(
  preview: ImportPreview,
  nextRole: ImportRole,
  catalog: CardCatalog,
): ImportPreview {
  if (preview.role === nextRole) return preview;
  return {
    role: nextRole,
    entries: preview.entries.map((entry) => {
      if (entry.status !== "resolved" || !entry.gameplayId || !isValidQuantity(entry.quantity)) {
        if (nextRole === "guest" && entry.printingHint) {
          const { printingHint: _ignored, ...rest } = entry;
          return rest;
        }
        return entry;
      }
      const card = catalog.getByGameplayId(entry.gameplayId);
      if (!card) return entry;
      if (nextRole === "guest") {
        const { printingHint: _ignored, ...rest } = entry;
        return {
          ...rest,
          printingIds: buildResolvedPrintings(card, entry.quantity, "guest", undefined, catalog),
        };
      }
      return {
        ...entry,
        printingIds: buildResolvedPrintings(card, entry.quantity, "account", entry.printingHint, catalog),
      };
    }),
  };
}

/** Toggles commander assignment on a single import preview entry. */
export function setPreviewEntryCommander(
  preview: ImportPreview,
  entryId: string,
  commander: boolean,
): ImportPreview {
  return {
    ...preview,
    entries: preview.entries.map((entry) => {
      if (entry.entryId !== entryId) return entry;
      const nextSection: DeckSection = commander
        ? "commander"
        : entry.section === "commander"
          ? "mainboard"
          : entry.section;
      return { ...entry, commander, section: nextSection };
    }),
  };
}

function isValidQuantity(quantity: number | null | undefined): quantity is number {
  return typeof quantity === "number" && Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 999;
}

function applyEntryResolution(
  entry: ImportReviewEntry,
  resolution: ImportRepairResolution,
  role: ImportRole,
  catalog: CardCatalog,
): ImportReviewEntry {
  if (resolution.action === "remove") {
    return { ...entry, removed: true };
  }
  if (resolution.action === "restore") {
    return { ...entry, removed: false };
  }

  const nextCommander = resolution.commander ?? entry.commander;
  const nextSection: DeckSection = nextCommander
    ? "commander"
    : entry.section === "commander"
      ? "mainboard"
      : entry.section;

  if (resolution.action === "update") {
    const nextQty = resolution.quantity === undefined ? entry.quantity : resolution.quantity;
    if (!isValidQuantity(nextQty)) {
      return {
        ...entry,
        quantity: null,
        commander: nextCommander,
        section: nextSection,
        status: "invalid",
        gameplayId: null,
        resolvedName: null,
        printingIds: [],
        reason: "Quantity must be a whole number from 1 to 999.",
      };
    }
    if (entry.status === "resolved" && entry.gameplayId) {
      const card = catalog.getByGameplayId(entry.gameplayId);
      if (card) {
        const defaultPrintingId = catalog.getDefaultPrinting(card.gameplayId).printingId;
        const nextPrintingIds = Array.from({ length: nextQty }, (_, index) =>
          role === "guest" ? defaultPrintingId : entry.printingIds[index] ?? entry.printingIds[0] ?? defaultPrintingId,
        );
        return {
          ...entry,
          quantity: nextQty,
          commander: nextCommander,
          section: nextSection,
          printingIds: nextPrintingIds,
        };
      }
    }
    if (entry.status === "invalid" && entry.cardQuery) {
      const effectiveHint = role === "guest" ? undefined : entry.printingHint;
      const lookup = catalog.lookupByName(entry.cardQuery);
      if (lookup.status === "exact") {
        return {
          ...entry,
          quantity: nextQty,
          commander: nextCommander,
          section: nextSection,
          ...(effectiveHint ? { printingHint: effectiveHint } : {}),
          status: "resolved",
          gameplayId: lookup.card.gameplayId,
          resolvedName: lookup.card.name,
          printingIds: buildResolvedPrintings(lookup.card, nextQty, role, effectiveHint, catalog),
          candidates: [lookup.card],
          reason: null,
        };
      }
      if (lookup.status === "ambiguous") {
        return {
          ...entry,
          quantity: nextQty,
          commander: nextCommander,
          section: nextSection,
          status: "ambiguous",
          candidates: lookup.candidates,
          reason: `Ambiguous card name (${lookup.candidates.length} matches). Select the intended card.`,
        };
      }
      return {
        ...entry,
        quantity: nextQty,
        commander: nextCommander,
        section: nextSection,
        status: "unknown",
        candidates: [],
        reason: `Card "${entry.cardQuery}" was not found in the catalog.`,
      };
    }
    return {
      ...entry,
      quantity: nextQty,
      commander: nextCommander,
      section: nextSection,
    };
  }

  // action === "resolve"
  const card = catalog.getByGameplayId(resolution.gameplayId);
  if (!card) {
    return {
      ...entry,
      status: "unknown",
      gameplayId: null,
      resolvedName: null,
      printingIds: [],
      reason: `Card "${resolution.gameplayId}" was not found in the catalog.`,
    };
  }

  const nextQty = resolution.quantity === undefined ? entry.quantity : resolution.quantity;
  if (!isValidQuantity(nextQty)) {
    return {
      ...entry,
      quantity: null,
      cardQuery: card.name,
      commander: nextCommander,
      section: nextSection,
      status: "invalid",
      gameplayId: null,
      resolvedName: null,
      printingIds: [],
      candidates: [card],
      reason: "Quantity must be a whole number from 1 to 999.",
      removed: false,
    };
  }

  const effectiveHint = role === "guest" ? undefined : entry.printingHint;
  return {
    ...entry,
    quantity: nextQty,
    cardQuery: card.name,
    commander: nextCommander,
    section: nextSection,
    ...(effectiveHint ? { printingHint: effectiveHint } : {}),
    status: "resolved",
    gameplayId: card.gameplayId,
    resolvedName: card.name,
    printingIds: buildResolvedPrintings(card, nextQty, role, effectiveHint, catalog),
    candidates: [card],
    reason: null,
    removed: false,
  };
}

/** Repairs or explicitly removes one entry in an import preview without disturbing sibling lines. */
export function repairImportEntry(
  preview: ImportPreview,
  entryId: string,
  resolution: ImportRepairResolution,
  catalog: CardCatalog,
): ImportPreview {
  return {
    ...preview,
    entries: preview.entries.map((entry) =>
      entry.entryId === entryId ? applyEntryResolution(entry, resolution, preview.role, catalog) : entry,
    ),
  };
}

function nextCopyIdStart(cards: readonly DeckDraftCard[]): number {
  let maxId = 0;
  for (const card of cards) {
    for (const copy of card.copies) {
      const match = /^copy-(\d+)$/.exec(copy.copyId);
      if (match) maxId = Math.max(maxId, Number(match[1]));
    }
  }
  return maxId;
}

/** Repairs or removes an unresolved entry retained inside an unfinished Deck draft. */
export function repairDraftUnresolvedEntry(
  draft: DeckDraft,
  entryId: string,
  resolution: ImportRepairResolution,
  catalog: CardCatalog,
  now = new Date().toISOString(),
): DeckDraft {
  const target = draft.unresolvedEntries.find((entry) => entry.entryId === entryId);
  if (!target) return draft;

  const updated = applyEntryResolution(target, resolution, draft.role, catalog);
  if (updated.removed) {
    return {
      ...draft,
      updatedAt: now,
      unresolvedEntries: draft.unresolvedEntries.filter((entry) => entry.entryId !== entryId),
    };
  }

  if (updated.status !== "resolved" || !updated.gameplayId || !isValidQuantity(updated.quantity)) {
    return {
      ...draft,
      updatedAt: now,
      unresolvedEntries: draft.unresolvedEntries.map((entry) =>
        entry.entryId === entryId ? updated : entry,
      ),
    };
  }

  const cardRecord = catalog.getByGameplayId(updated.gameplayId);
  if (!cardRecord) return draft;

  let copySeq = nextCopyIdStart(draft.cards);
  const defaultPrintingId = catalog.getDefaultPrinting(cardRecord.gameplayId).printingId;
  const newCopies: DeckCardCopy[] = Array.from({ length: updated.quantity }, (_, index) => {
    copySeq += 1;
    const printingId =
      draft.role === "guest" ? defaultPrintingId : updated.printingIds[index] ?? defaultPrintingId;
    return { copyId: `copy-${copySeq}`, printingId };
  });

  const targetSection: DeckSection = updated.commander ? "commander" : updated.section;
  const matchIndex = draft.cards.findIndex(
    (item) =>
      item.gameplayId === cardRecord.gameplayId &&
      item.commander === updated.commander &&
      item.section === targetSection,
  );

  const nextCards =
    matchIndex >= 0
      ? draft.cards.map((item, index) =>
          index === matchIndex ? { ...item, copies: [...item.copies, ...newCopies] } : item,
        )
      : [
          ...draft.cards,
          {
            gameplayId: cardRecord.gameplayId,
            name: cardRecord.name,
            commander: updated.commander,
            section: targetSection,
            copies: newCopies,
          },
        ];

  return {
    ...draft,
    updatedAt: now,
    cards: nextCards,
    unresolvedEntries: draft.unresolvedEntries.filter((entry) => entry.entryId !== entryId),
  };
}

function validatePrintingChange(
  draft: DeckDraft,
  gameplayId: string,
  printingId: string,
  catalog: CardCatalog,
): void {
  if (draft.role === "guest") {
    throw new Error("Guests always play with default card art and cannot change Card printings.");
  }
  const card = catalog.getByGameplayId(gameplayId);
  if (!card) {
    throw new Error(`Unknown card "${gameplayId}".`);
  }
  if (!card.printings.some((printing) => printing.printingId === printingId)) {
    throw new Error(`Printing "${printingId}" is not available for "${card.name}".`);
  }
}

/** Updates the Card printing for a single copy in a signed-in Deck draft without altering gameplay identity. */
export function setDraftCopyPrinting(
  draft: DeckDraft,
  gameplayId: string,
  copyId: string,
  printingId: string,
  catalog: CardCatalog,
  now = new Date().toISOString(),
): DeckDraft {
  validatePrintingChange(draft, gameplayId, printingId, catalog);
  let matched = false;
  const nextCards = draft.cards.map((card) => {
    if (card.gameplayId !== gameplayId) return card;
    return {
      ...card,
      copies: card.copies.map((copy) => {
        if (copy.copyId !== copyId) return copy;
        matched = true;
        return { ...copy, printingId };
      }),
    };
  });
  if (!matched) {
    throw new Error(`Copy "${copyId}" for card "${gameplayId}" was not found in the Deck draft.`);
  }
  return {
    ...draft,
    updatedAt: now,
    cards: nextCards,
  };
}

/** Applies one Card printing across every copy of a card in a signed-in Deck draft. */
export function setDraftBulkPrinting(
  draft: DeckDraft,
  gameplayId: string,
  printingId: string,
  catalog: CardCatalog,
  now = new Date().toISOString(),
): DeckDraft {
  validatePrintingChange(draft, gameplayId, printingId, catalog);
  let matched = false;
  const nextCards = draft.cards.map((card) => {
    if (card.gameplayId !== gameplayId) return card;
    matched = true;
    return {
      ...card,
      copies: card.copies.map((copy) => ({ ...copy, printingId })),
    };
  });
  if (!matched) {
    throw new Error(`Card "${gameplayId}" was not found in the Deck draft.`);
  }
  return {
    ...draft,
    updatedAt: now,
    cards: nextCards,
  };
}

/** Updates a card's copy count in a Deck draft (0 removes the card). */
export function setDraftCardQuantity(
  draft: DeckDraft,
  gameplayId: string,
  section: DeckSection,
  commander: boolean,
  nextQuantity: number,
  catalog: CardCatalog,
  now = new Date().toISOString(),
): DeckDraft {
  if (!Number.isSafeInteger(nextQuantity) || nextQuantity < 0 || nextQuantity > 999) {
    throw new Error("Quantity must be a whole number from 0 to 999.");
  }
  const cardRecord = catalog.getByGameplayId(gameplayId);
  if (!cardRecord) throw new Error(`Unknown card "${gameplayId}".`);

  if (nextQuantity === 0) {
    return {
      ...draft,
      updatedAt: now,
      cards: draft.cards.filter(
        (item) => !(item.gameplayId === gameplayId && item.section === section && item.commander === commander),
      ),
    };
  }

  let copySeq = nextCopyIdStart(draft.cards);
  const defaultPrintingId = catalog.getDefaultPrinting(gameplayId).printingId;

  return {
    ...draft,
    updatedAt: now,
    cards: draft.cards.map((item) => {
      if (item.gameplayId !== gameplayId || item.section !== section || item.commander !== commander) {
        return item;
      }
      if (nextQuantity <= item.copies.length) {
        return { ...item, copies: item.copies.slice(0, nextQuantity) };
      }
      const added: DeckCardCopy[] = [];
      for (let i = item.copies.length; i < nextQuantity; i += 1) {
        copySeq += 1;
        added.push({ copyId: `copy-${copySeq}`, printingId: defaultPrintingId });
      }
      return { ...item, copies: [...item.copies, ...added] };
    }),
  };
}

/** Toggles commander designation on a card inside an accepted Deck draft. */
export function setDraftCardCommander(
  draft: DeckDraft,
  gameplayId: string,
  section: DeckSection,
  currentCommander: boolean,
  nextCommander: boolean,
  now = new Date().toISOString(),
): DeckDraft {
  const nextSection: DeckSection = nextCommander
    ? "commander"
    : section === "commander"
      ? "mainboard"
      : section;
  const updated = draft.cards.map((item) =>
    item.gameplayId === gameplayId && item.section === section && item.commander === currentCommander
      ? { ...item, commander: nextCommander, section: nextSection }
      : item,
  );
  const merged = new Map<string, DeckDraftCard>();
  for (const card of updated) {
    const key = `${card.gameplayId}::${card.commander ? "cmd" : card.section}`;
    const existing = merged.get(key);
    if (existing) {
      merged.set(key, { ...existing, copies: [...existing.copies, ...card.copies] });
    } else {
      merged.set(key, card);
    }
  }
  return {
    ...draft,
    updatedAt: now,
    cards: [...merged.values()],
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

/** Captures an immutable Game deck copy snapshot when readiness blockers are clear. */
export function createGameDeckCopy(
  draft: DeckDraft,
  catalog: CardCatalog,
  options?: { readonly copyId?: string; readonly now?: string },
): GameDeckCopy {
  const readiness = evaluateDeckReadiness(draft, catalog);
  if (!readiness.ready) {
    throw new Error(
      `Cannot capture Game deck copy while readiness is blocked: ${readiness.blockers.map((b) => b.message).join(" ")}`,
    );
  }

  const capturedAt = options?.now ?? new Date().toISOString();
  const copyId = options?.copyId ?? nextGeneratedId(`game-copy-${draft.id}`);

  const cards: GameDeckCopyCard[] = draft.cards.map((card) => {
    const defaultPrintingId = catalog.getDefaultPrinting(card.gameplayId).printingId;
    return {
      gameplayId: card.gameplayId,
      name: card.name,
      commander: card.commander,
      section: card.section,
      copies: card.copies.map((copy) => ({
        copyId: copy.copyId,
        printingId: draft.role === "guest" ? defaultPrintingId : copy.printingId,
      })),
    };
  });

  const commanders = cards.filter((card) => card.commander);
  const totalCards = cards.reduce((sum, card) => sum + card.copies.length, 0);

  return deepFreeze({
    copyId,
    sourceDraftId: draft.id,
    sourceDraftName: draft.name,
    capturedAt,
    role: draft.role,
    commanders,
    cards,
    totalCards,
    warnings: readiness.warnings.map((warning) => ({ ...warning })),
    isHouseRuleDeck: readiness.isHouseRuleDeck,
  });
}

interface EvaluableCardEntry {
  readonly gameplayId: string;
  readonly name: string;
  readonly commander: boolean;
  readonly section: DeckSection;
  readonly count: number;
}

function evaluateCardsWarnings(
  entries: readonly EvaluableCardEntry[],
  catalog: CardCatalog,
): readonly ConstructionWarning[] {
  const warnings: ConstructionWarning[] = [];
  const deckEntries = entries.filter((entry) => entry.commander || entry.section === "mainboard");
  const commanders = deckEntries.filter((entry) => entry.commander);

  if (commanders.length === 0) {
    warnings.push({
      code: "missing_commander",
      message: "No commander is designated. Assign at least one commander or play as a House-rule deck.",
    });
  }

  const totalCount = deckEntries.reduce((sum, entry) => sum + entry.count, 0);
  if (totalCount !== 100) {
    warnings.push({
      code: "deck_size",
      message: `Commander deck has ${totalCount} cards instead of 100 (including commander(s)).`,
    });
  }

  const countsByGameplayId = new Map<string, number>();
  for (const entry of deckEntries) {
    countsByGameplayId.set(entry.gameplayId, (countsByGameplayId.get(entry.gameplayId) ?? 0) + entry.count);
  }

  const allowedColors = new Set<ManaColor>();
  for (const commanderEntry of commanders) {
    const record = catalog.getByGameplayId(commanderEntry.gameplayId);
    if (!record) continue;
    for (const color of record.colorIdentity) {
      allowedColors.add(color);
    }
  }

  for (const [gameplayId, count] of countsByGameplayId) {
    const record = catalog.getByGameplayId(gameplayId);
    if (!record) continue;

    if (count > 1 && !record.isBasicLand && !record.allowAnyQuantity) {
      warnings.push({
        code: "singleton_duplicate",
        gameplayId,
        message: `"${record.name}" appears ${count} times; Commander is normally singleton.`,
      });
    }

    if (commanders.length > 0 && record.colorIdentity.some((color) => !allowedColors.has(color))) {
      warnings.push({
        code: "color_identity",
        gameplayId,
        message: `"${record.name}" (${record.colorIdentity.join("")}) is outside your commander(s)' color identity.`,
      });
    }

    if (record.commanderLegality !== "legal") {
      warnings.push({
        code: "format_legality",
        gameplayId,
        message: `"${record.name}" is ${record.commanderLegality === "banned" ? "banned" : "not legal"} in standard Commander.`,
      });
    }
  }

  return warnings;
}

/** Evaluates non-blocking Commander deck-construction warnings on an import preview's resolved cards. */
export function evaluatePreviewWarnings(
  preview: ImportPreview,
  catalog: CardCatalog,
): readonly ConstructionWarning[] {
  const evaluable: EvaluableCardEntry[] = [];
  for (const entry of preview.entries) {
    if (entry.removed || entry.status !== "resolved" || !entry.gameplayId || !isValidQuantity(entry.quantity)) {
      continue;
    }
    evaluable.push({
      gameplayId: entry.gameplayId,
      name: entry.resolvedName ?? entry.cardQuery,
      commander: entry.commander,
      section: entry.commander ? "commander" : entry.section,
      count: entry.quantity,
    });
  }
  return evaluateCardsWarnings(evaluable, catalog);
}

/** Evaluates non-blocking Commander deck-construction warnings on a Deck draft. */
export function evaluateCommanderWarnings(
  draft: DeckDraft,
  catalog: CardCatalog,
): readonly ConstructionWarning[] {
  const evaluable: EvaluableCardEntry[] = draft.cards.map((card) => ({
    gameplayId: card.gameplayId,
    name: card.name,
    commander: card.commander,
    section: card.section,
    count: card.copies.length,
  }));
  return evaluateCardsWarnings(evaluable, catalog);
}

/** Evaluates whether a Deck draft is ready to capture as a Game deck copy. */
export function evaluateDeckReadiness(draft: DeckDraft, catalog: CardCatalog): DeckReadiness {
  const blockers: ReadinessBlocker[] = [];
  for (const entry of draft.unresolvedEntries) {
    if (entry.removed) continue;
    blockers.push({
      code: "unresolved_entry",
      entryId: entry.entryId,
      lineNumber: entry.lineNumber,
      rawLine: entry.rawLine,
      status: entry.status === "resolved" ? "invalid" : entry.status,
      message: entry.reason ?? `Line ${entry.lineNumber} ("${entry.rawLine}") is unresolved.`,
    });
  }

  for (const card of draft.cards) {
    if (!catalog.getByGameplayId(card.gameplayId)) {
      blockers.push({
        code: "missing_catalog_card",
        gameplayId: card.gameplayId,
        name: card.name,
        message: `Card "${card.name}" (${card.gameplayId}) is not in the active catalog.`,
      });
    }
  }

  const totalCopies = draft.cards.reduce((sum, card) => sum + card.copies.length, 0);
  if (totalCopies === 0) {
    blockers.push({
      code: "empty_deck",
      message: "Deck draft has no resolved cards yet.",
    });
  }

  const warnings = evaluateCommanderWarnings(draft, catalog);

  return {
    ready: blockers.length === 0,
    blockers,
    warnings,
    isHouseRuleDeck: warnings.length > 0,
  };
}

/** Accepts a reviewed import preview into a Deck draft, merging matching resolved lines. */
export function acceptDeckImport(
  preview: ImportPreview,
  catalog: CardCatalog,
  options: {
    readonly name: string;
    readonly role?: ImportRole;
    readonly id?: string;
    readonly now?: string;
  },
): DeckDraft {
  const role: ImportRole = options.role ?? preview.role;
  const deckName = options.name.trim() || "Untitled Commander Draft";
  const now = options.now ?? new Date().toISOString();
  const id = options.id ?? nextGeneratedId("draft");

  const grouped = new Map<
    string,
    {
      gameplayId: string;
      name: string;
      commander: boolean;
      section: DeckSection;
      printingIds: string[];
    }
  >();
  const unresolvedEntries: ImportReviewEntry[] = [];

  for (const entry of preview.entries) {
    if (entry.removed) continue;
    if (entry.status !== "resolved" || !entry.gameplayId || !entry.quantity || entry.quantity < 1) {
      unresolvedEntries.push(role === "guest" ? { ...entry, printingHint: undefined } : entry);
      continue;
    }

    const card = catalog.getByGameplayId(entry.gameplayId);
    if (!card) {
      unresolvedEntries.push({
        ...entry,
        status: "unknown",
        gameplayId: null,
        resolvedName: null,
        printingIds: [],
        reason: `Card "${entry.cardQuery}" is not in the catalog.`,
      });
      continue;
    }

    const section: DeckSection = entry.commander ? "commander" : entry.section;
    const key = `${card.gameplayId}::${entry.commander ? "cmd" : section}`;
    const existing = grouped.get(key);
    const defaultPrintingId = catalog.getDefaultPrinting(card.gameplayId).printingId;
    const entryPrintings = Array.from({ length: entry.quantity }, (_, i) => {
      if (role === "guest") return defaultPrintingId;
      return entry.printingIds[i] ?? defaultPrintingId;
    });

    if (existing) {
      existing.printingIds.push(...entryPrintings);
    } else {
      grouped.set(key, {
        gameplayId: card.gameplayId,
        name: card.name,
        commander: entry.commander,
        section,
        printingIds: entryPrintings,
      });
    }
  }

  let copySeq = 0;
  const cards: DeckDraftCard[] = [...grouped.values()].map((group) => ({
    gameplayId: group.gameplayId,
    name: group.name,
    commander: group.commander,
    section: group.section,
    copies: group.printingIds.map((printingId) => {
      copySeq += 1;
      return { copyId: `copy-${copySeq}`, printingId };
    }),
  }));

  return {
    id,
    name: deckName,
    role,
    updatedAt: now,
    cards,
    unresolvedEntries,
  };
}

function formatDeckLine(
  quantity: number,
  name: string,
  printingId: string | null,
  card: CardRecord | undefined,
  role: ImportRole,
): string {
  if (role === "account" && printingId && card && printingId !== card.defaultPrintingId) {
    const printing = card.printings.find((item) => item.printingId === printingId);
    if (printing) {
      return `${quantity} ${name} (${printing.setCode.toUpperCase()}) ${printing.collectorNumber}`;
    }
  }
  return `${quantity} ${name}`;
}

/** Exports an accepted Deck draft as plain text with section headers. */
export function exportDeckDraftText(draft: DeckDraft, catalog: CardCatalog): string {
  const blocks: string[] = [];

  const renderCards = (cards: readonly DeckDraftCard[]): string[] => {
    const lines: string[] = [];
    for (const cardEntry of cards) {
      const card = catalog.getByGameplayId(cardEntry.gameplayId);
      if (draft.role === "guest") {
        lines.push(`${cardEntry.copies.length} ${cardEntry.name}`);
        continue;
      }
      const countsByPrinting = new Map<string, number>();
      for (const copy of cardEntry.copies) {
        countsByPrinting.set(copy.printingId, (countsByPrinting.get(copy.printingId) ?? 0) + 1);
      }
      for (const [printingId, count] of countsByPrinting) {
        lines.push(formatDeckLine(count, cardEntry.name, printingId, card, draft.role));
      }
    }
    return lines;
  };

  const commanders = draft.cards.filter((card) => card.commander);
  const mainboard = draft.cards.filter((card) => !card.commander && card.section === "mainboard");
  const sideboard = draft.cards.filter((card) => !card.commander && card.section === "sideboard");
  const maybeboard = draft.cards.filter((card) => !card.commander && card.section === "maybeboard");

  if (commanders.length > 0) {
    blocks.push(["Commander", ...renderCards(commanders)].join("\n"));
  }
  if (mainboard.length > 0) {
    blocks.push(["Mainboard", ...renderCards(mainboard)].join("\n"));
  }
  if (sideboard.length > 0) {
    blocks.push(["Sideboard", ...renderCards(sideboard)].join("\n"));
  }
  if (maybeboard.length > 0) {
    blocks.push(["Maybeboard", ...renderCards(maybeboard)].join("\n"));
  }
  return blocks.join("\n\n");
}
