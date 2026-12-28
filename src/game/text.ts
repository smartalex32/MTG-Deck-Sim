// Reads characteristics from printed text. Best effort: it covers the common
// templates and stays silent on the rest, because players have the last word.
import type { CardFace } from "../cards/types.ts";
import { activeSeats, groupOf, opponentsOf } from "./presets.ts";
import { battlefield, cardAt, defOf, faceOf, handSize, isNew } from "./table.ts";
import type { Table, TableCard } from "./table.ts";
import type { CardDef, CardId, Seat, StackItem } from "./types.ts";

/* ---------- filters: "nonblack creature an opponent controls" ---------- */

export interface CardFilter {
  /** Any of these; each entry lists words that must all match. */
  readonly anyOf: readonly (readonly string[])[];
  readonly not: readonly string[];
  readonly controller: "any" | "you" | "opponent";
  readonly other: boolean;
  readonly minPower?: number;
  readonly maxPower?: number;
  readonly minCost?: number;
  readonly maxCost?: number;
  readonly keyword?: string;
  readonly withoutKeyword?: string;
}

const COLOR_WORDS: Readonly<Record<string, string>> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const PLAIN_WORDS = new Set(["permanent", "permanents", "card", "cards", "spell", "spells"]);
const NOT_A_TYPE = new Set([
  "of", "that", "with", "without", "it", "them", "they", "player", "players", "opponent", "opponents", "chosen", "at", "you", "your", "the",
  "this", "those", "target", "in", "from", "for", "name", "same", "different", "is", "was", "and", "random", "if", "it's", "that's", "instead", "until", "unless", "where", "named",
  "graveyard", "graveyards", "hand", "hands", "library", "player's", "opponent's",
]);

const filterCache = new Map<string, CardFilter | null>();

export function parseFilter(phrase: string): CardFilter | null {
  let filter = filterCache.get(phrase);
  if (filter === undefined) filterCache.set(phrase, (filter = readFilter(phrase)));
  return filter;
}

