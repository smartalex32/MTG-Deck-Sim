import type { CardData, Legality } from "../cards/types.ts";
import { isBasicLand } from "../cards/classify.ts";
import { canBeCommander, canPair } from "./commander.ts";
import { deckSize, isPlayed } from "./model.ts";
import type { CardLookup, Deck, DeckEntry, FormatId } from "./types.ts";

export interface FormatRules {
  readonly name: string;
  readonly min: number;
  readonly max: number | null;
  readonly copies: number;
  readonly commander: boolean;
  readonly sideboard: number;
  readonly life: number;
}

const sixty = (name: string): FormatRules => ({ name, min: 60, max: null, copies: 4, commander: false, sideboard: 15, life: 20 });
const led = (name: string, size: number, life: number): FormatRules => ({ name, min: size, max: size, copies: 1, commander: true, sideboard: 0, life });

export const FORMATS: Readonly<Record<FormatId, FormatRules>> = {
  commander: led("Commander", 100, 40),
  brawl: led("Brawl", 100, 25),
  oathbreaker: led("Oathbreaker", 60, 20),
  paupercommander: led("Pauper Commander", 100, 30),
  standard: sixty("Standard"),
  pioneer: sixty("Pioneer"),
  modern: sixty("Modern"),
  legacy: sixty("Legacy"),
  vintage: sixty("Vintage"),
  pauper: sixty("Pauper"),
  casual: sixty("Casual"),
};

