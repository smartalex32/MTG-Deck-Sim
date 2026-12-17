import type { PrintingHint } from "./catalog.ts";
import type { DeckSection, ImportLineStatus, ImportPreview, ImportReviewEntry } from "./import.ts";

export type HighlightTokenKind =
  | "plain"
  | "comment"
  | "header"
  | "quantity"
  | "invalid_quantity"
  | "card_name"
  | "set_hint"
  | "foil_hint"
  | "commander_tag"
  | "category_tag";

export interface HighlightToken {
  readonly kind: HighlightTokenKind;
  readonly text: string;
  /** True for set/collector/foil hints that Guest preview strikes through and ignores. */
  readonly isPrintingHint: boolean;
}

export type ParsedLineKind = "blank" | "section_header" | "comment" | "card";

export interface ParsedDecklistLine {
  readonly lineNumber: number;
  readonly rawLine: string;
  readonly kind: ParsedLineKind;
  /** Active section after processing this line (updated when kind === "section_header"). */
  readonly section: DeckSection;
  readonly tokens: readonly HighlightToken[];
  readonly structureNote: string | null;
  /** Card fields (only meaningful when kind === "card"). */
  readonly quantity: number | null;
  readonly quantityError: string | null;
  readonly cardQuery: string;
  readonly commander: boolean;
  readonly printingHint?: PrintingHint;
  readonly hasPrintingHintTokens: boolean;
}

export type AccountedFilter = "all" | "resolved" | "ambiguous" | "unknown" | "invalid" | "structure";
export type AccountedBucket = Exclude<AccountedFilter, "all">;
export type AccountedDisplayStatus = ImportLineStatus | "header" | "comment" | "blank" | "removed";

export interface ImportAccountedLine {
  readonly lineNumber: number;
  readonly rawLine: string;
  readonly kind: "structure" | "entry";
  readonly structureKind?: "blank" | "section_header" | "comment";
  readonly section: DeckSection;
  readonly tokens: readonly HighlightToken[];
  readonly hasPrintingHintTokens: boolean;
  readonly displayStatus: AccountedDisplayStatus;
  readonly filterBucket: AccountedBucket;
  readonly note: string | null;
  readonly entry: ImportReviewEntry | null;
}

export interface ImportLineCounts {
  readonly all: number;
  readonly resolved: number;
  readonly ambiguous: number;
  readonly unknown: number;
  readonly invalid: number;
  readonly structure: number;
  readonly blocking: number;
  readonly totalCards: number;
  readonly commanders: number;
  readonly hintLines: number;
}

export interface ImportLineAccounting {
  readonly totalLines: number;
  readonly accountedLines: number;
  readonly silentDrops: number;
  readonly counts: ImportLineCounts;
  readonly lines: readonly ImportAccountedLine[];
}

const sectionAliases: ReadonlyArray<readonly [RegExp, DeckSection]> = [
  [/^(?:commanders?|command\s+zone|commanders?\s*(?:&|and)\s*companions?)$/i, "commander"],
  [/^(?:deck|main|mainboard|main\s+board|maindeck|main\s+deck|library|decklist)$/i, "mainboard"],
  [/^(?:sideboard|side\s+board|side|sb|companions?)$/i, "sideboard"],
  [/^(?:maybeboard|maybe\s+board|maybe|considering|tokens?(?:\s*(?:&|and)\s*extras)?)$/i, "maybeboard"],
];

const sectionLabels: Readonly<Record<DeckSection, string>> = {
  commander: "Commander",
  mainboard: "Main deck",
  sideboard: "Sideboard",
  maybeboard: "Maybeboard",
};

/** A trailing card count on a header: "Creatures (30)", "Lands [36]", "Ramp: 10", "Sideboard - 5". */
const headerCountSuffix = /\s*(?:\(\s*\d+\s*\)|\[\s*\d+\s*\]|[-–—:]\s*\d+)\s*$/;

/** Strips header decoration: leading //, #, ##, surrounding [brackets], trailing colon, and a trailing count. */
function cleanHeaderText(line: string): { readonly text: string; readonly hadCount: boolean; readonly hadColon: boolean } {
  let text = line.trim().replace(/^\/\/+\s*/, "").replace(/^#+\s*/, "").trim();
  const hadCount = headerCountSuffix.test(text);
  text = text.replace(headerCountSuffix, "").trim();
  const hadColon = /:$/.test(text);
  text = text.replace(/:$/, "").replace(/^\[([^\]]+)\]$/, "$1").replace(/:$/, "").trim();
  return { text, hadCount, hadColon };
}

