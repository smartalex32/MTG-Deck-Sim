import type { CardCatalog, CardRecord, PrintingHint } from "./catalog.ts";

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

export interface DeckDraft {
  readonly id: string;
  readonly name: string;
  readonly role: ImportRole;
  readonly updatedAt: string;
  readonly cards: readonly DeckDraftCard[];
  readonly unresolvedEntries: readonly ImportReviewEntry[];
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

function stripTrailingMarkers(text: string): {
  readonly body: string;
  readonly commanderTag: boolean;
} {
  let body = text.trim();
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
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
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
  const id = options.id ?? `draft-${Date.now()}`;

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
      unresolvedEntries.push(entry);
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
