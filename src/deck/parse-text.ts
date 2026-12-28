import { plural } from "../format.ts";
import type { Board, CategoryDef } from "./types.ts";
import { boardFromCategories, formatFromName, type ParsedDeck, type ParsedLine } from "./parsed.ts";

type Section = Board | "tokens";

const SECTIONS: readonly (readonly [RegExp, Section])[] = [
  [/^(?:commanders?|command\s+zone|commanders?\s*(?:&|and)\s*companions?|oathbreakers?|signature\s+spells?)$/i, "commander"],
  [/^(?:deck|main|mainboard|main\s+board|maindeck|main\s+deck|library|decklist)$/i, "main"],
  [/^(?:sideboard|side\s+board|side|sb|companions?)$/i, "side"],
  [/^(?:maybeboard|maybe\s+board|maybe|considering)$/i, "maybe"],
  [/^tokens?(?:\s*(?:&|and)\s*extras)?$/i, "tokens"],
];

/** A trailing card count on a header: "Creatures (30)", "Lands [36]", "Ramp: 10", "Sideboard - 5". */
const HEADER_COUNT = /\s*(?:\(\s*\d+\s*\)|\[\s*\d+\s*\]|:\s*\d+|(?<=\s)[-–—]\s*\d+)\s*$/;

function cleanHeader(line: string): { text: string; marked: boolean } {
  const bare = line.trim().replace(/^(?:\/\/+|#+)\s*/, "").trim();
  const counted = bare.replace(HEADER_COUNT, "").trim();
  const text = counted.replace(/:$/, "").replace(/^\[([^\]]+)\]$/, "$1").replace(/:$/, "").trim();
  return { text, marked: counted !== bare || /:$/.test(counted) };
}

export function parseSectionHeader(line: string): Section | null {
  const { text } = cleanHeader(line);
  return SECTIONS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

const TYPE_WORDS =
  "creature creatures instant instants sorcery sorceries artifact artifacts enchantment enchantments planeswalker planeswalkers " +
  "land lands battle battles kindred tribal legendary spell spells other others nonland non noncreature basic basics nonbasic nonbasics " +
  "misc miscellaneous uncategorized and of the a to";

/** Words that only appear in category headers. Singular words that are card names ("Counterspell") are left out on purpose. */
const HEADER_WORDS = new Set(
  (
    TYPE_WORDS +
    " ramp mana rock rocks dork dorks draw card cards advantage removal interaction board wipe wipes wraths sweeper sweepers " +
    "tutor tutors counterspells counters protection recursion graveyard win wincon wincons condition conditions con cons finisher finishers " +
    "utility engine engines payoff payoffs synergy combo combos piece pieces fixing fetch fetches dual duals value threat threats stax " +
    "evasion anthem anthems pump burn targeted single mass about"
  ).split(" "),
);
const TYPES = new Set(TYPE_WORDS.split(" "));
const words = (text: string) => text.toLowerCase().split(/[\s,/&+\-–—]+/).filter(Boolean);

/** Recognizes "Creature (12)", "Ramp:", "## Lands", "Card Draw". Null when the line is a card or a comment. */
export function parseCategoryHeader(line: string): string | null {
  const core = line.trim();
  if (!core || /^\d/.test(core)) return null;
  const { text, marked } = cleanHeader(core);
  if (!text || text.length > 48 || !/[a-z]/i.test(text)) return null;
  if (marked && !(/^(?:\/\/|#)/.test(core) && text.split(/\s+/).length > 4)) return text;
  const parts = words(text);
  return parts.length > 0 && parts.every((word) => HEADER_WORDS.has(word)) ? text : null;
}

/** Splits "Ramp{noDeck}{noPrice},Other" into names and their flags. */
export function parseCategoryList(text: string, separator = ","): CategoryDef[] {
  return text.split(separator).flatMap((part) => {
    const flags = [...part.matchAll(/\{([^}]*)\}/g)].map((match) => match[1]!.toLowerCase());
    const name = part.replace(/\{[^}]*\}/g, "").trim();
    return name ? [{ name, inDeck: !flags.includes("nodeck"), inPrice: !flags.includes("noprice") }] : [];
  });
}

const QTY_ERROR = "Use a whole number from 1 to 999.";
const MAX_LINE = 400;

interface CardText extends Omit<ParsedLine, "line" | "raw" | "board"> {
  readonly board?: Board;
  readonly defs: readonly CategoryDef[];
}

/** Reads one card line in any of the common notations. */
function parseCardText(text: string): CardText {
  let rest = text.trim().replace(/^[-*•–]+\s+(?=\S)/, "");
  let board: Board | undefined;
  const sideMark = /^SB:\s*/i.exec(rest);
  if (sideMark) {
    board = "side";
    rest = rest.slice(sideMark[0].length);
  }

  let qty: number | null = 1;
  let error: string | undefined;
  const lead = /^(-?\d+(?:\.\d+)?)\s*(?:x(?=\s+[^\s(])|,(?!\d{3}\b)|[;\t])?\s*(?:(?<=[\s,;])(.*))?$/i.exec(rest);
  if (lead) {
    const value = Number(lead[1]);
    rest = lead[2] ?? "";
    if (!Number.isInteger(value) || value < 1 || value > 999) {
      qty = null;
      error = QTY_ERROR;
    } else qty = value;
  } else {
    const [, before, name, after] = /^x(\d{1,3})\s+(.+)$/i.exec(rest) ?? /^()(.+?)\s+x(\d{1,3})$/i.exec(rest) ?? [];
    if (name && Number(before || after) > 0) {
      qty = Number(before || after);
      rest = name;
    }
  }

  let foil = false;
  let set: string | undefined;
  let collectorNumber: string | undefined;
  let bracketCode: string | undefined;
  const defs: CategoryDef[] = [];
  const xmage = /^\[([A-Z0-9]{2,6}):([^\]\s]+)\]\s+/i.exec(rest);
  if (xmage) {
    set = xmage[1];
    collectorNumber = xmage[2];
    rest = rest.slice(xmage[0].length);
  }

  // Markers sit after the name in any order, so peel them off from the right.
  for (let peeled = true; peeled; ) {
    peeled = false;
    const take = (pattern: RegExp, use: (value: string) => void) => {
      const match = peeled ? null : pattern.exec(rest);
      if (!match || !match.index) return;
      use(match[1] ?? "");
      rest = rest.slice(0, match.index).trimEnd();
      peeled = true;
    };
    take(/\s+(?:\*(?:CMDR|Commander)\*|#Commander)$/i, () => (board = "commander"));
    take(/\s+(?:\*(?:F|E|Foil|Etched)\*|\((?:foil|etched)\))$/i, () => (foil = true));
    take(/\s+\^[^^]*\^$/, () => {});
    take(/\s+\[([^\]]+)\]$/, (inner) => {
      if (/^[A-Z0-9]{2,6}$/.test(inner)) bracketCode = inner;
      else defs.unshift(...parseCategoryList(inner));
    });
    take(/\s+#\s[^#]*$/, () => {});
    take(/\s+#!?([^#\s][^#]*)$/, (tag) => defs.unshift({ name: tag.trim(), inDeck: true, inPrice: true }));
  }
  const printing = /^(.+?)\s+(?:\(([A-Za-z0-9]{2,6})\)|\[([A-Z0-9]{2,6})\])(?:\s+([^\s()[\]]+))?$/.exec(rest);
  // Set codes are all capitals or all small. "(Rank)" is part of a card's name.
  const partOfName = printing?.[2] && !printing[4] && /[a-z]/.test(printing[2]) && /[A-Z]/.test(printing[2]);
  if (printing && !partOfName) {
    rest = printing[1]!;
    set = printing[2] ?? printing[3];
    collectorNumber = printing[4];
    if (bracketCode) defs.unshift({ name: bracketCode, inDeck: true, inPrice: true });
  } else set ??= bracketCode;

  const split = boardFromCategories(defs.map((def) => def.name));
  const name = rest.trim().replace(/\s+/g, " ");
  return {
    qty,
    name,
    foil,
    categories: split.categories,
    defs: defs.filter((def) => split.categories.includes(def.name)),
    ...((board ?? split.board) && { board: board ?? split.board }),
    ...(set && { set: set.toLowerCase() }),
    ...(collectorNumber && { collectorNumber }),
    ...(!name ? { error: "The card name is missing." } : error && { error }),
  };
}

const count = (lines: readonly ParsedLine[]) => lines.reduce((sum, line) => sum + (line.qty ?? 0), 0);

export function parseText(text: string): ParsedDeck {
  const lines: (ParsedLine & { readonly block: number; readonly companion?: boolean })[] = [];
  const defs = new Map<string, CategoryDef>();
  let name: string | undefined;
  let format: ParsedDeck["format"];
  let section: Section = "main";
  let companion = false;
  let heading: string | null = null;
  let anyHeader = false;
  let about = false;
  let block = 0;
  let cardsInBlock = 0;
  let tokens = 0;

  text.split(/\r\n|\r|\n/).forEach((raw, index) => {
    const core = raw.replace(/\s+/g, " ").trim();
    if (core.length > MAX_LINE) {
      lines.push({ line: index + 1, raw: `${core.slice(0, MAX_LINE)}...`, qty: 1, name: "", foil: false, board: "main", categories: [], error: "This line is too long to be a card.", block });
      return;
    }
    if (!core) {
      if (cardsInBlock) {
        block += 1;
        cardsInBlock = 0;
        if (section === "commander") section = "main";
      }
      return;
    }
    const title = /^(?:\/\/\s*|#\s*)?(name|deck name|title|format)\s*:\s*(.+)$/i.exec(core) ?? (about ? /^(name)\s+(.+)$/i.exec(core) : null);
    if (title) {
      if (/format/i.test(title[1]!)) format = formatFromName(title[2]!);
      else name = title[2]!.trim();
      return;
    }
    if (/^about$/i.test(core)) {
      about = true;
      return;
    }
    const nextSection = parseSectionHeader(core);
    if (nextSection) {
      section = nextSection;
      companion = /^\W*companion/i.test(core);
      heading = null;
      anyHeader = true;
      cardsInBlock = 0;
      return;
    }
    if (!/[\p{L}\p{N}]/u.test(core)) return;
    const category = parseCategoryHeader(core);
    if (category) {
      if (section === "commander") section = "main";
      heading = words(category).every((word) => TYPES.has(word)) ? null : category;
      anyHeader = true;
      return;
    }
    if (/^(?:\/\/|#)/.test(core)) return;
    if (section === "tokens") {
      tokens += 1;
      return;
    }
    const { board, defs: found, categories, ...card } = parseCardText(core);
    for (const def of found) if (!defs.has(def.name)) defs.set(def.name, def);
    const own = categories.length || !heading ? categories : [heading];
    lines.push({ line: index + 1, raw: core, ...card, categories: own, board: board ?? section, block, companion });
    cardsInBlock += 1;
  });

  // Without headers, a blank line is what sets the sideboard or the commander apart.
  const marked = anyHeader || lines.some((line) => line.board !== "main");
  // Arena lists a companion under its own heading and again in the sideboard.
  const twice = (line: ParsedLine) => lines.some((other) => !other.companion && other.board === "side" && other.name === line.name);
  let parsed: ParsedLine[] = lines.filter((line) => !(line.companion && twice(line))).map(({ block: _, companion: __, ...line }) => line);
  if (!marked && new Set(lines.map((line) => line.block)).size === 2) {
    const first = lines.filter((line) => line.block === lines[0]!.block);
    const second = lines.filter((line) => line.block !== lines[0]!.block);
    const [a, b] = [count(first), count(second)];
    const aside: [readonly ParsedLine[], Board] | null =
      a <= 2 && b >= 58 ? [first, "commander"] : b <= 2 && a >= 98 && a + b === 100 ? [second, "commander"] : a >= 40 && b <= 15 ? [second, "side"] : null;
    if (aside) {
      const numbers = new Set(aside[0].map((line) => line.line));
      parsed = parsed.map((line) => (numbers.has(line.line) ? { ...line, board: aside[1] } : line));
    }
  }
  return {
    ...(name && { name }),
    ...(format && { format }),
    lines: parsed,
    detected: about || (/^Deck$/m.test(text) && lines.some((line) => line.collectorNumber)) ? "Arena list" : defs.size ? "Archidekt list" : "Card list",
    categories: [...defs.values()],
    notes: tokens ? [`Left out ${plural(tokens, "token line")}. Tokens are added for you in a game.`] : [],
  };
}
