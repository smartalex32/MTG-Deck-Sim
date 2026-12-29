// Reads characteristics from printed text. Best effort: it covers the common
// templates and stays silent on the rest, because players have the last word.
import type { CardFace } from "../cards/types.ts";
import { counterName } from "./counter-names.ts";
import { activeSeats, groupOf, livingOpponents, opponentsOf } from "./presets.ts";
import { battlefield, cardAt, defOf, faceOf, handSize, isNew } from "./table.ts";
import type { Table, TableCard } from "./table.ts";
import type { CardDef, CardId, EventKind, GameEvent, Seat, StackItem, TargetRef } from "./types.ts";

/* ---------- filters: "nonblack creature an opponent controls" ---------- */

export interface CardFilter {
  /** Any of these; each entry lists words that must all match. */
  readonly anyOf: readonly (readonly string[])[];
  readonly not: readonly string[];
  readonly controller: "any" | "you" | "opponent";
  readonly other: boolean;
  readonly chosen?: boolean;
  readonly counter?: "any" | "+1/+1";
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
  let rest = phrase.trim().replace(/^(non[a-z-]+), (?=non)/, "$1 ");
  const found: { -readonly [K in keyof CardFilter]?: CardFilter[K] } = {};
  const take = (pattern: RegExp, use: (m: RegExpMatchArray) => void) => {
    const m = rest.match(pattern);
    if (!m) return;
    rest = rest.replace(pattern, "").trim();
    use(m);
  };
  take(/^(?:up to one |one or more |each |all |target |a |an )+/, () => {});
  take(/^(?:another |other )(?:target )?/, () => (found.other = true));
  if (/^(?:(?:creature )?spell|creatures?(?: you control)?) of the chosen type$/.test(rest)) take(/ of the chosen type$/, () => (found.chosen = true));
  take(/ with (?:a )?(\+1\/\+1 )?counters? on (?:it|them)$/, (m) => (found.counter = m[1] ? "+1/+1" : "any"));
  take(/ on the battlefield$/, () => {});
  take(/ (?:you don't control|an opponent controls|your opponents control|opponents control|(?:target|that|defending) (?:player|opponent) controls)$/, () => (found.controller = "opponent"));
  take(/ you control$/, () => (found.controller = "you"));
  take(/ with power (\d+) or (less|greater)$/, (m) => (m[2] === "less" ? (found.maxPower = Number(m[1])) : (found.minPower = Number(m[1]))));
  take(/ with mana value (\d+)$/, (m) => (found.minCost = found.maxCost = Number(m[1])));
  take(/ with (?:mana value|converted mana cost) (\d+) or (less|greater)$/, (m) => (m[2] === "less" ? (found.maxCost = Number(m[1])) : (found.minCost = Number(m[1]))));
  take(/ with (flying|reach|defender|trample|deathtouch|lifelink|menace|haste|vigilance|first strike)$/, (m) => (found.keyword = m[1]));
  take(/ without (flying|reach|defender|trample)$/, (m) => (found.withoutKeyword = m[1]));
  take(/ you control$/, () => (found.controller = "you"));
  const not: string[] = [];
  const anyOf: string[][] = [];
  for (const part of rest.split(/,? (?:and\/or|or|and) |, /)) {
    const words: string[] = [];
    for (const word of part.split(" ").filter(Boolean)) {
      if ((word === "permanent" || word === "permanents") && /\b(?:cards?|spells?)\b/.test(part)) {
        not.push("instant", "sorcery");
        continue;
      }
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
  return hasType(infoOf(table, card), word) || (/^(?:plains|islands?|swamps?|mountains?|forests?)$/.test(word) && isType(table, card, word === "plains" ? word : word.replace(/s$/, "")));
}

function hasType(info: FaceInfo, word: string): boolean {
  if (info.types.has(word)) return true;
  if (info.keywords.has("changeling") && !CARD_TYPES.has(word.replace(/s$/, ""))) return true;
  if (word.endsWith("ies") && info.types.has(`${word.slice(0, -3)}y`)) return true;
  if (word.endsWith("ves") && info.types.has(`${word.slice(0, -3)}f`)) return true;
  return word.endsWith("s") && (info.types.has(word.slice(0, -1)) || (word.endsWith("es") && info.types.has(word.slice(0, -2))));
}
const CARD_TYPES = new Set(["creature", "artifact", "enchantment", "land", "planeswalker", "instant", "sorcery", "sorcerie", "battle", "legendary", "basic", "aura", "equipment", "vehicle", "snow", "token", "saga"]);

/** A type chosen on entry is a subtype, never a card type or a color. */
export function creatureTypes(face: CardFace): string[] {
  if (!faceInfo(face).types.has("creature")) return [];
  const words = face.typeLine.split(" — ")[1]?.toLowerCase() ?? "";
  return words.match(/time lord|[a-z'-]+/g) ?? [];
}

function hasCreatureType(table: Table, card: TableCard, type: string): boolean {
  const info = infoOf(table, card);
  return info.keywords.has("changeling") || creatureTypes(faceOf(table, card)).includes(type)
    || (card.chosenType === type && info.lines.includes("~ is the chosen type in addition to its other types."));
}

/** `seat` is "you" in the phrase. `self` is the card the text is on, for "other". */
export function matchesFilter(table: Table, seat: Seat, card: TableCard, filter: CardFilter, self?: CardId, printedOnly = false): boolean {
  if (filter.other && card.id === self) return false;
  if (filter.counter && !(filter.counter === "any" ? Object.values(card.counters).some((n) => n > 0) : card.counters[filter.counter] > 0)) return false;
  if (filter.chosen) {
    const type = cardAt(table, self)?.chosenType;
    if (!type || !hasCreatureType(table, card, type)) return false;
  }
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
  const onSource = phrase.match(/^(?:(\+1\/\+1|[a-z]+) )?counters? on ~$/);
  if (onSource) {
    const counters = cardAt(table, self)?.counters;
    return !counters ? null : onSource[1] ? counters[counterName(onSource[1])] ?? 0 : Object.values(counters).reduce((a, b) => a + b, 0);
  }
  if (/^(?:instant and sorcery )?spells? you've cast this turn$/.test(phrase)) {
    const prefix = phrase.startsWith("instant") ? `spellValue:${seat}:instantOrSorcery:` : `spellValue:${seat}:`;
    return table.handled?.filter((key) => key.startsWith(prefix)).length ?? 0;
  }
  if (phrase === "attacking creature") return battlefield(table).filter((c) => !c.phasedOut && c.attacking && isType(table, c, "creature")).length;
  if (phrase === "your life total") return table.players[seat].life;
  if (phrase === "experience counter you have" || phrase === "experience counters you have") return table.players[seat].counters.Experience ?? 0;
  if (/^times? you've cast (?:your|a) commander from the command zone this game$/.test(phrase)) {
    return table.commandZoneCasts?.[seat] ?? Object.values(table.cards).reduce((n, card) => n + (card.isCommander && card.owner === seat ? card.commanderCasts : 0), 0);
  }
  if (phrase === "color among permanents you control" || phrase === "colors among permanents you control") {
    return new Set(table.players[seat].battlefield.flatMap((id) => table.cards[id].phasedOut ? [] : colorsOf(table, table.cards[id]))).size;
  }
  if (/^card types? among cards in (?:your graveyard|all graveyards)$/.test(phrase)) {
    const types = new Set<string>();
    for (const player of phrase.endsWith("all graveyards") ? table.players : [table.players[seat]]) {
      for (const id of player.graveyard) for (const type of infoOf(table, table.cards[id]).types) {
        if (/^(?:artifact|battle|creature|enchantment|instant|kindred|land|planeswalker|sorcery)$/.test(type)) types.add(type);
      }
    }
    return types.size;
  }
  if (phrase.startsWith("twice the number of ")) {
    const n = countPhrase(table, seat, phrase.slice("twice the number of ".length), self);
    return n === null ? null : n * 2;
  }
  const grave = phrase.match(/^(.*?) ?\bcards? in (your graveyard|your opponents' graveyards|all graveyards)$/);
  const filter = parseFilter(grave ? grave[1] || "card" : phrase);
  if (!filter) return null;
  let total = 0;
  if (grave) {
    const players = grave[2] === "all graveyards" ? table.players : grave[2] === "your graveyard" ? [table.players[seat]] : livingOpponents(table, seat).map((other) => table.players[other]);
    for (const player of players)
      for (const id of player.graveyard) if (matchesFilter(table, seat, table.cards[id], filter, self, true)) total++;
    return total;
  }
  if (!/you control(?: with (?:defender|flying|trample|vigilance|(?:a )?(?:\+1\/\+1 )?counters? on (?:it|them)))?$|on the battlefield$|opponents control$/.test(phrase)) return null;
  for (const card of battlefield(table)) if (!card.phasedOut && matchesFilter(table, seat, card, filter, self, true)) total++;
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

export type Moment = "upkeep" | "draw" | "combat" | "end" | "attack" | "block" | "chapter" | EventKind;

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
  readonly ignoresDefender: boolean;
  readonly toughnessDamage: boolean;
  readonly lifeAboveStart?: number;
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
  readonly entryBonus: readonly { filter: CardFilter; name: string; per?: string }[];
  readonly cantAttack: boolean;
  readonly cantBlock: boolean;
  readonly unblockable: boolean;
  readonly attached: Boost | null;
  readonly statics: readonly (Boost & { readonly filter: CardFilter })[];
  readonly triggers: readonly Trigger[];
  /** "~ gets +1/+1 for each artifact you control." */
  readonly grows: { readonly power: number; readonly toughness: number; readonly per: string } | null;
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
  const face = faceOf(table, card);
  return infoCache.get(face) ?? faceInfo(face, card.blank ? undefined : defOf(table, card));
}

export function isType(table: Table, card: TableCard, type: string): boolean {
  const { types } = infoOf(table, card);
  return types.has(type) || (LAND_TYPES.has(type) && types.has("land") && card.zone === "battlefield" && addedLandTypes(table).includes(type));
}

const LAND_TYPES = new Set(["plains", "island", "swamp", "mountain", "forest"]);

/** Basic land types every land has because of a card like Urborg, Tomb of Yawgmoth. */
export function addedLandTypes(table: Table): string[] {
  return battlefield(table).flatMap((card) => (card.faceDown || card.phasedOut ? [] : infoOf(table, card).text.match(/(?:^|\n)each land is an? (plains|island|swamp|mountain|forest) in addition to its other land types/)?.[1] ?? []));
}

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
  for (const name of [...names].sort((a, b) => b.length - a.length)) if (name) out = out.split(name).join("~");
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
  const names = selfNames(face.name);
  const short = face.typeLine.includes("Legendary") && face.name.match(/^([A-Z][a-z'-]{2,}) of (?:the )?[A-Z]/)?.[1];
  if (short) names.push(short);
  const printed: string[] = [];
  const lines: string[] = [];
  for (const line of face.oracleText.split("\n")) {
    const plain = line.replace(/\([^)]*\)/g, "").trim();
    if (!plain) continue;
    printed.push(plain);
    // Drop ability words such as "Landfall — " but keep chapter and mode marks.
    lines.push(normalize(plain, names).replace(/^[a-z][a-z' ]+ — (?=when|at the|if |~|each |other )/, ""));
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

  const triggers = active.flatMap((line, i) => line === "extort" ? readTriggers(normalize(EXTORT), EXTORT) : (types.has("saga") ? readChapter(withChoices(lines, i), withChoices(printed, i)) : null) ?? readTriggers(withChoices(lines, i), withChoices(printed, i)));
  if (keywords.has("prowess")) triggers.push(...readTriggers(normalize(PROWESS), PROWESS));
  for (const line of active) {
    const match = line.match(/^(?:(?:flying|trample|haste|vigilance|indestructible), )*annihilator ([1-9]\d?)$/);
    if (!match) continue;
    const text = `Whenever this creature attacks, defending player sacrifices ${match[1]} permanent${match[1] === "1" ? "" : "s"} of their choice.`;
    triggers.push(...readTriggers(normalize(text), text));
  }
  return {
    text, lines, printed, types, keywords, protection, toxic, triggers,
    entersTapped: /(?:^|[.\n] ?)~ enters(?: the battlefield)? tapped(?=\.|$|\n| with | and )/.test(text),
    cantAttack: /(?:^|[.\n] ?)~ can't attack(?: or block)?(?=\.|$|\n)/.test(text),
    cantBlock: /(?:^|[.\n] ?)~ can't (?:attack or )?block(?=\.|$|\n)/.test(text) || keywords.has("decayed"),
    unblockable: /(?:^|[.\n] ?)~ can't be blocked(?=\.|$|\n)/.test(active.join("\n")),
    entryBonus: active.flatMap((line) => {
      const m = line.match(/^each other ([a-z-]+(?: creature)? you control(?: of the chosen type)?) enters with an additional (\+1\/\+1|vigilance|flying|haste) counter on it(?: for each ([a-z-]+) you already control)?\.$/);
      const filter = m && parseFilter(m[1]);
      return m && filter ? [{ filter, name: m[2], per: m[3] }] : [];
    }),
    attached: readAttached(active),
    statics: readStatics(active),
    grows: readGrows(active),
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
    ignoresDefender: text === "creatures you control can attack as though they didn't have defender.",
    toughnessDamage: /^(?:each creature(?: you control)?|~) assigns combat damage equal to its toughness rather than its power\.$/.test(text),
    blank: /loses all (?:other )?abilities/.test(text),
  };
}

function readAttached(lines: readonly string[]): Boost | null {
  const boosts = lines
    .flatMap((line) => (/^(?:enchanted|equipped) (?:creature|permanent|land|artifact)\b/.test(line) ? [line] : []))
    .map(readBoost);
  if (boosts.length === 0) return null;
  return boosts.reduce((a, b) => ({
    ignoresDefender: false, toughnessDamage: false,
    power: a.power + b.power, toughness: a.toughness + b.toughness, per: a.per ?? b.per, keywords: [...a.keywords, ...b.keywords], protection: [...a.protection, ...b.protection], base: a.base ?? b.base,
    cantAttack: a.cantAttack || b.cantAttack, cantBlock: a.cantBlock || b.cantBlock, staysTapped: a.staysTapped || b.staysTapped, unblockable: a.unblockable || b.unblockable, blank: a.blank || b.blank,
  }));
}

function readStatics(lines: readonly string[]): (Boost & { filter: CardFilter })[] {
  return lines.flatMap((line) => {
    const life = line.match(/^as long as you have at least (\d+) life more than your starting life total, (creatures you control) (get [+-]\d+\/[+-]\d+)\.$/);
    if (life) return [{ ...readBoost(life[3]), filter: parseFilter(life[2])!, lifeAboveStart: Number(life[1]) }];
    if (/until end of turn|as long as|\bif\b/.test(line)) return [];
    if (/^(?:each creature(?: you control)? assigns combat damage equal to its toughness rather than its power|creatures you control can attack as though they didn't have defender)\.$/.test(line)) {
      return [{ ...readBoost(line), keywords: [], filter: parseFilter(line.includes("you control") ? "creature you control" : "creature")! }];
    }
    const counted = line.match(/^((?:each |other )?creatures? you control with (?:a )?(?:\+1\/\+1 )?counters? on (?:it|them)) (?:gets?|have|has|can't be blocked)/);
    if (counted) return [{ ...readBoost(line.slice(counted[1].length)), filter: parseFilter(counted[1])! }];
    const chosen = line.match(/^(?:other )?creatures(?: you control)? of the chosen type(?= (?:get|have) )/);
    if (chosen) return [{ ...readBoost(line.slice(chosen[0].length)), filter: parseFilter(chosen[0])! }];
    const m = line.match(/^((?:all |each |other )?[a-z' -]*?(?:creatures?|you control|[a-z]+s)(?: you control| your opponents control)?) (?:gets?|have|has) /);
    if (!m || /~|enchanted|equipped/.test(m[1])) return [];
    const filter = parseFilter(m[1]);
    return filter ? [{ ...readBoost(line.slice(m[1].length)), filter }] : [];
  });
}

function readGrows(lines: readonly string[]): FaceInfo["grows"] {
  const m = lines.map((line) => line.match(/^~ gets ([+-]\d+)\/([+-]\d+) for each ([^.,]+)\.?$/)).find(Boolean);
  return m ? { power: Number(m[1]), toughness: Number(m[2]), per: m[3] } : null;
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

const PROWESS = "Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.";
const EXTORT = "Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain that much life.";

function readTriggers(line: string, text: string): Trigger[] {
  // The comma in "a noncreature, nonland card" belongs to the event.
  const comma = line.search(/, (?!non[a-z]+ )/);
  const head = line.match(/^(at the beginning of|when|whenever) /);
  if (!head || comma < 0) return [];
  const effect = line.slice(comma + 2);
  // "When ~ enters and whenever an opponent draws a card, ..." is two abilities in one.
  return line.slice(head[0].length, comma).split(/ and when(?:ever)? /).flatMap((event) => momentsOf(head[1], event).map((moment) => ({ moment, event, effect, text })));
}

const CAST_OR_LAND_FROM_EXILE = "you cast a spell from exile or a land you control enters from exile";
const EVENTS: readonly [EventKind, RegExp][] = [
  ["draws", /\bdraws?\b/], ["gains", /\bgains?\b.*\blife\b/], ["loses", /\bloses?\b.*\blife\b/], ["discards", /\bdiscards?\b/], ["sacrifices", /\bsacrifices?\b/],
  ["buried", /\b(?:is|are) put into (?!a graveyard from the battlefield).*\bgraveyards?\b|\bmills?\b/], ["damages", /\bdeals?\b.*\bdamage to\b/],
];

function momentsOf(head: string, event: string): Moment[] {
  if (event === "you play a card from exile") return ["playExile"];
  if (event === CAST_OR_LAND_FROM_EXILE) return ["cast", "landfall"];
  const moments: Moment[] = [];
  if (head === "at the beginning of") {
    const step = STEP_EVENTS.find(([, pattern]) => pattern.test(event));
    if (step) moments.push(step[0]);
  } else {
    if (/\bleaves? the battlefield$/.test(event)) moments.push("leaves");
    if (/\bleaves? your graveyard\b/.test(event)) moments.push("leavesGrave");
    if (/\battacks?\b/.test(event)) moments.push("attack");
    if (/\bblocks?\b/.test(event)) moments.push("block");
    if (/\bcasts?\b/.test(event)) moments.push("cast");
    if (/\bdies\b|put into a graveyard from the battlefield/.test(event)) moments.push("dies");
    if (/\benters?\b/.test(event)) moments.push(/^(?:a|another|one or more) (?:nontoken )?lands?\b/.test(event) ? "landfall" : "enters");
    for (const [moment, pattern] of EVENTS) if (pattern.test(event)) moments.push(moment);
  }
  return moments;
}

/** Check before moving the land. A reveal, payment or other unknown condition stays manual. */
export function tappedUnless(table: Table, seat: Seat, line: string): boolean | null {
  const condition = line.match(/^~ enters(?: the battlefield)? tapped unless you (.+)\.$/)?.[1];
  if (!condition) return null;
  const opponents = condition.match(/^have (\w+) or more opponents$/);
  if (opponents && Number.isFinite(readNumber(opponents[1]))) return livingOpponents(table, seat).length < readNumber(opponents[1]);
  const lands = condition.match(/^control (\w+) or (more|fewer) (?:other )?(basic )?lands$/);
  if (lands && Number.isFinite(readNumber(lands[1]))) {
    const n = countPhrase(table, seat, lands[3] ? "basic lands you control" : "lands you control")!;
    return lands[2] === "more" ? n < readNumber(lands[1]) : n > readNumber(lands[1]);
  }
  const types = condition.match(/^control a(?:n)? ((?:plains|island|swamp|mountain|forest|basic land)(?: or an? (?:plains|island|swamp|mountain|forest))?)$/);
  return types ? countPhrase(table, seat, types[1].replace(/ or an? /, " or ") + " you control") === 0 : null;
}

export const entersTapped = (face: CardFace): boolean => faceInfo(face).entersTapped;
export const entersTappedNow = (face: CardFace, table: Table, seat: Seat): boolean =>
  entersTapped(face) || faceInfo(face).lines.some((line) => tappedUnless(table, seat, line));

/** Counters it enters with, from fixed numbers, X, loyalty, defense and Saga chapters. */
export function entersWith(face: CardFace, x = 0): Record<string, number> {
  const { text, types, lines } = faceInfo(face);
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
  for (const line of lines) {
    const fixed = line.match(/^(?:graft|modular) (\d+)$/);
    if (fixed || line === "ravenous") counters["+1/+1"] = (counters["+1/+1"] ?? 0) + (fixed ? Number(fixed[1]) : x);
  }
  for (const name of Object.keys(counters)) if (counters[name] <= 0) delete counters[name];
  return counters;
}

/** Evaluate replacement effects before the permanent joins the battlefield. */
export function startingCounters(table: Table, card: TableCard, x = 0): Record<string, number> {
  const counters = entersWith(faceOf(table, card), x);
  const add = (name: string, n: number | null) => {
    if (n && n > 0) counters[name] = (counters[name] ?? 0) + n;
  };
  const seat = card.controller;
  for (const line of infoOf(table, card).lines) {
    const per = line.match(/^~ enters(?: the battlefield)? with (\w+) \+1\/\+1 counters? on it for each (.+)\.$/);
    if (per) add("+1/+1", readNumber(per[1], x) * (countPhrase(table, seat, per[2], card.id) ?? 0));
    const amount = line.match(/^~ enters(?: the battlefield)? with (?:a number of \+1\/\+1 counters on it equal to|x \+1\/\+1 counters on it, where x is) (.+)\.$/);
    if (amount) add("+1/+1", measure(table, amount[1], "", { seat, cardId: card.id }));
  }
  for (const id of table.players[seat].battlefield) {
    const source = table.cards[id];
    if (id === card.id || source.faceDown || source.phasedOut) continue;
    for (const bonus of infoOf(table, source).entryBonus) {
      if (matchesFilter(table, seat, card, bonus.filter, id)) add(counterName(bonus.name), bonus.per ? countPhrase(table, seat, bonus.per + " you control") : 1);
    }
  }
  for (const name in counters) counters[name] = placedCounters(table, card, name, counters[name]);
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
export const frozen = (table: Table): Table => ("viewer" in table ? table : { ...table, viewer: null } as Table);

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
    const add = (boost: Boost) => out.push({ boost, times: boost.per === "+1/+1 counter on it" ? card.counters["+1/+1"] ?? 0 : boost.per === "of its colors" ? colorsOf(table, card).length : boost.per ? countPhrase(table, source.controller, boost.per, source.id) ?? 0 : 1 });
    if (info.attached && source.attachedTo === card.id) add(info.attached);
    for (const boost of info.statics) {
      if (boost.lifeAboveStart !== undefined && table.players[source.controller].life < table.rules.life + boost.lifeAboveStart) continue;
      if (matchesFilter(table, source.controller, card, boost.filter, source.id, true)) add(boost);
    }
  }
  return out;
}

interface PowerToughness {
  /** Null when the printed "*" could not be worked out. */
  readonly power: number | null;
  readonly toughness: number | null;
}

interface Restrictions {
  readonly toughnessDamage: boolean;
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
  const { grows } = infoOf(table, card);
  if (grows) {
    const times = countPhrase(table, card.controller, grows.per, card.id) ?? 0;
    if (power !== null) power += grows.power * times;
    if (toughness !== null) toughness += grows.toughness * times;
  }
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
    for (const keyword of card.gains ?? []) all.add(keyword);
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
    let ignoresDefender = info.lines.includes("~ can attack as though it didn't have defender.");
    const out = { toughnessDamage: info.lines.includes("~ assigns combat damage equal to its toughness rather than its power."), cantAttack: info.cantAttack, cantBlock: info.cantBlock, staysTapped: info.text.includes("~ doesn't untap during your untap step"), unblockable: info.unblockable || !!card.gains?.includes("can't be blocked") };
    for (const { boost } of boostsOn(table, card)) {
      ignoresDefender ||= boost.ignoresDefender;
      out.toughnessDamage ||= boost.toughnessDamage;
      out.cantAttack ||= boost.cantAttack;
      out.cantBlock ||= boost.cantBlock;
      out.staysTapped ||= boost.staysTapped;
      out.unblockable ||= boost.unblockable;
    }
    if (!ignoresDefender && hasKeyword(table, card, "defender")) out.cantAttack = true;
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
  /** How much life or damage "that much" is, each time. */
  readonly amount?: number;
  /** The card that was drawn, discarded, sacrificed... */
  readonly subject?: CardId;
  readonly times?: number;
  /** The event has a condition the table cannot check. */
  readonly unsure?: boolean;
  /** Already accounted for by the event queue when automatic steps are on. */
  readonly tracked?: boolean;
  /** Last known source, even after a token ceases to exist. */
  readonly departed?: TableCard;
}

/** Reminders use looser matches. Only complete, unqualified event heads can run by themselves. */
export function trackedTrigger({ moment, event, effect }: Trigger): boolean {
  if (event === CAST_OR_LAND_FROM_EXILE) return !effect.includes("this ability triggers");
  if (moment === "cast" && /^you cast a (?:creature )?spell of the chosen type$/.test(event)) return !effect.includes("this ability triggers");
  if (/\b(?:only once|first time|second time|except|during|unless|chosen|one or more|each turn|would|if)\b/.test(event) && moment !== "leavesGrave") return false;
  // A pronoun may mean the entering creature rather than the permanent watching it.
  if (moment === "enters" && /^you gain life equal to its (?:power|toughness)\.$/.test(effect)) return /^(?:another|an?) creature you control enters$/.test(event);
  if (/\b(?:on it|it gets|it gains|it deals|its power|its toughness)\b/.test(effect) || effect.includes("this ability triggers")) return false;
  switch (moment) {
    case "cast": return event === "you cast ~" || /^(?:you|a player|an opponent) casts? an? (?:[a-z-]+ )*spell(?: with (?:mana value|power) \d+ or (?:greater|less))?(?: from (?:anywhere other than )?(?:your |a |the )?(?:hand|exile|graveyard|command zone|library))?$/.test(event);
    case "leavesGrave": return /^(?:one or more cards leave|a card leaves) your graveyard(?: during your turn)?$/.test(event);
    case "enters": case "landfall": case "dies": case "leaves": {
      const m = event.match(/^(.+?) (enters(?: the battlefield)?|dies|enters or dies|leaves the battlefield)( under your control)?$/);
      if (!m || (m[1] === "~" && moment === "enters")) return false;
      if (m[1] === "~") return true;
      const phrase = m[1].replace(/^~ or /, "");
      return /^(?:an?|another) /.test(phrase) && !/\b(?:dealt|damaged|turn|as|or more|from|while|except|under)\b/.test(phrase) && !!parseFilter(phrase);
    }
    default: return false;
  }
}

/** Marks a beginning-of-step ability the table already took care of this turn. */
export const stepKey = (step: string, { cardId, text }: Pick<Reminder, "cardId" | "text">): string => `${step}:${cardId}:${text}`;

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
    if (card.faceDown || card.phasedOut || table.players[card.controller].eliminated) return;
    for (const trigger of infoOf(table, card).triggers) {
      if (trigger.moment !== moment || !happens(table, card, trigger, subjectCard, spell)) continue;
      if (table.handled?.includes(stepKey(moment, { cardId: card.id, text: trigger.text }))) continue;
      const effect = settle(table, trigger.effect, { seat: card.controller, cardId: card.id, player, triggered: true });
      if (effect !== null) out.push({ cardId: card.id, text: trigger.text, controller: card.controller, effect, player, ...(!(moment === "enters" && card.id === subject) && trackedTrigger(trigger) && { tracked: true }) });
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
      if (moment === "draw" && active.every((seat) => skipsDraw(table, seat))) return false;
      if (/\byour\b/.test(event)) return active.includes(you);
      if (/opponent's/.test(event)) return active.some((seat) => opponentsOf(table, you).includes(seat));
      if (/enchanted (?:creature|permanent)'s controller/.test(event)) return active.includes(cardAt(table, card.attachedTo)?.controller ?? -1);
      return true;
    }
    case "cast": {
      if (!subject || !castFrom(event, spell)) return false;
      if (event === "you cast ~") return card.id === subject.id;
      const m = event.match(/^(you|a player|any player|an opponent) casts? (.*?spells?(?: with (?:mana value|power) \d+ or (?:less|greater))?)(?: |$)/);
      if (!m) return event.includes("~") && subject.id === card.id;
      if (subject.id === card.id) return false; // a permanent spell does not see itself being cast
      if (m[1] === "you" && subject.controller !== you) return false;
      if (m[1] === "an opponent" && !opponentsOf(table, you).includes(subject.controller)) return false;
      const filter = parseFilter(m[2].replace(/^your (?:first|second|third) /, "") + (event.endsWith(" of the chosen type") ? " of the chosen type" : ""));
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
      const phrase = event.replace(/ (?:enters?|dies|leaves|attacks|is put into|are put into)\b.*/, "") + (/under your control/.test(event) ? " you control" : "");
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

/** "Skip your draw step." */
export const skipsDraw = (table: Table, seat: Seat): boolean =>
  table.players[seat].battlefield.some((id) => !table.cards[id].phasedOut && /(?:^|\n)skip your draw step/.test(infoOf(table, table.cards[id]).text));

/* ---------- abilities that watch for draws, life, discards, graveyards and damage ---------- */

const WATCHED = "(you|a player|any player|each player|an opponent|each opponent|one or more opponents|another player|one or more players)";
const DRAWS = new RegExp(`^${WATCHED} draws? (?:(an?|one or more) cards?|(?:your|their) (second|third|fourth|fifth) card each turn)( except the first one (?:you|they) draw in each of (?:your|their) draw steps)?(.*)$`);
const LIFE_EVENT = new RegExp(`^${WATCHED} (?:gains?|loses?|gains? or loses?|loses? or gains?) life(.*)$`);
const DISCARDS = new RegExp(`^${WATCHED} (?:sacrifices? .+? or )?discards? (.+)$`);
const SACRIFICES = new RegExp(`^${WATCHED} sacrifices? (.+?)(?: or discards? .+)?$`);
const MILLS = new RegExp(`^${WATCHED} mills? (.+)$`);
const BURIED = /^(?:an?|one or more) (.*?)cards? (?:is|are) put into (your|an opponent's|a|a player's) graveyards?(?: from (anywhere|your library|a library|their library|anywhere other than the battlefield))?$/;
const HITS = /^(.+?) (?:enters or |attacks or )?deals? (?:combat )?damage to (a player|an opponent|one of your opponents|one or more players|one or more of your opponents|a player or planeswalker|a player or battle)$/;

/** Whether `seat` is who the event speaks of, for the player who has the ability. */
function isWatched(table: Table, you: Seat, who: string, seat: Seat): boolean {
  if (who === "you" || who === "your") return seat === you;
  if (/opponent/.test(who)) return opponentsOf(table, you).includes(seat);
  return who !== "another player" || seat !== you;
}

/** The card fits "a noncreature, nonland card", "a nontoken permanent", "a Treasure". */
function fitsPhrase(table: Table, watcher: TableCard, phrase: string, card: TableCard | undefined): boolean {
  if (/^(?:an?|one or more) cards?$/.test(phrase)) return true;
  if (!card) return false;
  if (/\bpermanent cards?$/.test(phrase) && (isType(table, card, "instant") || isType(table, card, "sorcery"))) return false;
  if (/^another /.test(phrase) && card.id === watcher.id) return false;
  const filter = parseFilter(phrase.replace(/^(?:another|one or more|an?) /, ""));
  return filter !== null && matchesFilter(table, watcher.controller, card, filter, undefined, true);
}

/** How often this ability triggers: a number, or "unsure" when its event says more than the reader knows. */
export function watches(table: Table, card: TableCard, { moment, event }: Trigger, what: GameEvent): number | "unsure" {
  const you = card.controller;
  let m: RegExpMatchArray | null;
  const counted = (phrase: string) => (phrase.startsWith("one or more") ? 1 : what.times);
  switch (moment) {
    case "playExile": return what.seat === you ? 1 : 0;
    case "draws": {
      if (!(m = event.match(DRAWS))) return "unsure";
      if (!isWatched(table, you, m[1], what.seat)) return 0;
      if (m[5]) return "unsure";
      if (m[3]) { const nth = ["second", "third", "fourth", "fifth"].indexOf(m[3]) + 2; return (what.before ?? 0) < nth && (what.before ?? 0) + what.times >= nth ? 1 : 0; }
      const times = what.times - (m[4] && what.regular ? 1 : 0);
      return m[2] === "one or more" ? Math.min(1, times) : times;
    }
    case "gains": case "loses":
      if (!(m = event.match(LIFE_EVENT))) return "unsure";
      return !isWatched(table, you, m[1], what.seat) ? 0 : m[2] ? "unsure" : what.times;
    case "discards":
      if (!(m = event.match(DISCARDS))) return "unsure";
      return isWatched(table, you, m[1], what.seat) && fitsPhrase(table, card, m[2], what.card) ? counted(m[2]) : 0;
    case "sacrifices":
      if (!(m = event.match(SACRIFICES))) return "unsure";
      return isWatched(table, you, m[1], what.seat) && fitsPhrase(table, card, m[2], what.card) ? counted(m[2]) : 0;
    case "buried": {
      if ((m = event.match(MILLS))) return what.from === "library" && isWatched(table, you, m[1], what.seat) && fitsPhrase(table, card, m[2], what.card) ? counted(m[2]) : 0;
      if (!(m = event.match(BURIED))) return "unsure";
      const from = m[3] ?? "anywhere";
      if (!isWatched(table, you, m[2], what.seat) || (/library/.test(from) && what.from !== "library") || (/other than/.test(from) && what.from === "battlefield")) return 0;
      return fitsPhrase(table, card, `a ${m[1]}card`, what.card) ? counted(event) : 0;
    }
    case "damages":
      if (!(m = event.match(HITS))) return "unsure";
      return isWatched(table, you, m[2], what.seat) && what.card !== undefined && isSubject(table, card, m[1], what.card) ? 1 : 0;
    default: return 0;
  }
}

/** The abilities this event sets off. `gone`: permanents that left in the same move, which still see each other leave. */
export function eventTriggers(table: Table, event: GameEvent, gone: readonly TableCard[] = []): Reminder[] {
  const movement = event.kind === "cast" || event.kind === "enters" || event.kind === "landfall" || event.kind === "dies" || event.kind === "leaves" || event.kind === "leavesGrave";
  const spell = event.kind === "cast" ? table.stack.find((item) => item.kind === "spell" && item.cardId === event.card?.id) : undefined;
  const out: Reminder[] = [];
  const read = (card: TableCard) => {
    if (card.faceDown || card.phasedOut || table.players[card.controller].eliminated) return;
    for (const trigger of infoOf(table, card).triggers) {
      if (trigger.moment !== event.kind) continue;
      if (movement) {
        if (!trackedTrigger(trigger)) continue;
        if (event.kind === "leaves" && card.returns?.length && trigger.effect === "return the exiled card to the battlefield under its owner's control.") continue;
        if (event.kind === "enters" && event.card?.id === card.id && trigger.event.startsWith("~")) continue;
        if (trigger.event === CAST_OR_LAND_FROM_EXILE) {
          if (card.controller !== event.seat || (event.kind === "cast" ? spell?.from : event.from) !== "exile") continue;
        } else if (event.kind === "leavesGrave") {
          if (card.controller !== event.seat || (trigger.event.endsWith("during your turn") && !activeSeats(table).includes(card.controller))) continue;
        } else if (!happens(table, card, trigger, event.card, spell)) continue;
        const effect = settle(table, trigger.effect, { seat: card.controller, cardId: card.id, player: event.seat, subject: event.card?.id, triggered: true });
        if (effect !== null) out.push({ cardId: card.id, controller: card.controller, text: trigger.text, effect, player: event.seat,
          ...(event.card && { subject: event.card.id }), ...(gone.includes(card) && { departed: card }) });
        continue;
      }
      const times = watches(table, card, trigger, event);
      // An event nobody here is part of is not worth a question.
      if (times === 0 || (times === "unsure" && !mayConcern(table, card, trigger, event))) continue;
      const context = { player: event.seat, amount: event.amount };
      const effect = settle(table, trigger.effect, { seat: card.controller, cardId: card.id, triggered: true, ...context });
      if (effect === null) continue;
      out.push({
        cardId: card.id, text: trigger.text, controller: card.controller, effect, ...context, times: times === "unsure" ? 1 : times,
        ...(event.card && event.kind !== "damages" && { subject: event.card.id }), ...(times === "unsure" && { unsure: true }),
      });
    }
  };
  for (const card of battlefield(table)) read(card);
  if (event.card && event.kind === "cast") read(event.card);
  if (event.kind === "dies" || event.kind === "leaves") gone.forEach(read);
  return out;
}

const mayConcern = (table: Table, card: TableCard, { event }: Trigger, { seat }: GameEvent): boolean => {
  const who = event.match(new RegExp(`^${WATCHED} `))?.[1];
  return who !== undefined && isWatched(table, card.controller, who, seat);
};

/* ---------- replacements the table applies itself ---------- */

export const GRAVE_GUARD = "if a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it";
const DOUBLE_LOSS = "if an opponent would lose life during your turn, they lose twice that much life instead";

/** What a loss of life for this player is multiplied by right now. */
export function lossFactor(table: Table, seat: Seat): number {
  let factor = 1;
  const active = activeSeats(table);
  for (const other of opponentsOf(table, seat)) if (active.includes(other)) for (const id of table.players[other].battlefield) {
    const card = table.cards[id];
    if (!card.faceDown && !card.phasedOut && infoOf(table, card).text.includes(DOUBLE_LOSS)) factor *= 2;
  }
  return factor;
}

/** Permanents that can change what an effect does, apart from what the table handles itself or what only concerns how they enter. */
const REPLACES = /\bwould\b|\b(?:players|opponents|you) can't\b|can't be countered|don't cause abilities|\btwice\b/;
const MORE_COUNTERS = /^if one or more \+1\/\+1 counters would be put on (an artifact or creature|a creature) you control, that many plus one \+1\/\+1 counters are put on it instead\.$/;
export function placedCounters(table: Table, card: TableCard | undefined, name: string, count: number): number {
  if (!card || name !== "+1/+1" || count <= 0) return count;
  for (const id of table.players[card.controller].battlefield) {
    const other = table.cards[id];
    if (other.phasedOut || other.faceDown) continue;
    for (const line of infoOf(table, other).lines) {
      const match = line.match(MORE_COUNTERS);
      if (match && (isType(table, card, "creature") || (match[1].startsWith("an artifact") && isType(table, card, "artifact")))) count++;
    }
  }
  return count;
}

export function interferes(table: Table, card: TableCard): boolean {
  if (card.phasedOut || card.faceDown) return false;
  const info = infoOf(table, card);
  if (!REPLACES.test(info.text)) return false;
  // Activated abilities do not change every unrelated spell just by being in play.
  return info.lines.some((line) => !/^(?:[^:]+: |if ~ would enter|~ can't be countered\.$)/.test(line) && !MORE_COUNTERS.test(line)
    && REPLACES.test(line.replace(GRAVE_GUARD, "").replace(DOUBLE_LOSS, "")));
}

/* ---------- numbers and conditions that depend on the table ---------- */

export interface SettleContext {
  readonly seat: Seat;
  readonly subject?: CardId;
  readonly cardId?: CardId | null;
  readonly player?: Seat;
  readonly amount?: number;
  readonly targets?: readonly TargetRef[];
  readonly x?: number;
  /** The text is what a triggered ability does, so an "if" in front is a condition for it. */
  readonly triggered?: boolean;
}

/**
 * Effect text with the numbers filled in as they are now: "that much", "for each burden counter on ~",
 * "equal to that card's mana value". Null when a condition in front does not hold. What it cannot tell stays as it was.
 */
export function settle(table: Table, text: string, ctx: SettleContext): string | null {
  if (!text || !/\b(?:if |have |they |where x is |for each |each opponent loses |that much|that many|equal to |half |threshold |round (?:up|down))/.test(text) && !text.includes('"')) return text;
  let out = text.replace(/\bhave (that player|target player|target opponent|each opponent) (lose|draw|discard|mill)\b/g, "$1 $2s");
  // A final period inside a quoted token ability also ends the outer sentence.
  out = out.replace(/"~ can't block\."/g, "~ can't block.");
  // Preserve the token's own cost and mana symbol as part of its rules text.
  out = out.replace(/\b(creates? (?:an?|one|two|three|four|five|\d+) (?:tapped )?\d+\/\d+ (?:[a-z-]+ )+creature tokens?)(?: with |\. (?:it has|they have) )"sacrifice ~: add (\{[wubrgc]\})\."$/, "$1 with sacrifice ~: add $2.");
  const condition = ctx.triggered ? out.match(/^if ([^,.]+), /) : null;
  if (condition) {
    const holds = conditionHolds(table, condition[1], ctx);
    if (holds === false) return null;
    if (holds) out = out.slice(condition[0].length);
  }
  if (out.includes("if ")) out = out.replace(/(^|[.\n]"? *)if ([^,.\n]+), ([^.\n]+\.?)/g, (all, start: string, test: string, body: string) => {
    const holds = conditionHolds(table, test, ctx);
    return holds === null ? all : start + (holds ? body : "");
  });
  if (ctx.player !== undefined) out = out.replace(/(?<!unless )\bthey (lose|draw|discard|mill|gain)\b/g, "that player $1s");
  const seated = ctx.targets?.find((target) => target.kind === "seat");
  const who = seated?.seat ?? ctx.player;
  const amountOf = (phrase: string, before: string) => measure(table, phrase, before, ctx);
  // Scope X to the sentence that defines it. Leave the entire definition
  // intact if it can't be measured, including during target selection.
  if (out.includes(", where x is ")) out = out.replace(/([^.\n]+?), where x is ([^.,\n]+)(?=\.|$)/g, (all, body: string, phrase: string) => {
    const n = amountOf(phrase, "");
    return n === null || n < 0 ? all : body.replace(/\bx\b/g, String(n));
  });
  out = out.replace(/^create a number of ([^.]+? tokens?(?: with [a-z -]+)?) equal to the number of ([^.,\n]+)\.$/, (all, token: string, phrase: string) => {
    const n = tally(table, phrase, "", ctx);
    return n === null ? all : `create ${n} ${token}.`;
  });
  if (out.includes("for each ")) out = out
    .replace(/\b(create|creates) (?:an?|one) ([^.,\n]+? tokens?(?: with [a-z -]+)?) for each ([^.,\n]+)/g, (all, verb: string, token: string, phrase: string) => {
      const n = tally(table, phrase, "", ctx);
      return n === null ? all : `${verb} ${n} ${token}`;
    })
    .replace(/\bdeals (\d+) damage to ([^.,\n]+?) for each ([^.,\n]+)/g, (all, n: string, target: string, phrase: string) => {
      const times = tally(table, phrase, "", ctx);
      return times === null ? all : `deals ${Number(n) * times} damage to ${target}`;
    })
    .replace(/\b(gets?) ([+-]\d+)\/([+-]\d+) until end of turn for each ([^.,\n]+)/g, (all, verb: string, p: string, t: string, phrase: string) => {
      const times = tally(table, phrase, "", ctx);
      const scale = (part: string) => part[0] + Math.abs(Number(part) * times!);
      return times === null ? all : `${verb} ${scale(p)}/${scale(t)} until end of turn`;
    });
  return out
    .replace(/\beach opponent loses (\w+) life(\.|,|,? and) you gain (?:that much life|life equal to the (?:total )?life lost this way)/g, (all, n: string, link: string) => {
      const each = readNumber(n, ctx.x);
      return each >= 0 && (n !== "x" || ctx.x !== undefined) ? `each opponent loses ${each} life${link} you gain ${livingOpponents(table, ctx.seat).reduce((sum, seat) => sum + each * lossFactor(table, seat), 0)} life` : all;
    })
    .replace(/\bthat (?:much|many)\b(?! cards minus)/g, (all) => (ctx.amount === undefined ? all : String(ctx.amount)))
    .replace(/\b(draws?|mills?) an? (?:additional )?card for each ([^.,\n]+)/g, (all, verb: string, phrase: string, at: number, whole: string) => { const n = tally(table, phrase, whole.slice(0, at), ctx); return n === null ? all : `${verb} ${n} cards`; })
    .replace(/\b(gains?|loses?) (\w+) life for each ([^.,\n]+)/g, (all, verb: string, each: string, phrase: string, at: number, whole: string) => { const n = tally(table, phrase, whole.slice(0, at), ctx); return n === null ? all : `${verb} ${n * readNumber(each, ctx.x)} life`; })
    .replace(/\badd ((?:\{[wubrgc]\})+) for each ([^.,\n]+)/g, (all, mana: string, phrase: string, at: number, whole: string) => { const n = tally(table, phrase, whole.slice(0, at), ctx); return n ? `add ${mana.repeat(Math.min(100, n))}` : all; })
    .replace(/^add (?:\{[wubrgc]\})+\.\n(?:threshold — )?add ((?:\{[wubrgc]\})+) instead if there are seven or more cards in your graveyard\.?/, (all, more: string) => (table.players[ctx.seat].graveyard.length >= 7 ? `add ${more}.` : all.slice(0, all.indexOf("\n"))))
    .replace(/\b(gains?|loses?) life equal to ([^.,\n]+?)(?=[.,\n]| and |$)/g, (all, verb: string, phrase: string, at: number, whole: string) => { const n = amountOf(phrase, whole.slice(0, at)); return n === null ? all : `${verb} ${n} life`; })
    .replace(/\bdeals damage equal to ([^.,\n]+?) to /g, (all, phrase: string, at: number, whole: string) => { const n = amountOf(phrase, whole.slice(0, at)); return n === null ? all : `deals ${n} damage to `; })
    .replace(/\bdraws? cards equal to half the number of cards in their library/g, (all) => (who === undefined ? all : `draws ${half(librarySize(table.players[who]), text)} cards`))
    .replace(/\bloses half their life(?:, rounded (?:up|down))?/g, (all) => (who === undefined ? all : `loses ${Math.max(0, half(table.players[who].life, text))} life`))
    .replace(/\s*\bround (?:up|down) each time\.?/, "");
}

const half = (n: number, text: string): number => (/\bround(?:ed)? up\b/.test(text) ? Math.ceil(n / 2) : Math.floor(n / 2));
const librarySize = (player: Table["players"][number]): number => ("libraryCount" in player ? (player.libraryCount as number) : "library" in player ? (player.library as unknown[]).length : 0);

/** How many "burden counters on ~" or "Swamps you control" there are, counters added just `before` included. */
function tally(table: Table, phrase: string, before: string, { seat, cardId }: SettleContext): number | null {
  const counters = phrase.match(/^([a-z]+|[+-]\d\/[+-]\d) counters? on ~$/);
  if (!counters) return /^opponents?(?: you have)?$/.test(phrase) ? livingOpponents(table, seat).length : countPhrase(table, seat, phrase, cardId ?? undefined);
  const card = cardAt(table, cardId);
  return card ? (card.counters[counterName(counters[1])] ?? 0) + (before.includes(`put a ${counters[1]} counter on ~`) ? 1 : 0) : null;
}

export function measure(table: Table, phrase: string, before: string, ctx: SettleContext): number | null {
  if (/^(?:its|that (?:permanent|card|creature|spell|artifact|enchantment|planeswalker)'s) mana value$/.test(phrase)) {
    const target = ctx.targets?.find((each) => each.kind !== "seat");
    const item = target?.kind === "stack" ? table.stack.find((each) => each.id === target.id) : undefined;
    const card = cardAt(table, target?.kind === "card" ? target.id : item?.cardId);
    const def = card && !card.faceDown ? defOf(table, card) : undefined;
    // A token is worth nothing unless it copies a card; X counts on the stack.
    return card && (card.faceDown || def) ? (def?.cmc ?? 0) + (item?.x ?? 0) * (def?.faces[card.face]?.manaCost.match(/\{X\}/g)?.length ?? 0) : null;
  }
  if (phrase === "the greatest mana value among instant and sorcery spells you've cast this turn") {
    const prefix = `spellValue:${ctx.seat}:instantOrSorcery:`;
    const values = table.handled?.filter((key) => key.startsWith(prefix)).map((key) => Number(key.slice(prefix.length)));
    return values?.length && values.every(Number.isFinite) ? Math.max(...values) : null;
  }
  if (ctx.subject && !ctx.targets?.length && /^(?:that creature's|its) (?:power|toughness)$/.test(phrase)) {
    const subject = cardAt(table, ctx.subject);
    return subject?.zone === "battlefield" && !subject.phasedOut ? effectivePT(table, subject)?.[phrase.endsWith("power") ? "power" : "toughness"] ?? null : null;
  }
  if (phrase === "its power" || phrase === "its toughness") {
    const [target] = ctx.targets ?? [];
    const card = target?.kind === "card" ? cardAt(table, target.id) : undefined;
    return card?.zone === "battlefield" ? effectivePT(table, card)?.[phrase === "its power" ? "power" : "toughness"] ?? null : null;
  }
  const aggregate = phrase.match(/^the (greatest|total) (power|toughness) (?:among|of) (other )?creatures you control$/);
  if (aggregate) {
    const powers = table.players[ctx.seat].battlefield.map((id) => table.cards[id]).filter((c) => !c.phasedOut && (!aggregate[3] || c.id !== ctx.cardId) && isType(table, c, "creature")).map((c) => effectivePT(table, c)?.[aggregate[2] as "power" | "toughness"]);
    if (!powers.every((n): n is number => typeof n === "number")) return null;
    return phrase.startsWith("the greatest") ? Math.max(0, ...powers) : powers.reduce((sum, n) => sum + n, 0);
  }
  const own = phrase.match(/^~'s (power|toughness)$/);
  if (own) { const card = cardAt(table, ctx.cardId); return (card && effectivePT(table, card)?.[own[1] as "power"]) ?? null; }
  const counted = phrase.match(/^the number of (.+)$/)?.[1];
  if (!counted) return null;
  const drawn = /^cards? in your hand$/.test(counted) ? [...before.matchAll(/(?:^|[ .])draw (\w+) cards?/g)].reduce((sum, m) => sum + (readNumber(m[1], ctx.x) || 0), 0) : 0;
  const n = tally(table, counted, before, ctx);
  return n === null ? null : n + drawn;
}

/** Null when the table cannot tell. */
function conditionHolds(table: Table, condition: string, { seat, cardId, x, triggered }: SettleContext): boolean | null {
  const card = cardAt(table, cardId);
  let m: RegExpMatchArray | null;
  if (/^(?:~|it|he|she) was kicked$/.test(condition)) {
    const spell = table.stack.find((item) => item.kind === "spell" && item.cardId === cardId);
    return spell ? !!spell.kicked : null;
  }
  if ((m = condition.match(/^x is (\w+)(?: or (more|greater|less|fewer))?$/))) {
    const n = readNumber(m[1]);
    if (x === undefined || !Number.isFinite(n) || m[1] === "x") return null;
    return !m[2] ? x === n : m[2] === "more" || m[2] === "greater" ? x >= n : x <= n;
  }
  if (condition === "you've cast an instant or sorcery spell this turn") return ["instant", "sorcery"].some((type) => table.handled?.includes(`cast:${seat}:${type}`));
  if (condition === "you attacked this turn") return !!table.handled?.includes(`attacked:${seat}`);
  if (triggered && condition === "a creature died this turn") return !!table.handled?.includes("creatureDied");
  if (condition === "a permanent left the battlefield under your control this turn") return !!table.handled?.includes(`left:${seat}`);
  if ((m = condition.match(/^(another|an?) ([a-z-]+) entered (?:the battlefield )?under your control this turn$/))) {
    const prefix = `entered:${seat}:`;
    return !!table.handled?.some((key) => key.startsWith(prefix) && (m![1] !== "another" || !key.startsWith(prefix + cardId + ":")) && key.split(":").slice(3).includes(m![2]));
  }
  if (condition === "you control three or more creatures with different powers") {
    const powers = table.players[seat].battlefield.map((id) => table.cards[id]).filter((c) => !c.phasedOut && isType(table, c, "creature")).map((c) => effectivePT(table, c)?.power);
    if (new Set(powers.filter((n) => n != null)).size >= 3) return true;
    return powers.every((n) => n != null) ? false : null;
  }
  if ((m = condition.match(/^you control (\w+) or more ([a-z-]+)$/))) {
    const n = readNumber(m[1]);
    const count = countPhrase(table, seat, m[2] + " you control");
    return !Number.isFinite(n) || m[1] === "x" || count === null ? null : count >= n;
  }
  if ((m = condition.match(/^you control (another creature with a (?:\+1\/\+1 )?counter on it)$/))) {
    const filter = parseFilter(m[1])!;
    return table.players[seat].battlefield.some((id) => !table.cards[id].phasedOut && matchesFilter(table, seat, table.cards[id], filter, cardId ?? undefined));
  }
  if ((m = condition.match(/^you control an? (commander|[a-z-]+)$/))) {
    const filter = parseFilter(m[1]);
    return filter && table.players[seat].battlefield.some((id) => !table.cards[id].phasedOut && matchesFilter(table, seat, table.cards[id], filter));
  }
  if ((m = condition.match(/^~ is (un)?tapped$/))) return card ? card.tapped !== Boolean(m[1]) : null;
  if ((m = condition.match(/^~ has (\w+) or more ([a-z]+) counters on it$/))) return card ? (card.counters[counterName(m[2])] ?? 0) >= readNumber(m[1]) : null;
  if ((m = condition.match(/^(an opponent|you) (lost|gained) (?:(\w+) or more )?life this turn$/))) {
    const least = m[3] ? readNumber(m[3]) : 1;
    return (m[1] === "you" ? [seat] : opponentsOf(table, seat)).some((who) => ((m![2] === "lost" ? table.players[who].lostLife : table.players[who].gainedLife) ?? 0) >= least);
  }
  return null;
}