export function parseSectionHeader(line: string): DeckSection | null {
  const { text } = cleanHeaderText(line);
  if (!text) return null;
  for (const [pattern, section] of sectionAliases) {
    if (pattern.test(text)) return section;
  }
  return null;
}

/**
 * Words that only appear in deck-builder category headers (Archidekt/Moxfield type and
 * role groupings). A quantity-less line made entirely of these is a header, not a card.
 * Singular words that are also real card names (e.g. "Counterspell") are deliberately absent.
 */
const categoryWords = new Set(
  (
    "creature creatures instant instants sorcery sorceries artifact artifacts enchantment enchantments " +
    "planeswalker planeswalkers land lands battle battles kindred tribal legendary spell spells other others " +
    "nonland non noncreature ramp mana rock rocks dork dorks draw card cards advantage removal interaction " +
    "board wipe wipes wraths sweeper sweepers tutor tutors counterspells counters protection recursion " +
    "graveyard win wincon wincons condition conditions con cons finisher finishers utility engine engines " +
    "payoff payoffs synergy combo combos piece pieces misc miscellaneous uncategorized fixing fetch fetches " +
    "dual duals basic basics nonbasic nonbasics value threat threats stax evasion anthem anthems pump burn " +
    "targeted single mass about the and of a to"
  ).split(" "),
);

/**
 * Recognizes a deck-builder category header ("Creature (12)", "Ramp:", "## Lands", "Card Draw").
 * Returns the header label, or null when the line should be read as a card or comment.
 */
