import { COLORS, type CardData, type Color, type ManaKind, type RelatedToken } from "../cards/types.ts";
import { PRIMARY_TYPES, ROLES, isLand, primaryType, rolesOf, type PrimaryType, type Role } from "../cards/classify.ts";
import { pips } from "../cards/mana.ts";
import { FORMATS } from "./formats.ts";
import { isPlayed, isPriced } from "./model.ts";
import { atLeast, cardsSeen, oddsByTurn, type OddsRow } from "./odds.ts";
import type { CardLookup, Deck, DeckEntry } from "./types.ts";

export type CurveColor = Color | "multi" | "colorless";

export interface CurveBucket {
  /** 7 means 7 or more. */
  readonly manaValue: number;
  readonly permanents: number;
  readonly spells: number;
  readonly byColor: Readonly<Record<CurveColor, number>>;
}

export interface ColorBalance {
  readonly color: ManaKind;
  readonly pips: number;
  /** Share of all colored pips, 0..1. */
  readonly pipShare: number;
  readonly sources: number;
  readonly landSources: number;
  /** Chance to have at least one land that makes this color by turn 1..10. Creatures and rocks need mana first. */
  readonly byTurn: readonly OddsRow[];
}

export interface DeckStats {
  readonly cards: number;
  /** Cards still loading, left out of the numbers below. */
  readonly missing: number;
  readonly curve: readonly CurveBucket[];
  readonly averageManaValue: number;
  readonly averageWithLands: number;
  readonly types: readonly { readonly type: PrimaryType; readonly count: number }[];
  readonly roles: readonly { readonly role: Role; readonly count: number; readonly target: number | null }[];
  readonly colors: readonly ColorBalance[];
  readonly lands: number;
  readonly suggestedLands: number;
  /** Chance of at least `lands` lands by turn 1..10, for 1 to 7 lands. */
  readonly landOdds: readonly { readonly lands: number; readonly byTurn: readonly OddsRow[] }[];
  /** Chance of 2 to 4 lands in the first seven cards. */
  readonly goodOpeningHand: number;
  readonly price: { readonly usd: number; readonly eur: number; /** Cards with no price in that currency. */ readonly unpricedUsd: number; readonly unpricedEur: number };
  readonly tokens: readonly (RelatedToken & { readonly from: readonly string[] })[];
}

/** Common starting points for a 100-card commander deck. */
export const ROLE_TARGETS: Readonly<Partial<Record<Role, number>>> = { Ramp: 10, "Card draw": 10, Removal: 8, "Board wipe": 3 };

const share = (part: number, whole: number) => (whole ? part / whole : 0);

const LAND_TYPES: readonly (readonly [RegExp, ManaKind])[] = [[/\bplains\b/i, "W"], [/\bisland\b/i, "U"], [/\bswamp\b/i, "B"], [/\bmountain\b/i, "R"], [/\bforest\b/i, "G"]];