export interface DeckIssue {
  /** Only "error" blocks playing. */
  readonly severity: "error" | "warn";
  readonly code: "unresolved" | "loading" | "size" | "sideboard" | "copies" | "banned" | "not-legal" | "restricted" | "no-commander" | "too-many-commanders" | "bad-commander" | "bad-pair" | "color-identity";
  readonly message: string;
  readonly entryIds: readonly string[];
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** Copies one deck may hold, from the format and the card's own text. */
export function copyLimit(card: CardData, format: FormatId): number {
  if (isBasicLand(card)) return Infinity;
  const own = /A deck can have (any number of|up to (\w+)|only one) cards? named/.exec(card.faces[0]!.oracleText);
  if (own) return own[2] ? WORDS.indexOf(own[2]) : own[1] === "only one" ? 1 : Infinity;
  return FORMATS[format].copies;
}

function list(names: readonly string[]): string {
  const unique = [...new Set(names)];
  if (unique.length <= 3) return unique.join(", ");
  return `${unique.slice(0, 3).join(", ")} and ${unique.length - 3} more`;
}

const cards = (count: number) => `${count} card${count === 1 ? "" : "s"}`;

/** Everything about the deck that departs from its format, worded for the player. */
export function checkDeck(deck: Deck, lookup: CardLookup): DeckIssue[] {
  const rules = FORMATS[deck.format];
  const issues: DeckIssue[] = [];
  const add = (severity: DeckIssue["severity"], code: DeckIssue["code"], message: string, entries: readonly { id: string }[] = []) =>
    issues.push({ severity, code, message, entryIds: entries.map((entry) => entry.id) });

  if (deck.unresolved.length) add("error", "unresolved", `${deck.unresolved.length === 1 ? "1 line needs" : `${deck.unresolved.length} lines need`} a card before you can play.`, deck.unresolved);

  const played = deck.entries.filter((entry) => isPlayed(deck, entry));
  const side = deck.entries.filter((entry) => entry.board === "side");
  const known = [...played, ...side].flatMap((entry) => {
    const card = lookup(entry);
    return card ? [{ entry, card }] : [];
  });
  const loading = [...played, ...side].filter((entry) => !lookup(entry));
  if (loading.length) add("warn", "loading", `${cards(loading.length)} still loading, so checks are incomplete.`, loading);

  const size = deckSize(deck);
  if (size < rules.min) add("warn", "size", `${cards(rules.min - size)} short: ${size} of ${rules.min}.`);
  if (rules.max !== null && size > rules.max) add("warn", "size", `${cards(size - rules.max)} too many: ${size} of ${rules.max}.`);

  // A companion lives outside the deck, even where there is no sideboard.
  const extras = side.filter((entry) => !(rules.commander && entry.qty === 1 && lookup(entry)?.keywords.includes("Companion")));
  const sideSize = extras.reduce((sum, entry) => sum + entry.qty, 0);
  if (sideSize > rules.sideboard)
    add("warn", "sideboard", rules.sideboard ? `Sideboard has ${sideSize} cards. The limit is ${rules.sideboard}.` : `${rules.name} decks have no sideboard.`, extras);

  const groups = new Map<string, { card: CardData; entries: DeckEntry[]; qty: number }>();
  for (const { entry, card } of known) {
    const group = groups.get(card.oracleId) ?? { card, entries: [], qty: 0 };
    group.entries.push(entry);
    group.qty += entry.qty;
    groups.set(card.oracleId, group);
  }
  const report = (code: DeckIssue["code"], test: (group: { card: CardData; entries: DeckEntry[]; qty: number }) => boolean, message: (names: string) => string) => {
    const hits = [...groups.values()].filter(test);
    if (hits.length) add("warn", code, message(list(hits.map((hit) => hit.card.name))), hits.flatMap((hit) => hit.entries));
  };
  report("copies", ({ card, qty }) => qty > copyLimit(card, deck.format), (names) => `Too many copies: ${names}.`);
  if (deck.format !== "casual") {
    const status = (card: CardData): Legality | undefined => card.legalities[deck.format];
    // Pauper Commander's uncommon commander is outside its commons-only card pool.
    const exempt = (group: { entries: DeckEntry[] }) => deck.format === "paupercommander" && group.entries.every((entry) => entry.board === "commander");
    report("banned", ({ card }) => status(card) === "banned", (names) => `Banned in ${rules.name}: ${names}.`);
    report("not-legal", (group) => status(group.card) === "not_legal" && !exempt(group), (names) => `Not legal in ${rules.name}: ${names}.`);
    report("restricted", ({ card, qty }) => status(card) === "restricted" && qty > 1, (names) => `Restricted to one copy: ${names}.`);
  }

  if (rules.commander) {
    const leaders = known.filter(({ entry }) => entry.board === "commander");
    const leaderEntries = played.filter((entry) => entry.board === "commander");
    const count = leaderEntries.reduce((sum, entry) => sum + entry.qty, 0);
    if (count === 0) add("warn", "no-commander", "No commander chosen.");
    if (count > 2) add("warn", "too-many-commanders", `${count} commanders. The limit is 2.`, leaderEntries);
    const wrong = leaders.filter(({ card }) => !canBeCommander(card, deck.format));
    if (wrong.length) add("warn", "bad-commander", `Can't be a commander: ${list(wrong.map(({ card }) => card.name))}.`, wrong.map(({ entry }) => entry));
    else if (count === 2 && leaders.length === 2 && !canPair(leaders[0]!.card, leaders[1]!.card, deck.format))
      add("warn", "bad-pair", `${leaders[0]!.card.name} and ${leaders[1]!.card.name} can't be commanders together.`, leaderEntries);
    else if (count === 1 && leaders.length === 1 && /\bBackground\b/.test(leaders[0]!.card.faces[0]!.typeLine)) add("warn", "bad-pair", "A Background needs a commander that can choose it.", leaderEntries);
    if (leaders.length && leaders.length === leaderEntries.length) {
      const identity = new Set(leaders.flatMap(({ card }) => card.colorIdentity));
      const outside = known.filter(({ card }) => card.colorIdentity.some((color) => !identity.has(color)));
      if (outside.length) add("warn", "color-identity", `Outside your commander's colors: ${list(outside.map(({ card }) => card.name))}.`, outside.map(({ entry }) => entry));
    }
  }
  return issues;
}