export function parseCategoryHeader(line: string): string | null {
  const core = line.trim();
  if (!core || /^\d/.test(core)) return null;
  const marked = /^(?:\/\/|#)/.test(core);
  const { text, hadCount, hadColon } = cleanHeaderText(core);
  if (!text || text.length > 48 || !/[a-z]/i.test(text)) return null;
  // A counted or colon-terminated label is a header unless it is a marked comment sentence.
  if ((hadCount || hadColon) && !(marked && text.split(/\s+/).length > 4)) return text;
  const words = text.toLowerCase().split(/[\s,/&+\-–—]+/).filter(Boolean);
  return words.length > 0 && words.every((word) => categoryWords.has(word)) ? text : null;
}

export function isCommentLine(line: string): boolean {
  return line.startsWith("//") || line.startsWith("#");
}

function tok(kind: HighlightTokenKind, text: string, isPrintingHint = false): HighlightToken {
  return { kind, text, isPrintingHint };
}

interface PendingSuffixToken {
  readonly ws: string;
  readonly token: HighlightToken;
  readonly bracketSetCode?: string;
}

/**
 * Single-source-of-truth line parser used by both `reviewPastedDecklist` and the
 * syntax-highlighted paste/review views. Concatenating `tokens.map(t => t.text)`
 * always reproduces `rawLine` losslessly.
 */
export function parseDecklistLine(
  rawLine: string,
  lineNumber: number,
  currentSection: DeckSection,
): ParsedDecklistLine {
  const leadMatch = /^([^\S\r\n]*)/.exec(rawLine);
  const trailMatch = /([^\S\r\n]*)$/.exec(rawLine);
  const lead = leadMatch ? leadMatch[1] : "";
  const trail = trailMatch ? trailMatch[1] : "";
  const coreEnd = Math.max(lead.length, rawLine.length - trail.length);
  const core = rawLine.slice(lead.length, coreEnd);

  const wrap = (middle: readonly HighlightToken[]): readonly HighlightToken[] => {
    const out: HighlightToken[] = [];
    if (lead) out.push(tok("plain", lead));
    out.push(...middle);
    if (trail && coreEnd < rawLine.length) out.push(tok("plain", trail));
    return out;
  };

  if (!core) {
    return {
      lineNumber,
      rawLine,
      kind: "blank",
      section: currentSection,
      tokens: rawLine ? [tok("plain", rawLine)] : [],
      structureNote: "Blank line · visual spacing",
      quantity: null,
      quantityError: null,
      cardQuery: "",
      commander: false,
      hasPrintingHintTokens: false,
    };
  }

  const sectionHeader = parseSectionHeader(core);
  if (sectionHeader) {
    return {
      lineNumber,
      rawLine,
      kind: "section_header",
      section: sectionHeader,
      tokens: wrap([tok("header", core)]),
      structureNote: `Section header → ${sectionLabels[sectionHeader]}`,
      quantity: null,
      quantityError: null,
      cardQuery: "",
      commander: false,
      hasPrintingHintTokens: false,
    };
  }

  if (!/[\p{L}\p{N}]/u.test(core)) {
    return {
      lineNumber,
      rawLine,
      kind: "comment",
      section: currentSection,
      tokens: wrap([tok("comment", core)]),
      structureNote: "Separator · ignored",
      quantity: null,
      quantityError: null,
      cardQuery: "",
      commander: false,
      hasPrintingHintTokens: false,
    };
  }

  const categoryHeader = parseCategoryHeader(core);
  if (categoryHeader) {
    // Category groupings live inside the main deck; they also end a Commander block.
    const nextSection: DeckSection = currentSection === "commander" ? "mainboard" : currentSection;
    return {
      lineNumber,
      rawLine,
      kind: "section_header",
      section: nextSection,
      tokens: wrap([tok("header", core)]),
      structureNote: `Category header · ignored${nextSection !== currentSection ? ` · ends ${sectionLabels[currentSection]}` : ""}`,
      quantity: null,
      quantityError: null,
      cardQuery: "",
      commander: false,
      hasPrintingHintTokens: false,
    };
  }

  if (isCommentLine(core)) {
    return {
      lineNumber,
      rawLine,
      kind: "comment",
      section: currentSection,
      tokens: wrap([tok("comment", core)]),
      structureNote: "Comment · kept as a deck note",
      quantity: null,
      quantityError: null,
      cardQuery: "",
      commander: false,
      hasPrintingHintTokens: false,
    };
  }

  // Card line: parse leading quantity prefix cleanly from exact slices.
  const prefixTokens: HighlightToken[] = [];
  let remaining = core;
  let quantity: number | null = null;
  let quantityError: string | null = null;

  // Markdown/list bullets ("- 1 Sol Ring", "• Sol Ring") are decoration.
  const bullet = /^([-*•–]+[^\S\r\n]+)(?=\S)/.exec(remaining);
  if (bullet) {
    prefixTokens.push(tok("plain", bullet[1]));
    remaining = remaining.slice(bullet[1].length);
  }

  const badNumberPrefix = /^(-?\d+\.\d+|-\d+|0+)(x?)(?:([^\S\r\n]+)(.*))?$/i.exec(remaining);
  if (badNumberPrefix) {
    prefixTokens.push(tok("invalid_quantity", `${badNumberPrefix[1]}${badNumberPrefix[2]}`));
    if (badNumberPrefix[3]) prefixTokens.push(tok("plain", badNumberPrefix[3]));
    remaining = badNumberPrefix[4] ?? "";
    quantity = null;
    quantityError = "Quantity must be a whole number from 1 to 999.";
  } else {
    const qtyMatch = /^(\d+)([^\S\r\n]*x?)([^\S\r\n]+)(.+)$/i.exec(remaining);
    if (qtyMatch) {
      const parsedNum = Number(qtyMatch[1]);
      const validQty = Number.isSafeInteger(parsedNum) && parsedNum >= 1 && parsedNum <= 999;
      prefixTokens.push(tok(validQty ? "quantity" : "invalid_quantity", `${qtyMatch[1]}${qtyMatch[2]}`));
      prefixTokens.push(tok("plain", qtyMatch[3]));
      remaining = qtyMatch[4];
      if (validQty) {
        quantity = parsedNum;
      } else {
        quantity = null;
        quantityError = "Quantity must be a whole number from 1 to 999.";
      }
    } else if (/^\d+x?$/i.test(remaining)) {
      quantity = null;
      quantityError = "Missing card name after quantity.";
    } else {
      // No leading number: a bare card name means one copy.
      quantity = 1;
    }
  }

  // Strip trailing markers right-to-left while preserving exact slices.
  const suffixReversed: PendingSuffixToken[] = [];
  let commanderTag = false;

  while (remaining.length > 0) {
    let matched = false;

    const cmdrStar = /^([\s\S]*?)([^\S\r\n]+)(\*(?:CMDR|Commander)\*)$/i.exec(remaining);
    if (cmdrStar && cmdrStar[1].length > 0) {
      commanderTag = true;
      suffixReversed.push({ ws: cmdrStar[2], token: tok("commander_tag", cmdrStar[3]) });
      remaining = cmdrStar[1];
      matched = true;
      continue;
    }

    const cmdrHash = /^([\s\S]*?)([^\S\r\n]+)(#Commander)$/i.exec(remaining);
    if (cmdrHash && cmdrHash[1].length > 0) {
      commanderTag = true;
      suffixReversed.push({ ws: cmdrHash[2], token: tok("commander_tag", cmdrHash[3]) });
      remaining = cmdrHash[1];
      matched = true;
      continue;
    }

    const foilStar = /^([\s\S]*?)([^\S\r\n]+)(\*(?:F|E|Foil|Etched)\*)$/i.exec(remaining);
    if (foilStar && foilStar[1].length > 0) {
      suffixReversed.push({ ws: foilStar[2], token: tok("foil_hint", foilStar[3], true) });
      remaining = foilStar[1];
      matched = true;
      continue;
    }

    const caretTag = /^([\s\S]*?)([^\S\r\n]+)(\^[^^]+\^)$/.exec(remaining);
    if (caretTag && caretTag[1].length > 0) {
      suffixReversed.push({ ws: caretTag[2], token: tok("category_tag", caretTag[3]) });
      remaining = caretTag[1];
      matched = true;
      continue;
    }

    const bracketTag = /^([\s\S]*?)([^\S\r\n]+)(\[([^\]]+)\])$/.exec(remaining);
    if (bracketTag && bracketTag[1].length > 0) {
      const inner = bracketTag[4].trim();
      if (/^commander(?:\{[^}]*\})?$/i.test(inner)) {
        commanderTag = true;
        suffixReversed.push({ ws: bracketTag[2], token: tok("commander_tag", bracketTag[3]) });
      } else if (/^[A-Z0-9]{2,6}$/.test(inner)) {
        suffixReversed.push({
          ws: bracketTag[2],
          token: tok("category_tag", bracketTag[3]),
          bracketSetCode: inner,
        });
      } else {
        suffixReversed.push({ ws: bracketTag[2], token: tok("category_tag", bracketTag[3]) });
      }
      remaining = bracketTag[1];
      matched = true;
      continue;
    }

    if (!matched) break;
  }

  // Check parenthetical or bracketed set/collector hint at end of remaining body: (SET) 123 or [SET] 123
  let printingHint: PrintingHint | undefined;
  const setHintMatch =
    /^(.+?)([^\S\r\n]+)((?:\(([A-Za-z0-9]{2,6})\)|\[([A-Z0-9]{2,6})\])(?:[^\S\r\n]+([A-Za-z0-9-]+))?)$/.exec(remaining);
  if (setHintMatch && setHintMatch[1].trim()) {
    const code = (setHintMatch[4] ?? setHintMatch[5] ?? "").toUpperCase();
    printingHint = {
      setCode: code,
      ...(setHintMatch[6] ? { collectorNumber: setHintMatch[6] } : {}),
    };
    suffixReversed.push({
      ws: setHintMatch[2],
      token: tok("set_hint", setHintMatch[3], true),
    });
    remaining = setHintMatch[1];
  }

  // Finalize suffix tokens left-to-right; promote first [SET] candidate when no (SET) hint was present.
  const suffixTokens: HighlightToken[] = [];
  for (let i = suffixReversed.length - 1; i >= 0; i -= 1) {
    const item = suffixReversed[i];
    suffixTokens.push(tok("plain", item.ws));
    if (!printingHint && item.bracketSetCode) {
      printingHint = { setCode: item.bracketSetCode };
      suffixTokens.push(tok("set_hint", item.token.text, true));
    } else {
      suffixTokens.push(item.token);
    }
  }

  const middleTokens: HighlightToken[] = [...prefixTokens];
  if (remaining.length > 0) {
    middleTokens.push(tok("card_name", remaining));
  }
  middleTokens.push(...suffixTokens);

  const tokens = wrap(middleTokens);
  const cardQuery = remaining.trim().replace(/[^\S\r\n]+/g, " ");
  const commander = currentSection === "commander" || commanderTag;
  const hasPrintingHintTokens = tokens.some((token) => token.isPrintingHint);

  return {
    lineNumber,
    rawLine,
    kind: "card",
    section: currentSection,
    tokens,
    structureNote: null,
    quantity,
    quantityError,
    cardQuery,
    commander,
    ...(printingHint ? { printingHint } : {}),
    hasPrintingHintTokens,
  };
}

