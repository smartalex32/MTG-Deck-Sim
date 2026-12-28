import type { CardData } from "../cards/types.ts";
import { isBasicLand } from "../cards/classify.ts";
import type { CardStore } from "../cards/store.ts";
import type { CardMatch, CardMiss, CardRef } from "../cards/scryfall.ts";
import type { Board, CategoryDef, Deck, FormatId, UnresolvedLine } from "./types.ts";
import { addCard, canBeCommander, createDeck, newId, resolveUnresolved } from "./model.ts";
import { boardFromCategories, type ParsedDeck, type ParsedLine } from "./parsed.ts";
import { parseCategoryList, parseText } from "./parse-text.ts";
import { asFormat, isObject, readDeckFile } from "./json.ts";
import { normalizeArchidekt, normalizeMoxfield, readRemoteDeck } from "./remote.ts";

export type { ParsedDeck, ParsedLine } from "./parsed.ts";
export { fetchDeckUrl, parseDeckUrl } from "./remote.ts";

/* ---------- CSV and TSV ---------- */

function splitRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === delimiter || char === "\n") {
      rows.at(-1)!.push(cell);
      cell = "";
      if (char === "\n") rows.push([]);
    } else cell += char;
  }
  rows.at(-1)!.push(cell);
  return rows.map((row) => row.map((value) => value.trim()));
}

/** Column names used by Archidekt, Moxfield, Deckbox, ManaBox, Dragon Shield and friends, best first. */
const COLUMNS = {
  qty: ["quantity", "count", "qty", "amount", "copies"],
  name: ["name", "card name", "card", "simple name"],
  set: ["set code", "edition code", "set", "edition", "expansion"],
  number: ["collector number", "card number", "collector #", "number"],
  id: ["scryfall id", "scryfallid", "scryfall_id"],
  foil: ["foil", "finish", "printing", "modifier"],
  categories: ["categories", "category", "tags", "tag"],
  board: ["board", "section", "zone", "sideboard"],
} as const;

const toBoard = (value: string): Board => {
  const key = value.toLowerCase();
  if (/^command/.test(key)) return "commander";
  if (/^(side|true|yes)/.test(key)) return "side";
  return /^(maybe|consider)/.test(key) ? "maybe" : "main";
};

function parseTable(text: string): ParsedDeck | null {
  const body = text.replace(/\r\n?/g, "\n").replace(/^sep=.\n/i, "").trim();
  const header = body.slice(0, body.indexOf("\n") + 1 || undefined);
  const delimiter = ["\t", ",", ";"].find((char) => header.includes(char));
  if (!delimiter) return null;
  const rows = splitRows(body, delimiter);
  const titles = rows[0]!.map((title) => title.toLowerCase());
  const column = (names: readonly string[]) => names.map((name) => titles.indexOf(name)).find((index) => index >= 0) ?? -1;
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([key, names]) => [key, column(names)])) as Record<keyof typeof COLUMNS, number>;
  if (at.name < 0 || titles.length < 2) return null;

  const defs = new Map<string, CategoryDef>();
  const lines = rows.slice(1).flatMap((row, i): ParsedLine[] => {
    if (row.every((value) => !value)) return [];
    const value = (key: keyof typeof COLUMNS) => row[at[key]] ?? "";
    const qty = value("qty") ? Number(value("qty")) : 1;
    const valid = Number.isInteger(qty) && qty >= 1 && qty <= 999;
    const listed = parseCategoryList(value("categories"), value("categories").includes(";") ? ";" : ",");
    const split = boardFromCategories(listed.map((category) => category.name));
    for (const category of listed) if (split.categories.includes(category.name) && !defs.has(category.name)) defs.set(category.name, category);
    const set = /^[A-Za-z0-9]{2,6}$/.test(value("set")) ? value("set").toLowerCase() : ""; // Longer values are set names.
    return [
      {
        line: i + 2,
        raw: row.join(delimiter === "\t" ? " " : `${delimiter} `),
        qty: valid ? qty : null,
        name: value("name"),
        ...(set && { set }),
        ...(set && value("number") && { collectorNumber: value("number") }),
        ...(value("id") && { printingId: value("id").toLowerCase() }),
        foil: /^(foil|etched|true|yes|1)\b/i.test(value("foil")),
        board: at.board >= 0 && value("board") ? toBoard(value("board")) : (split.board ?? "main"),
        categories: split.categories,
        ...(!value("name") ? { error: "The card name is missing." } : !valid && { error: "Use a whole number from 1 to 999." }),
      },
    ];
  });
  return { lines, detected: delimiter === "\t" ? "Table" : "CSV", categories: [...defs.values()], notes: [] };
}