/** Mana the card makes. A land that fetches another counts as every color it can fetch. `identity` limits cards like Command Tower. */
function manaOf(card: CardData, identity: ReadonlySet<ManaKind> | null): readonly ManaKind[] {
  const fetched = isLand(card) ? (/search your library for ([^.]*)/i.exec(card.faces[0]!.oracleText)?.[1] ?? "") : "";
  const types = LAND_TYPES.filter(([pattern]) => pattern.test(fetched)).map(([, color]) => color);
  const tied = identity !== null && card.faces.some((face) => /commander's color identity/i.test(face.oracleText));
  return [...(tied ? card.producedMana.filter((color) => identity.has(color)) : card.producedMana), ...(types.length ? types : /\bbasic land\b/i.test(fetched) ? COLORS : [])];
}

/** Roles from the card's text, plus any role the player gave it as a category. */
export function entryRoles(entry: Pick<DeckEntry, "categories">, card: CardData): Role[] {
  const own = entry.categories.map((name) => name.toLowerCase());
  const guessed = rolesOf(card);
  return ROLES.filter((role) => guessed.includes(role) || own.includes(role.toLowerCase()));
}

export function deckStats(deck: Deck, lookup: CardLookup): DeckStats {
  const played = deck.entries.filter((entry) => isPlayed(deck, entry));
  const known = played.flatMap((entry) => {
    const card = lookup(entry);
    return card ? [{ entry, card, qty: entry.qty }] : [];
  });
  type Item = (typeof known)[number];
  const sum = (items: readonly Item[], value: (item: Item) => number = () => 1) => items.reduce((total, item) => total + item.qty * value(item), 0);
  const cards = played.reduce((total, entry) => total + entry.qty, 0);
  const spells = known.filter(({ card }) => !isLand(card));
  const library = known.filter(({ entry }) => entry.board === "main");
  const librarySize = sum(library);
  const landCards = library.filter(({ card }) => isLand(card));
  const lands = sum(landCards);

  const colorOf = (card: CardData): CurveColor => (card.colors.length > 1 ? "multi" : (card.colors[0] ?? "colorless"));
  const curve = Array.from({ length: 8 }, (_, manaValue): CurveBucket => {
    const here = spells.filter(({ card }) => Math.min(7, Math.floor(card.cmc)) === manaValue);
    const instantly = here.filter(({ card }) => /^(Instant|Sorcery)$/.test(primaryType(card)));
    const byColor = Object.fromEntries([...COLORS, "multi", "colorless"].map((color) => [color, sum(here.filter(({ card }) => colorOf(card) === color))]));
    return { manaValue, permanents: sum(here) - sum(instantly), spells: sum(instantly), byColor: byColor as Record<CurveColor, number> };
  });
  const averageManaValue = share(sum(spells, ({ card }) => card.cmc), sum(spells));

  // A back side you can't cast from hand (transform) is not a cost.
  const costs = ({ card }: Item) => (/^(transform|flip|meld)$/.test(card.layout) ? card.faces.slice(0, 1) : card.faces).map((face) => pips(face.manaCost));
  const kinds: readonly ManaKind[] = [...COLORS, "C"];
  const pipCount = Object.fromEntries(kinds.map((kind) => [kind, sum(known, (item) => costs(item).reduce((total, cost) => total + cost[kind], 0))])) as Record<ManaKind, number>;
  const allPips = kinds.reduce((total, kind) => total + pipCount[kind], 0);
  const identity = new Set<ManaKind>(known.flatMap(({ card }) => card.colorIdentity));
  const leaders = known.filter(({ entry }) => entry.board === "commander");
  const led = leaders.length ? new Set<ManaKind>(leaders.flatMap(({ card }) => card.colorIdentity)) : null;
  const colors = kinds.flatMap((color): ColorBalance[] => {
    const makes = library.filter(({ card }) => manaOf(card, led).includes(color));
    const sources = sum(makes);
    const landSources = sum(makes.filter(({ card }) => isLand(card)));
    if (!pipCount[color] && !(sources && identity.has(color))) return [];
    return [{ color, pips: pipCount[color], pipShare: share(pipCount[color], allPips), sources, landSources, byTurn: oddsByTurn(librarySize, landSources, () => 1) }];
  });

  const cheapHelp = sum(spells.filter(({ entry, card }) => card.cmc <= 2 && entryRoles(entry, card).some((role) => role === "Ramp" || role === "Card draw")));
  // Frank Karsten's land count formulas for 99-card and 60-card decks.
  const { commander, min } = FORMATS[deck.format];
  const suggestion = commander && min === 100 ? 31.42 + 3.13 * averageManaValue - 0.28 * cheapHelp : (Math.max(min, cards) / 60) * (19.59 + 1.9 * averageManaValue - 0.28 * cheapHelp);

  const priced = deck.entries.filter((entry) => isPriced(deck, entry));
  const price = { usd: 0, eur: 0, unpricedUsd: 0, unpricedEur: 0 };
  for (const entry of priced) {
    const prices = lookup(entry)?.prices;
    const usd = entry.foil ? (prices?.usdFoil ?? prices?.usd) : (prices?.usd ?? prices?.usdFoil);
    if (usd == null) price.unpricedUsd += entry.qty;
    else price.usd += usd * entry.qty;
    if (prices?.eur == null) price.unpricedEur += entry.qty;
    else price.eur += prices.eur * entry.qty;
  }

  const tokens = new Map<string, RelatedToken & { from: string[] }>();
  for (const { card } of known) {
    for (const token of card.tokens) {
      const key = `${token.name}|${token.typeLine}`;
      const seen = tokens.get(key) ?? { ...token, from: [] };
      if (!seen.from.includes(card.name)) seen.from.push(card.name);
      tokens.set(key, seen);
    }
  }

  const targetFor = (role: Role) =>
    deck.categories.find((category) => category.name.toLowerCase() === role.toLowerCase())?.target ?? (commander && min === 100 ? (ROLE_TARGETS[role] ?? null) : null);

  return {
    cards,
    missing: cards - sum(known),
    curve,
    averageManaValue,
    averageWithLands: share(sum(known, ({ card }) => card.cmc), sum(known)),
    types: PRIMARY_TYPES.map((type) => ({ type, count: sum(known.filter(({ card }) => primaryType(card) === type)) })).filter(({ count }) => count > 0),
    roles: ROLES.map((role) => ({ role, count: sum(known.filter(({ entry, card }) => entryRoles(entry, card).includes(role))), target: targetFor(role) })).filter(({ count, target }) => count > 0 || target !== null),
    colors,
    lands,
    suggestedLands: spells.length ? Math.round(suggestion) : 0,
    landOdds: Array.from({ length: 7 }, (_, i) => ({ lands: i + 1, byTurn: oddsByTurn(librarySize, lands, () => i + 1) })),
    goodOpeningHand: librarySize ? atLeast(2, librarySize, lands, 7) - atLeast(5, librarySize, lands, 7) : 0,
    price,
    tokens: [...tokens.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export { atLeast, cardsSeen };