function readFilter(phrase: string): CardFilter | null {
  let rest = phrase.trim();
  const found: { -readonly [K in keyof CardFilter]?: CardFilter[K] } = {};
  const take = (pattern: RegExp, use: (m: RegExpMatchArray) => void) => {
    const m = rest.match(pattern);
    if (!m) return;
    rest = rest.replace(pattern, "").trim();
    use(m);
  };
  take(/^(?:up to one |one or more |each |all |target |a |an )+/, () => {});
  take(/^(?:another |other )(?:target )?/, () => (found.other = true));
  take(/ on the battlefield$/, () => {});
  take(/ (?:you don't control|an opponent controls|your opponents control|opponents control|(?:target|that|defending) (?:player|opponent) controls)$/, () => (found.controller = "opponent"));
  take(/ you control$/, () => (found.controller = "you"));
  take(/ with power (\d+) or (less|greater)$/, (m) => (m[2] === "less" ? (found.maxPower = Number(m[1])) : (found.minPower = Number(m[1]))));
  take(/ with (?:mana value|converted mana cost) (\d+) or (less|greater)$/, (m) => (m[2] === "less" ? (found.maxCost = Number(m[1])) : (found.minCost = Number(m[1]))));
  take(/ with (flying|reach|defender|trample|deathtouch|lifelink|menace|haste|vigilance|first strike)$/, (m) => (found.keyword = m[1]));
  take(/ without (flying|reach|defender|trample)$/, (m) => (found.withoutKeyword = m[1]));
  take(/ you control$/, () => (found.controller = "you"));
  const not: string[] = [];
  const anyOf: string[][] = [];
  for (const part of rest.split(/,? (?:and\/or|or|and) |, /)) {
    const words: string[] = [];
    for (const word of part.split(" ").filter(Boolean)) {
      if (PLAIN_WORDS.has(word)) continue;
      if (NOT_A_TYPE.has(word) || !/^[a-z'’-]+$/.test(word)) return null;
      if (word.startsWith("non") && word !== "non") not.push(word.slice(3).replace(/^-/, ""));
      else words.push(word);
    }
    anyOf.push(words);
  }
  return { anyOf, not, controller: "any", other: false, ...found };
}

function matchesWord(table: Table, card: TableCard, word: string): boolean {
  const color = COLOR_WORDS[word];
  if (color) return colorsOf(table, card).includes(color);
  switch (word) {
    case "tapped": return card.tapped;
    case "untapped": return !card.tapped;
    case "attacking": return card.attacking !== null;
    case "blocking": return card.blocking !== null;
    case "token": case "tokens": return card.isToken;
    case "commander": return card.isCommander;
    case "colorless": return colorsOf(table, card).length === 0;
    case "multicolored": return colorsOf(table, card).length > 1;
    case "historic": return ["artifact", "legendary", "saga"].some((t) => hasType(infoOf(table, card), t));
  }
  return hasType(infoOf(table, card), word);
}

function hasType(info: FaceInfo, word: string): boolean {
  if (info.types.has(word)) return true;
  if (info.keywords.has("changeling") && !CARD_TYPES.has(word.replace(/s$/, ""))) return true;
  if (word.endsWith("ies") && info.types.has(`${word.slice(0, -3)}y`)) return true;
  if (word.endsWith("ves") && info.types.has(`${word.slice(0, -3)}f`)) return true;
  return word.endsWith("s") && (info.types.has(word.slice(0, -1)) || (word.endsWith("es") && info.types.has(word.slice(0, -2))));
}
const CARD_TYPES = new Set(["creature", "artifact", "enchantment", "land", "planeswalker", "instant", "sorcery", "sorcerie", "battle", "legendary", "basic", "aura", "equipment", "vehicle", "snow", "token", "saga"]);

/** `seat` is "you" in the phrase. `self` is the card the text is on, for "other". */
export function matchesFilter(table: Table, seat: Seat, card: TableCard, filter: CardFilter, self?: CardId, printedOnly = false): boolean {
  if (filter.other && card.id === self) return false;
  if (filter.controller === "you" && card.controller !== seat) return false;
  if (filter.controller === "opponent" && groupOf(table, seat).includes(card.controller)) return false;
  if (filter.not.some((word) => matchesWord(table, card, word))) return false;
  if (!filter.anyOf.some((words) => words.every((word) => matchesWord(table, card, word)))) return false;
  if (filter.minPower !== undefined || filter.maxPower !== undefined) {
    const power = printedOnly ? Number(faceOf(table, card).power) : effectivePT(table, card)?.power;
    if (typeof power !== "number" || !(power >= (filter.minPower ?? -Infinity) && power <= (filter.maxPower ?? Infinity))) return false;
  }
  if (filter.minCost !== undefined || filter.maxCost !== undefined) {
    const cost = defOf(table, card)?.cmc ?? 0;
    if (cost < (filter.minCost ?? -Infinity) || cost > (filter.maxCost ?? Infinity)) return false;
  }
  const has = (keyword: string) => (printedOnly ? infoOf(table, card).keywords.has(keyword) : hasKeyword(table, card, keyword));
  if (filter.keyword && !has(filter.keyword)) return false;
  return !(filter.withoutKeyword && has(filter.withoutKeyword));
}

/** "creatures you control", "cards in your graveyard"... Null when not understood. */
export function countPhrase(table: Table, seat: Seat, phrase: string, self?: CardId): number | null {
  if (/^cards? in your hand$/.test(phrase)) return handSize(table.players[seat]);
  const grave = phrase.match(/^(.*?) ?\bcards? in (your graveyard|all graveyards)$/);
  const filter = parseFilter(grave ? grave[1] || "card" : phrase);
  if (!filter) return null;
  let total = 0;
  if (grave) {
    for (const player of grave[2] === "all graveyards" ? table.players : [table.players[seat]])
      for (const id of player.graveyard) if (matchesFilter(table, seat, table.cards[id], filter, self, true)) total++;
    return total;
  }
  if (!/you control$|on the battlefield$|opponents control$/.test(phrase)) return null;
  for (const card of battlefield(table)) if (matchesFilter(table, seat, card, filter, self, true)) total++;
  return total;
}

/* ---------- printed text, parsed once per face ---------- */

const KEYWORDS = [
  "flying", "first strike", "double strike", "deathtouch", "lifelink", "haste", "hexproof", "indestructible", "menace", "reach", "trample",
  "vigilance", "defender", "flash", "shroud", "fear", "intimidate", "shadow", "skulk", "horsemanship", "infect", "wither", "prowess", "changeling",
  "islandwalk", "swampwalk", "mountainwalk", "forestwalk", "plainswalk", "ward", "toxic", "convoke", "delve", "cascade", "storm", "split second",
  "protection", "exalted", "persist", "undying", "decayed", "annihilator", "flanking", "bushido", "poisonous", "myriad", "riot", "affinity", "improvise",
];
const KEYWORD_START = new RegExp(`^(${KEYWORDS.join("|")})\\b`);
const KEYWORD_ANYWHERE = new RegExp(`\\b(${KEYWORDS.join("|")})\\b`, "g");

export type Moment = "upkeep" | "draw" | "combat" | "end" | "attack" | "block" | "cast" | "landfall" | "enters" | "dies" | "chapter";

interface Trigger {
  readonly moment: Moment;
  /** Lowercase text between "whenever" and the first comma. For a chapter: its numbers. */
  readonly event: string;
  /** Lowercase effect, ready for the effect reader. */
  readonly effect: string;
  readonly text: string;
}

interface Boost {
  readonly power: number;
  readonly toughness: number;
  /** "for each ..." multiplier. */
  readonly per: string | null;
  readonly keywords: readonly string[];
  readonly protection: readonly string[];
  readonly base: readonly [number, number] | null;
  readonly cantAttack: boolean;
  readonly cantBlock: boolean;
  readonly staysTapped: boolean;
  readonly unblockable: boolean;
  /** Loses its own abilities. */
  readonly blank: boolean;
}

interface FaceInfo {
  /** Lowercase, reminder text removed, the card's own name written as "~". */
  readonly text: string;
  readonly lines: readonly string[];
  /** Original spelling of `lines`. */
  readonly printed: readonly string[];
  readonly types: ReadonlySet<string>;
  readonly keywords: ReadonlySet<string>;
  readonly protection: readonly string[];
  readonly toxic: number;
  readonly entersTapped: boolean;
  readonly cantAttack: boolean;
  readonly cantBlock: boolean;
  readonly unblockable: boolean;
  readonly attached: Boost | null;
  readonly statics: readonly (Boost & { readonly filter: CardFilter })[];
  readonly triggers: readonly Trigger[];
  /** Last chapter of a Saga, 0 for everything else. */
  readonly chapters: number;
}

const infoCache = new WeakMap<CardFace, FaceInfo>();

export function faceInfo(face: CardFace, def?: CardDef): FaceInfo {
  let info = infoCache.get(face);
  if (!info) infoCache.set(face, (info = readFace(face, def)));
  return info;
}

export function infoOf(table: Table, card: TableCard): FaceInfo {
  return faceInfo(faceOf(table, card), defOf(table, card));
}

export const isType = (table: Table, card: TableCard, type: string): boolean => infoOf(table, card).types.has(type);
export const isLandFace = (face: CardFace): boolean => faceInfo(face).types.has("land");

export function colorsOf(table: Table, card: TableCard): readonly string[] {
  if (card.faceDown) return [];
  return faceOf(table, card).colors ?? defOf(table, card)?.colors ?? [];
}

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export function readNumber(word: string, x = 0): number {
  if (word === "a" || word === "an") return 1;
  if (word === "x") return x;
  const index = NUMBER_WORDS.indexOf(word);
  return index >= 0 ? index : Number(word);
}

/** Lowercase, no reminder text, self references as "~". Line breaks stay. */
export function normalize(text: string, names: readonly string[] = []): string {
  let out = text.replace(/\([^)]*\)/g, "").replace(/−/g, "-").replace(/’/g, "'");
  for (const name of names) if (name) out = out.split(name).join("~");
  return out
    .toLowerCase()
    .replace(/\bthis (?:creature|land|artifact|enchantment|permanent|vehicle|equipment|aura|token|spell|card|planeswalker|saga|battle|siege)\b/g, "~")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function selfNames(name: string): string[] {
  const short = name.split(",")[0];
  return short === name || short.length < 3 ? [name] : [name, short];
}

function readFace(face: CardFace, def?: CardDef): FaceInfo {
  const printed: string[] = [];
  const lines: string[] = [];
  for (const line of face.oracleText.split("\n")) {
    const plain = line.replace(/\([^)]*\)/g, "").trim();
    if (!plain) continue;
    printed.push(plain);
    // Drop ability words such as "Landfall — " but keep chapter and mode marks.
    lines.push(normalize(plain, selfNames(face.name)).replace(/^[a-z][a-z' ]+ — (?=when|at the|if |~)/, ""));
  }
  const text = lines.join("\n");
  // Class levels and leveler creatures: what stands below the first level is not active yet.
  const gate = lines.findIndex((line) => /: level \d+$|^level \d/.test(line));
  const active = gate < 0 ? lines : lines.slice(0, gate);
  const types = new Set(face.typeLine.toLowerCase().split(/[\s—]+/).filter(Boolean));
  const keywords = new Set<string>();
  const protection: string[] = [];
  let toxic = 0;
  for (const line of active) {
    const parts = line.replace(/\.$/, "").split(/[,;] /);
    if (!parts.every((part) => KEYWORD_START.test(part) || (part.startsWith("from ") && line.startsWith("protection")))) continue;
    for (const part of parts) {
      const keyword = part.match(KEYWORD_START)?.[1];
      if (keyword) keywords.add(keyword);
      if (keyword === "protection" || part.startsWith("from ")) protection.push(...protectionsIn(part));
      if (keyword === "toxic" || keyword === "poisonous") toxic += Number(part.match(/\d+/)?.[0] ?? 0);
    }
  }
  // Data without rules text still lists its keywords.
  if (def?.faces.length === 1) for (const keyword of def.keywords) if (!text.includes(keyword.toLowerCase())) keywords.add(keyword.toLowerCase());

  const triggers = lines.flatMap((_, i) => (types.has("saga") ? readChapter(withChoices(lines, i), withChoices(printed, i)) : null) ?? readTriggers(withChoices(lines, i), withChoices(printed, i)));
  return {
    text, lines, printed, types, keywords, protection, toxic, triggers,
    entersTapped: /(?:^|[.\n] ?)~ enters(?: the battlefield)? tapped(?=\.|$|\n| with | and )/.test(text),
    cantAttack: /(?:^|[.\n] ?)~ can't attack(?: or block)?(?=\.|$|\n)/.test(text) || (keywords.has("defender") && !text.includes("didn't have defender")),
    cantBlock: /(?:^|[.\n] ?)~ can't (?:attack or )?block(?=\.|$|\n)/.test(text) || keywords.has("decayed"),
    unblockable: /(?:^|[.\n] ?)~ can't be blocked(?=\.|$|\n)/.test(active.join("\n")),
    attached: readAttached(active),
    statics: readStatics(active),
    chapters: Math.max(0, ...triggers.flatMap((trigger) => (trigger.moment === "chapter" ? trigger.event.split(" ").map(Number) : []))),
  };
}

const keywordsIn = (text: string): string[] => [...text.replace(/"[^"]*"/g, "").matchAll(KEYWORD_ANYWHERE)].map((m) => m[1]);
const protectionsIn = (text: string): string[] => [...text.matchAll(/\bfrom (everything|each color|all colors|[a-z]+)(?=[,.]| and |$)/g)].map((m) => m[1]);

const UNBLOCKABLE = /can't be blocked(?=[.,]|$|\n| and )/;

function readBoost(text: string): Boost {
  const pt = text.match(/\bgets? ([+-]\d+)\/([+-]\d+)(?: for each ([^.,]+))?/);
  const has = text.match(/\b(?:has|have|gains?) (?!base)([^.]+)/);
  const base = text.match(/base power and toughness (\d+)\/(\d+)/);
  return {
    power: Number(pt?.[1] ?? 0), toughness: Number(pt?.[2] ?? 0), per: pt?.[3]?.replace(/ and has .*/, "") ?? null,
    keywords: has ? keywordsIn(has[1]) : [],
    protection: has?.[1].includes("protection") ? protectionsIn(has[1]) : [],
    base: base ? [Number(base[1]), Number(base[2])] : null,
    cantAttack: text.includes("can't attack"),
    cantBlock: /can't (?:attack or )?block\b/.test(text),
    staysTapped: text.includes("doesn't untap during"),
    unblockable: UNBLOCKABLE.test(text),
    blank: /loses all (?:other )?abilities/.test(text),
  };
}

function readAttached(lines: readonly string[]): Boost | null {
  const boosts = lines
    .flatMap((line) => (/^(?:enchanted|equipped) (?:creature|permanent|land|artifact)\b/.test(line) ? [line] : []))
    .map(readBoost);
  if (boosts.length === 0) return null;
  return boosts.reduce((a, b) => ({
    power: a.power + b.power, toughness: a.toughness + b.toughness, per: a.per ?? b.per, keywords: [...a.keywords, ...b.keywords], protection: [...a.protection, ...b.protection], base: a.base ?? b.base,
    cantAttack: a.cantAttack || b.cantAttack, cantBlock: a.cantBlock || b.cantBlock, staysTapped: a.staysTapped || b.staysTapped, unblockable: a.unblockable || b.unblockable, blank: a.blank || b.blank,
  }));
}

function readStatics(lines: readonly string[]): (Boost & { filter: CardFilter })[] {
  return lines.flatMap((line) => {
    if (/until end of turn|as long as|\bif\b/.test(line)) return [];
    const m = line.match(/^((?:all |each |other )?[a-z' -]*?(?:creatures?|you control|[a-z]+s)(?: you control| your opponents control)?) (?:gets?|have|has) /);
    if (!m || /~|enchanted|equipped/.test(m[1])) return [];
    const filter = parseFilter(m[1]);
    return filter ? [{ ...readBoost(line.slice(m[1].length)), filter }] : [];
  });
}

const STEP_EVENTS: readonly [Moment, RegExp][] = [
  ["upkeep", /\bupkeep$/], ["draw", /\bdraw step$/], ["combat", /\bcombat\b/], ["end", /\bend step$/],
];

/** A line that ends in "choose one —" together with the choices below it. */
function withChoices(lines: readonly string[], at: number): string {
  let end = at + 1;
  if (lines[at].endsWith("—")) while (lines[end]?.startsWith("•")) end++;
  return lines.slice(at, end).join("\n");
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
export const CHAPTER = /^([ivx]+(?:, [ivx]+)*) — /i;

function readChapter(line: string, text: string): Trigger[] | null {
  const marks = text.match(CHAPTER)?.[1];
  return marks ? [{ moment: "chapter", event: marks.split(", ").map((mark) => ROMAN.indexOf(mark) + 1).join(" "), effect: line.replace(CHAPTER, ""), text }] : null;
}

function readTriggers(line: string, text: string): Trigger[] {
  const comma = line.indexOf(", ");
  const head = line.match(/^(at the beginning of|when|whenever) /);
  if (!head || comma < 0) return [];
  const event = line.slice(head[0].length, comma);
  const effect = line.slice(comma + 2);
  const moments: Moment[] = [];
  if (head[1] === "at the beginning of") {
    const step = STEP_EVENTS.find(([, pattern]) => pattern.test(event));
    if (step) moments.push(step[0]);
  } else {
    if (/\battacks?\b/.test(event)) moments.push("attack");
    if (/\bblocks?\b/.test(event)) moments.push("block");
    if (/\bcasts?\b/.test(event)) moments.push("cast");
    if (/\bdies\b|put into a graveyard from the battlefield/.test(event)) moments.push("dies");
    if (/\benters?\b/.test(event)) moments.push(/^(?:a|another|one or more) (?:nontoken )?lands?\b/.test(event) ? "landfall" : "enters");
  }
  return moments.map((moment) => ({ moment, event, effect, text }));
}

export const entersTapped = (face: CardFace): boolean => faceInfo(face).entersTapped;

/** Counters it enters with, from fixed numbers, X, loyalty, defense and Saga chapters. */
export function entersWith(face: CardFace, x = 0): Record<string, number> {
  const { text, types } = faceInfo(face);
  const counters: Record<string, number> = {};
  const starting = (value: string | undefined) => (value?.toLowerCase() === "x" ? x : Number(value) || 0);
  if (types.has("planeswalker") && face.loyalty) counters.Loyalty = starting(face.loyalty);
  if (types.has("battle") && face.defense) counters.Defense = starting(face.defense);
  if (types.has("saga")) counters.Lore = 1;
  const m = text.match(/(?:^|[.\n] ?)~ enters(?: the battlefield)?(?: tapped)? with (\w+) ([+-]\d\/[+-]\d|[a-z ]+?) counters? on it(?=\.|$|\n)/);
  if (m) {
    const amount = readNumber(m[1], x);
    if (amount > 0) counters[m[2].replace(/^[a-z]/, (c) => c.toUpperCase())] = amount;
  }
  for (const name of Object.keys(counters)) if (counters[name] <= 0) delete counters[name];
  return counters;
}

/* ---------- characteristics on the table ---------- */

interface Derived {
  /** Permanents that change others. */
  sources: TableCard[] | null;
  readonly pt: Map<CardId, PowerToughness | null>;
  readonly keywords: Map<CardId, ReadonlySet<string>>;
  readonly restrictions: Map<CardId, Restrictions>;
}
const derivedCache = new WeakMap<object, Derived>();

/** Results worth keeping. Only for views: they never change, a state may be halfway through an action. */
function derived(table: Table): Derived | null {
  if (!("viewer" in table)) return null;
  let found = derivedCache.get(table);
  if (!found) derivedCache.set(table, (found = { sources: null, pt: new Map(), keywords: new Map(), restrictions: new Map() }));
  return found;
}

/** The table as it is this instant, so that work over every permanent is only done once. Do not keep it. */
export const frozen = (table: Table): Table => ("viewer" in table ? table : Object.assign({ viewer: null }, table));

function remember<T>(cache: Map<CardId, T> | undefined, card: TableCard, work: () => T): T {
  if (cache?.has(card.id)) return cache.get(card.id)!;
  const value = work();
  cache?.set(card.id, value);
  return value;
}

function boostSources(table: Table): TableCard[] {
  const cache = derived(table);
  if (cache?.sources) return cache.sources;
  const sources = battlefield(table).filter((card) => {
    if (card.faceDown || card.phasedOut) return false;
    const info = infoOf(table, card);
    return info.statics.length > 0 || (info.attached !== null && card.attachedTo !== null);
  });
  if (cache) cache.sources = sources;
  return sources;
}

function boostsOn(table: Table, card: TableCard): { boost: Boost; times: number }[] {
  const out: { boost: Boost; times: number }[] = [];
  for (const source of boostSources(table)) {
    const info = infoOf(table, source);
    const add = (boost: Boost) => out.push({ boost, times: boost.per ? countPhrase(table, source.controller, boost.per, source.id) ?? 0 : 1 });
    if (info.attached && source.attachedTo === card.id) add(info.attached);
    for (const boost of info.statics) if (matchesFilter(table, source.controller, card, boost.filter, source.id, true)) add(boost);
  }
  return out;
}

interface PowerToughness {
  /** Null when the printed "*" could not be worked out. */
  readonly power: number | null;
  readonly toughness: number | null;
}

interface Restrictions {
  readonly cantAttack: boolean;
  readonly cantBlock: boolean;
  readonly staysTapped: boolean;
  readonly unblockable: boolean;
}

/** Null for cards that have no power and toughness. */
export function effectivePT(table: Table, card: TableCard): PowerToughness | null {
  return remember(derived(table)?.pt, card, () => computePT(table, card));
}

function computePT(table: Table, card: TableCard): PowerToughness | null {
  const face = faceOf(table, card);
  let power: number | null = 0;
  let toughness: number | null = 0;
  let exists = false;
  if (face.power !== undefined && face.toughness !== undefined) {
    exists = true;
    [power, toughness] = printedPT(table, card, face);
  }
  for (const [name, count] of Object.entries(card.counters)) {
    const m = name.match(/^([+-]\d+)\/([+-]\d+)$/);
    if (!m) continue;
    exists = true;
    if (power !== null) power += Number(m[1]) * count;
    if (toughness !== null) toughness += Number(m[2]) * count;
  }
  if (card.pumpP !== 0 || card.pumpT !== 0) exists = true;
  if (!exists) return null;
  if (power !== null) power += card.pumpP;
  if (toughness !== null) toughness += card.pumpT;
  if (card.zone !== "battlefield") return { power, toughness };
  for (const { boost, times } of boostsOn(table, card)) {
    if (boost.base) {
      power = (power ?? 0) - (Number(face.power) || 0) + boost.base[0];
      toughness = (toughness ?? 0) - (Number(face.toughness) || 0) + boost.base[1];
    }
    if (power !== null) power += boost.power * times;
    if (toughness !== null) toughness += boost.toughness * times;
  }
  return { power, toughness };
}

function printedPT(table: Table, card: TableCard, face: CardFace): [number | null, number | null] {
  const power = Number(face.power);
  const toughness = Number(face.toughness);
  if (Number.isFinite(power) && Number.isFinite(toughness)) return [power, toughness];
  const m = infoOf(table, card).text.match(/~'s (power and toughness are each|power is|toughness is) equal to (?:the number of )?([^.\n]+?)(?: and its toughness is equal to that number plus (\d+))?(?:\.|$|\n)/);
  const count = m ? countPhrase(table, card.controller, m[2], card.id) : null;
  if (!m || count === null) return [Number.isFinite(power) ? power : null, Number.isFinite(toughness) ? toughness : null];
  return [Number.isFinite(power) ? power : count, Number.isFinite(toughness) ? toughness : count + Number(m[3] ?? 0)];
}

export function hasKeyword(table: Table, card: TableCard, keyword: string): boolean {
  return keywordsOf(table, card).has(keyword.toLowerCase());
}

/** Every keyword this permanent has now, lowercase. */
export function keywordsOf(table: Table, card: TableCard): ReadonlySet<string> {
  return remember(derived(table)?.keywords, card, () => {
    const boosts = card.zone === "battlefield" ? boostsOn(table, card) : [];
    const all = new Set(boosts.some(({ boost }) => boost.blank) ? [] : infoOf(table, card).keywords);
    for (const name in card.counters) all.add(name.toLowerCase());
    for (const { boost } of boosts) for (const keyword of boost.keywords) all.add(keyword);
    return all;
  });
}

/** What this permanent has protection from: "black", "everything", "artifacts"... */
export function protectionsOf(table: Table, card: TableCard): string[] {
  const boosts = boostsOn(table, card).map(({ boost }) => boost);
  return [...(boosts.some((boost) => boost.blank) ? [] : infoOf(table, card).protection), ...boosts.flatMap((boost) => boost.protection)];
}

/** What rules text forbids this permanent to do, or others to do to it. */
export function restrictions(table: Table, card: TableCard): Restrictions {
  return remember(derived(table)?.restrictions, card, () => {
    const info = infoOf(table, card);
    const out = { cantAttack: info.cantAttack, cantBlock: info.cantBlock, staysTapped: info.text.includes("~ doesn't untap during your untap step"), unblockable: info.unblockable };
    for (const { boost } of boostsOn(table, card)) {
      out.cantAttack ||= boost.cantAttack;
      out.cantBlock ||= boost.cantBlock;
      out.staysTapped ||= boost.staysTapped;
      out.unblockable ||= boost.unblockable;
    }
    return out;
  });
}

/** Summoning sick: cannot attack or use {T} abilities. */
export function isSick(table: Table, card: TableCard): boolean {
  return isNew(table, card) && isType(table, card, "creature") && !hasKeyword(table, card, "haste");
}

/* ---------- trigger reminders ---------- */

export interface Reminder {
  readonly cardId: CardId;
  readonly text: string;
  readonly controller: Seat;
  /** Lowercase effect part, for the effect reader. */
  readonly effect: string;
  /** Who "that player" is: whose step it is, who cast the spell, whose permanent it was. */
  readonly player?: Seat;
}

/**
 * Abilities on the table that probably trigger now. For "enters", "dies", "landfall"
 * and "cast", `subject` is the card it happened to. For "chapter" it is the Saga.
 */
export function triggers(table: Table, moment: Moment, subject?: CardId): Reminder[] {
  const top = table.stack[table.stack.length - 1];
  const subjectCard = cardAt(table, subject ?? (moment === "cast" ? top?.cardId : undefined));
  const spell = moment === "cast" ? table.stack.find((item) => item.kind === "spell" && item.cardId === subjectCard?.id) : undefined;
  const player = moment === "upkeep" || moment === "draw" || moment === "combat" || moment === "end" ? table.active : moment === "attack" || moment === "block" ? undefined : spell?.controller ?? subjectCard?.controller;
  const out: Reminder[] = [];
  const read = (card: TableCard) => {
    if (card.faceDown || card.phasedOut) return;
    for (const trigger of infoOf(table, card).triggers) {
      if (trigger.moment === moment && happens(table, card, trigger, subjectCard, spell)) {
        out.push({ cardId: card.id, text: trigger.text, controller: card.controller, effect: trigger.effect, player });
      }
    }
  };
  for (const card of battlefield(table)) read(card);
  if (subjectCard && subjectCard.zone !== "battlefield") read(subjectCard);
  return out;
}

const SPELL_FROM = /\bfrom (anywhere other than )?(?:(?:a|an opponent's|your|their) )?(hand|graveyard|exile|library|command zone)\b/;

/** Whether a spell came from where "from a graveyard" asks for. Unknown counts as yes. */
function castFrom(event: string, spell?: StackItem): boolean {
  const m = event.match(SPELL_FROM);
  return !m || !spell?.from || (spell.from === m[2].replace(" zone", "")) !== Boolean(m[1]);
}

function happens(table: Table, card: TableCard, { moment, event }: Trigger, subject?: TableCard, spell?: StackItem): boolean {
  const you = card.controller;
  switch (moment) {
    case "upkeep": case "draw": case "combat": case "end": {
      const active = activeSeats(table);
      if (/\byour\b/.test(event)) return active.includes(you);
      if (/opponent's/.test(event)) return active.some((seat) => opponentsOf(table, you).includes(seat));
      if (/enchanted (?:creature|permanent)'s controller/.test(event)) return active.includes(cardAt(table, card.attachedTo)?.controller ?? -1);
      return true;
    }
    case "cast": {
      if (!subject || !castFrom(event, spell)) return false;
      const m = event.match(/^(you|a player|any player|an opponent) casts? (.*?spells?(?: with (?:mana value|power) \d+ or (?:less|greater))?)(?: |$)/);
      if (!m) return event.includes("~") && subject.id === card.id;
      if (subject.id === card.id) return false; // a permanent spell does not see itself being cast
      if (m[1] === "you" && subject.controller !== you) return false;
      if (m[1] === "an opponent" && !opponentsOf(table, you).includes(subject.controller)) return false;
      const filter = parseFilter(m[2].replace(/^your (?:first|second|third) /, ""));
      return filter !== null && matchesFilter(table, you, subject, filter, card.id);
    }
    case "attack": {
      const attackers = subject ? [subject] : battlefield(table).filter((c) => c.attacking);
      if (/^you attack/.test(event)) return attackers.some((c) => c.controller === you);
      return attackers.some((c) => isSubject(table, card, event.replace(/ (?:enters (?:or )?)?attacks?.*/, ""), c));
    }
    case "block": {
      const blockers = subject ? [subject] : battlefield(table).filter((c) => c.blocking);
      return blockers.some((c) => isSubject(table, card, event.replace(/ (?:attacks? or )?blocks?\b.*/, ""), c));
    }
    case "chapter": return (!subject || subject.id === card.id) && event.split(" ").includes(String(card.counters.Lore ?? 0));
    default: {
      const phrase = event.replace(/ (?:enters?|dies|attacks|is put into|are put into)\b.*/, "") + (/under your control/.test(event) ? " you control" : "");
      return subject !== undefined && isSubject(table, card, phrase, subject);
    }
  }
}

function isSubject(table: Table, card: TableCard, phrase: string, subject: TableCard): boolean {
  if (phrase.startsWith("~")) {
    if (subject.id === card.id) return true;
    const other = phrase.match(/^~ (?:or|and) (another .*)/);
    return other !== null && isSubject(table, card, other[1], subject);
  }
  if (/^(?:enchanted|equipped) /.test(phrase)) return card.attachedTo === subject.id;
  const filter = parseFilter(phrase);
  return filter !== null && matchesFilter(table, card.controller, subject, filter, card.id);
}