/* ---------- Forge, MTGO and Cockatrice files ---------- */

function parseForge(text: string): ParsedDeck {
  let name: string | undefined;
  let board: Board | null = null;
  const lines: ParsedLine[] = [];
  let skipped = 0;
  text.split(/\r\n|\r|\n/).forEach((raw, i) => {
    const core = raw.trim();
    const section = /^\[(.+)\]$/.exec(core);
    if (section) {
      board = ({ commander: "commander", main: "main", sideboard: "side" } as Record<string, Board>)[section[1]!.toLowerCase()] ?? null;
      return;
    }
    const title = /^(?:name|title)=(.*)$/i.exec(core);
    if (title) name = title[1]!.trim();
    const card = /^(?:(\d+)x?\s+)?([^|]+)(?:\|([^|]*))?(?:\|(.*))?$/i.exec(core);
    if (!card || title || (!board && !card[1])) return;
    if (!board) {
      skipped += 1;
      return;
    }
    const qty = Number(card[1] ?? 1);
    const valid = qty >= 1 && qty <= 999;
    const foil = card[2]!.trim().endsWith("+");
    const number = /\[([^\]]+)\]/.exec(card[4] ?? "")?.[1]; // A bare number here is Forge's art index.
    lines.push({
      line: i + 1,
      raw: core,
      qty: valid ? qty : null,
      name: card[2]!.trim().replace(/\+$/, ""),
      ...(card[3] && { set: card[3].toLowerCase() }),
      ...(card[3] && number && { collectorNumber: number }),
      foil,
      board,
      categories: [],
      ...(!valid && { error: "Use a whole number from 1 to 999." }),
    });
  });
  return { ...(name && { name }), lines, detected: "Forge deck", categories: [], notes: skipped ? [`Left out ${skipped} avatar, plane or scheme ${skipped === 1 ? "line" : "lines"}.`] : [] };
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodeXml = (value: string) =>
  value.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, named) =>
    hex || dec ? String.fromCodePoint(Math.min(0x10ffff, parseInt(hex ?? dec, hex ? 16 : 10))) : (ENTITIES[named as string] ?? whole),
  );