/** Extracts a PrintingHint from a raw pasted card line using the same parser rules. */
export function extractRawLinePrintingHint(rawLine: string): PrintingHint | undefined {
  const parsed = parseDecklistLine(rawLine, 1, "mainboard");
  return parsed.kind === "card" ? parsed.printingHint : undefined;
}

/**
 * Produces exact 100% N/N line accounting across every pasted line (headers, comments,
 * blank lines, card entries, and explicitly removed lines) with 0 silent drops.
 */
export function buildImportLineAccounting(
  rawText: string,
  preview: ImportPreview | null,
): ImportLineAccounting {
  if (!rawText) {
    return {
      totalLines: 0,
      accountedLines: 0,
      silentDrops: 0,
      counts: {
        all: 0,
        resolved: 0,
        ambiguous: 0,
        unknown: 0,
        invalid: 0,
        structure: 0,
        blocking: 0,
        totalCards: 0,
        commanders: 0,
        hintLines: 0,
      },
      lines: [],
    };
  }

  const rawLines = rawText.split(/\r\n|\r|\n/);
  const entryByLine = new Map<number, ImportReviewEntry>();
  if (preview) {
    for (const entry of preview.entries) {
      entryByLine.set(entry.lineNumber, entry);
    }
  }

  let currentSection: DeckSection = "mainboard";
  const lines: ImportAccountedLine[] = [];
  let resolved = 0;
  let ambiguous = 0;
  let unknown = 0;
  let invalid = 0;
  let structure = 0;
  let totalCards = 0;
  let commanders = 0;
  let hintLines = 0;

  for (let index = 0; index < rawLines.length; index += 1) {
    const lineNumber = index + 1;
    const parsed = parseDecklistLine(rawLines[index], lineNumber, currentSection);
    if (parsed.kind === "section_header") {
      currentSection = parsed.section;
    }

    if (parsed.kind !== "card") {
      structure += 1;
      const displayStatus: AccountedDisplayStatus =
        parsed.kind === "section_header" ? "header" : parsed.kind === "comment" ? "comment" : "blank";
      lines.push({
        lineNumber,
        rawLine: parsed.rawLine,
        kind: "structure",
        structureKind: parsed.kind,
        section: parsed.section,
        tokens: parsed.tokens,
        hasPrintingHintTokens: false,
        displayStatus,
        filterBucket: "structure",
        note: parsed.structureNote,
        entry: null,
      });
      continue;
    }

    const entry = entryByLine.get(lineNumber) ?? null;
    if (parsed.hasPrintingHintTokens && (!entry || !entry.removed)) {
      hintLines += 1;
    }

    if (!entry) {
      // Defensive fallback if preview hasn't been generated yet; line is still accounted as invalid/pending.
      invalid += 1;
      lines.push({
        lineNumber,
        rawLine: parsed.rawLine,
        kind: "entry",
        section: parsed.section,
        tokens: parsed.tokens,
        hasPrintingHintTokens: parsed.hasPrintingHintTokens,
        displayStatus: "invalid",
        filterBucket: "invalid",
        note: "Pending review",
        entry: null,
      });
      continue;
    }

    if (entry.removed) {
      structure += 1;
      lines.push({
        lineNumber,
        rawLine: parsed.rawLine,
        kind: "entry",
        section: entry.section,
        tokens: parsed.tokens,
        hasPrintingHintTokens: parsed.hasPrintingHintTokens,
        displayStatus: "removed",
        filterBucket: "structure",
        note: "Explicitly removed — still accounted for, restorable",
        entry,
      });
      continue;
    }

    if (entry.status === "resolved") {
      resolved += 1;
      if (entry.quantity !== null) totalCards += entry.quantity;
      if (entry.commander) commanders += 1;
    } else if (entry.status === "ambiguous") {
      ambiguous += 1;
    } else if (entry.status === "unknown") {
      unknown += 1;
    } else {
      invalid += 1;
    }

    lines.push({
      lineNumber,
      rawLine: parsed.rawLine,
      kind: "entry",
      section: entry.section,
      tokens: parsed.tokens,
      hasPrintingHintTokens: parsed.hasPrintingHintTokens,
      displayStatus: entry.status,
      filterBucket: entry.status,
      note: entry.reason,
      entry,
    });
  }

  const totalLines = rawLines.length;
  const accountedLines = resolved + ambiguous + unknown + invalid + structure;
  const silentDrops = totalLines - accountedLines;

  return {
    totalLines,
    accountedLines,
    silentDrops,
    counts: {
      all: totalLines,
      resolved,
      ambiguous,
      unknown,
      invalid,
      structure,
      blocking: ambiguous + unknown + invalid,
      totalCards,
      commanders,
      hintLines,
    },
    lines,
  };
}

/** Filters accounted lines according to the active review filter chip. */
export function filterAccountedLines(
  accounting: ImportLineAccounting,
  filter: AccountedFilter,
): readonly ImportAccountedLine[] {
  if (filter === "all") return accounting.lines;
  return accounting.lines.filter((line) => line.filterBucket === filter);
}