const attributes = (tag: string) => Object.fromEntries([...tag.matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((match) => [match[1]!.toLowerCase(), decodeXml(match[2] ?? match[3] ?? "")]));

function xmlLine(tag: string, index: number, board: Board, fields: { qty?: string; name?: string; set?: string; number?: string; id?: string }): ParsedLine {
  const qty = Number(fields.qty ?? 1);
  const valid = Number.isInteger(qty) && qty >= 1 && qty <= 999;
  return {
    line: index + 1,
    raw: valid && fields.name ? `${qty} ${fields.name}` : tag,
    qty: valid ? qty : null,
    name: fields.name ?? "",
    ...(fields.set && { set: fields.set.toLowerCase() }),
    ...(fields.set && fields.number && { collectorNumber: fields.number }),
    ...(fields.id && { printingId: fields.id }),
    foil: false,
    board,
    categories: [],
    ...(!fields.name ? { error: "The card name is missing." } : !valid && { error: "Use a whole number from 1 to 999." }),
  };
}

function parseMtgoXml(text: string): ParsedDeck {
  const lines = [...text.matchAll(/<Cards\b[^>]*>/gi)].map(([tag], i) => {
    const attr = attributes(tag);
    return xmlLine(tag, i, attr.sideboard === "true" ? "side" : "main", { qty: attr.quantity, name: attr.name });
  });
  // MTGO keeps the commander in the sideboard.
  const total = (board: Board) => lines.filter((line) => line.board === board).reduce((sum, line) => sum + (line.qty ?? 0), 0);
  const led = total("main") >= 98 && total("side") <= 2 && total("main") + total("side") === 100;
  return { lines: led ? lines.map((line) => (line.board === "side" ? { ...line, board: "commander" as const } : line)) : lines, detected: "MTGO deck", categories: [], notes: [] };
}

function parseCockatrice(text: string): ParsedDeck {
  const name = decodeXml(/<deckname>([^<]*)<\/deckname>/i.exec(text)?.[1] ?? "").trim();
  const lines: ParsedLine[] = [];
  let tokens = 0;
  for (const [, zone, body] of text.matchAll(/<zone\s+name=["'](\w+)["'][^>]*>([^]*?)<\/zone>/gi)) {
    for (const [tag] of body!.matchAll(/<card\b[^>]*>/gi)) {
      const attr = attributes(tag);
      if (zone === "tokens") tokens += 1;
      else lines.push(xmlLine(tag, lines.length, zone === "side" ? "side" : "main", { qty: attr.number, name: attr.name, set: attr.setshortname, number: attr.collectornumber, id: attr.uuid }));
    }
  }
  return { ...(name && { name }), lines, detected: "Cockatrice deck", categories: [], notes: tokens ? [`Left out ${tokens} token ${tokens === 1 ? "line" : "lines"}. Tokens are added for you in a game.`] : [] };
}

/* ---------- detection ---------- */

function parseJson(text: string): ParsedDeck | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const decks = readDeckFile(raw);
  if (decks && !decks.length) return { lines: [], detected: "DeckLab file", categories: [], notes: ["There are no readable decks in this file."] };
  if (decks) return { ...(decks.length === 1 && { name: decks[0]!.name, format: decks[0]!.format }), lines: [], detected: decks.length === 1 ? "DeckLab deck" : "DeckLab library", categories: [], notes: [], decks };
  if (!isObject(raw)) return null;
  if (raw.decklab === "import") return readRemoteDeck(raw);
  if (Array.isArray(raw.cards) && "deckFormat" in raw) return normalizeArchidekt(raw);
  return isObject(raw.boards) ? normalizeMoxfield(raw) : null;
}

/** Works out what kind of list the text is and reads it. Every card line comes back, readable or not. */
export function importDecklist(source: string): ParsedDeck {
  const text = source.replace(/^\uFEFF/, "");
  const start = text.trimStart();
  if (/^[{[]\s*["{\]}]/.test(start)) {
    const parsed = parseJson(start);
    if (parsed) return parsed;
    if (start.startsWith("{")) return { lines: [], detected: "Unknown file", categories: [], notes: ["This JSON file is not a deck DeckLab can read."] };
  }
  if (/<cockatrice_deck\b/i.test(start)) return parseCockatrice(start);
  if (start.startsWith("<") && /<Cards\b/i.test(start)) return parseMtgoXml(start);
  // A typed list can use "[Main]" as a heading too. Forge always writes [metadata], or set codes after a bar.
  if (/^\[metadata\]\s*$/im.test(start) || (/^\[main\]\s*$/im.test(start) && /^\d+ [^|\n]+\|/m.test(start))) return parseForge(start);
  return parseTable(text) ?? parseText(text);
}

/* ---------- building ---------- */

export interface BuildOptions {
  readonly name?: string;
  readonly format?: FormatId;
  readonly signal?: AbortSignal;
}

export interface BuildResult {
  readonly deck: Deck;
  /** Commander picked for a list that did not mark one. Ask the player to confirm. */
  readonly guessedCommander: string | null;
  /** Misspelled names that were matched to a real card. */
  readonly corrected: readonly { readonly from: string; readonly to: string }[];
  readonly notes: readonly string[];
}

const totalOf = (lines: readonly { readonly qty: number }[]) => lines.reduce((sum, line) => sum + line.qty, 0);

function guessFormat(deck: Deck, lookup: CardStore["lookup"]): FormatId {
  const main = deck.entries.filter((entry) => entry.board === "main");
  const leaders = deck.entries.filter((entry) => entry.board === "commander");
  const lines = [...main, ...leaders, ...deck.unresolved.filter((line) => line.board === "main" || line.board === "commander")];
  const cards = main.flatMap((entry) => lookup(entry) ?? []);
  if (leaders.length) {
    const spell = leaders.some((entry) => /\b(Instant|Sorcery)\b/.test(lookup(entry)?.faces[0]!.typeLine ?? ""));
    return spell && totalOf(lines) <= 60 ? "oathbreaker" : "commander";
  }
  const repeats = main.filter((entry) => entry.qty > 1 && !(lookup(entry) && isBasicLand(lookup(entry)!)));
  if (totalOf(lines) >= 98 && repeats.length <= 1) return "commander";
  const order = ["standard", "pioneer", "modern", "pauper", "legacy", "vintage"] as const;
  return (cards.length && order.find((format) => cards.every((card) => /^(legal|restricted)$/.test(card.legalities[format] ?? "")))) || "casual";
}

/** The card most likely to lead an unmarked commander list. */
function guessCommander(deck: Deck, lookup: CardStore["lookup"], first: ReadonlySet<string>): string | null {
  const main = deck.entries.filter((entry) => entry.board === "main");
  const identity = new Set(main.flatMap((entry) => lookup(entry)?.colorIdentity ?? []));
  const candidates = main.flatMap((entry) => {
    const card = lookup(entry);
    const fits = card && entry.qty === 1 && canBeCommander(card, deck.format) && !/\bBackground\b/.test(card.faces[0]!.typeLine) && [...identity].every((color) => card.colorIdentity.includes(color));
    return fits ? [{ entry, card }] : [];
  });
  // Exports put the commander at the very top or bottom. Failing that, the most played one.
  const best = candidates.find(({ entry }) => first.has(entry.name)) ?? candidates.sort((a, b) => (a.card.edhrecRank ?? Infinity) - (b.card.edhrecRank ?? Infinity))[0];
  return best?.entry.id ?? null;
}

const refOf = (line: ParsedLine): CardRef => ({ name: line.name, ...(line.set && { set: line.set }), ...(line.collectorNumber && { collectorNumber: line.collectorNumber }) });

/** Finds the card for every readable line. */
export async function resolveLines(lines: readonly ParsedLine[], store: CardStore, signal?: AbortSignal): Promise<{ card(line: ParsedLine): CardData | undefined; match(line: ParsedLine): CardMatch | undefined; miss(line: ParsedLine): CardMiss | undefined }> {
  await store.ensure(lines.flatMap((line) => line.printingId ?? []));
  const byId = (line: ParsedLine) => (line.printingId ? store.get(line.printingId) : undefined);
  const refs = new Map(lines.filter((line) => !line.error && !byId(line)).map((line) => [line, refOf(line)]));
  const { matches, notFound } = await store.resolveNames([...refs.values()], signal);
  const key = (ref: CardRef) => JSON.stringify([ref.name.toLowerCase(), ref.set, ref.collectorNumber]);
  const found = new Map(matches.map((match) => [key(match.ref), match]));
  const missed = new Map(notFound.map((miss) => [key(miss.ref), miss]));
  const match = (line: ParsedLine) => (refs.has(line) ? found.get(key(refs.get(line)!)) : undefined);
  return {
    card: (line) => byId(line) ?? match(line)?.card,
    match,
    miss: (line) => (refs.has(line) ? missed.get(key(refs.get(line)!)) : undefined),
  };
}

export function unresolvedLine(line: ParsedLine, miss: CardMiss | undefined): UnresolvedLine {
  return {
    id: newId(),
    raw: line.raw,
    qty: line.qty ?? 1,
    query: line.name,
    board: line.board,
    categories: line.categories,
    reason: line.error ? "invalid" : (miss?.reason ?? "unknown"),
    suggestions: miss?.suggestions ?? [],
    ...(line.set && { set: line.set }),
    ...(line.collectorNumber && { collectorNumber: line.collectorNumber }),
    ...(line.printingId && { printingId: line.printingId }),
    ...(line.foil && { foil: true }),
  };
}

/** Turns a parsed list into a deck. Lines without a card are kept in `deck.unresolved`. */
export async function buildDeck(parsed: ParsedDeck, store: CardStore, options: BuildOptions = {}): Promise<BuildResult> {
  if (parsed.decks?.[0]) {
    const saved = parsed.decks[0];
    await store.ensureDeck(saved);
    return { deck: { ...saved, id: newId(), ...(options.name && { name: options.name }), ...(options.format && { format: options.format }) }, guessedCommander: null, corrected: [], notes: parsed.notes };
  }
  const found = await resolveLines(parsed.lines, store, options.signal);
  let deck = createDeck({ name: options.name || parsed.name || "Imported deck", description: parsed.description ?? "", categories: parsed.categories });
  const corrected = new Map<string, string>();
  for (const line of parsed.lines) {
    const card = line.error ? undefined : found.card(line);
    if (!card) {
      deck = { ...deck, unresolved: [...deck.unresolved, unresolvedLine(line, found.miss(line))] };
      continue;
    }
    if (found.match(line)?.how === "fuzzy") corrected.set(line.name, card.name);
    deck = addCard(deck, card, { qty: line.qty!, board: line.board, categories: line.categories, foil: line.foil });
  }

  deck = { ...deck, format: options.format ?? parsed.format ?? guessFormat(deck, store.lookup) };
  let guessedCommander: string | null = null;
  if (["commander", "brawl", "paupercommander"].includes(deck.format) && !deck.entries.some((entry) => entry.board === "commander") && deck.entries.length) {
    const ends = [parsed.lines[0], parsed.lines.at(-1)].flatMap((line) => (line && found.card(line)?.name) ?? []);
    const id = guessCommander(deck, store.lookup, new Set(ends));
    if (id) {
      guessedCommander = deck.entries.find((entry) => entry.id === id)!.name;
      deck = { ...deck, entries: deck.entries.map((entry) => (entry.id === id ? { ...entry, board: "commander" } : entry)) };
    }
  }
  return { deck, guessedCommander, corrected: [...corrected].map(([from, to]) => ({ from, to })), notes: parsed.notes };
}

/** Tries again to find cards that could not be looked up while offline. Returns the same deck when nothing changed. */
export async function retryOffline(deck: Deck, store: CardStore): Promise<Deck> {
  const waiting = deck.unresolved.filter((line) => line.reason === "offline" && line.query.trim());
  if (!waiting.length) return deck;
  const lines = new Map(waiting.map((line): [UnresolvedLine, ParsedLine] => [line, { ...line, line: 0, name: line.query, foil: line.foil ?? false }]));
  const found = await resolveLines([...lines.values()], store);
  let next = deck;
  for (const [line, parsed] of lines) {
    const card = found.card(parsed);
    const miss = found.miss(parsed);
    if (card) next = resolveUnresolved(next, line.id, card);
    else if (miss && miss.reason !== "offline")
      next = { ...next, unresolved: next.unresolved.map((item) => (item.id === line.id ? { ...item, reason: miss.reason, suggestions: miss.suggestions } : item)) };
  }
  return next;
}
