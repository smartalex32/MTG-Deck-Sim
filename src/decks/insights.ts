import { ROLE_TAGS, type CardCatalog, type CardRecord, type ManaColor, type RoleTag } from "./catalog.ts";
import type { DeckDraft } from "./import.ts";

/** Pure Deck insights math over the offline Fixture catalog (Seam A). No DOM, no randomness of its own. */

export const COLOR_ORDER: readonly ManaColor[] = ["W", "U", "B", "R", "G"];
export const COLOR_NAMES: Record<ManaColor, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };
export const CURVE_BUCKETS = 8; // 0..6 and 7+

/** One entry per physical card copy in the deck (commanders + mainboard). */
export interface DeckCopyEntry {
  readonly gameplayId: string;
  readonly name: string;
  readonly commander: boolean;
  readonly record: CardRecord | undefined;
  readonly isLand: boolean;
}

export function isLandRecord(record: CardRecord | undefined): boolean {
  return Boolean(record?.typeLine.toLowerCase().includes("land"));
}

export function expandDeckCopies(draft: DeckDraft, catalog: CardCatalog): readonly DeckCopyEntry[] {
  const entries: DeckCopyEntry[] = [];
  for (const card of draft.cards) {
    if (!card.commander && card.section !== "mainboard") continue;
    const record = catalog.getByGameplayId(card.gameplayId);
    for (let i = 0; i < card.copies.length; i += 1) {
      entries.push({ gameplayId: card.gameplayId, name: card.name, commander: card.commander, record, isLand: isLandRecord(record) });
    }
  }
  return entries;
}

/* Curve */

export interface CurveInsight {
  /** Non-land card counts for mana value 0..6 and 7+. */
  readonly buckets: readonly number[];
  readonly counted: number;
  readonly average: number | null;
  /** Non-land cards with no mana metadata (never silently dropped). */
  readonly unknown: number;
  readonly unknownNames: readonly string[];
}

export function computeCurve(entries: readonly DeckCopyEntry[]): CurveInsight {
  const buckets = Array<number>(CURVE_BUCKETS).fill(0);
  let total = 0;
  let counted = 0;
  const unknownNames = new Set<string>();
  let unknown = 0;
  for (const entry of entries) {
    if (entry.isLand) continue;
    const mana = entry.record?.mana;
    if (!mana) {
      unknown += 1;
      unknownNames.add(entry.name);
      continue;
    }
    buckets[Math.min(Math.max(Math.trunc(mana.manaValue), 0), CURVE_BUCKETS - 1)]! += 1;
    total += mana.manaValue;
    counted += 1;
  }
  return { buckets, counted, average: counted ? total / counted : null, unknown, unknownNames: [...unknownNames] };
}

/* Pips vs sources */

export interface ColorBalance {
  readonly color: ManaColor;
  readonly pips: number;
  readonly sources: number;
  readonly thin: boolean;
}

export interface PipsInsight {
  readonly colors: readonly ColorBalance[];
  /** Colors with pips and fewer sources than pips. */
  readonly notes: readonly string[];
  readonly unknown: number;
}

export function pipsInSymbols(symbols: readonly string[]): Partial<Record<ManaColor, number>> {
  const counts: Partial<Record<ManaColor, number>> = {};
  for (const symbol of symbols) {
    for (const part of symbol.toUpperCase().split("/")) {
      if ((COLOR_ORDER as readonly string[]).includes(part)) counts[part as ManaColor] = (counts[part as ManaColor] ?? 0) + 1;
    }
  }
  return counts;
}

export function computePips(entries: readonly DeckCopyEntry[]): PipsInsight {
  const pips: Record<ManaColor, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const sources: Record<ManaColor, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  let unknown = 0;
  for (const entry of entries) {
    const mana = entry.record?.mana;
    if (!mana) {
      if (!entry.isLand) unknown += 1;
      continue;
    }
    for (const [color, n] of Object.entries(pipsInSymbols(mana.manaSymbols))) pips[color as ManaColor] += n!;
    // Commanders sit in the command zone, so they are not counted as mana sources.
    if (!entry.commander) for (const color of mana.producedColors) sources[color] += 1;
  }
  const colors = COLOR_ORDER.filter((c) => pips[c] > 0 || sources[c] > 0).map((color) => ({
    color,
    pips: pips[color],
    sources: sources[color],
    thin: pips[color] > 0 && sources[color] < pips[color],
  }));
  const notes = colors
    .filter((c) => c.thin)
    .map((c) => `${COLOR_NAMES[c.color]} is thin: ${c.sources} source${c.sources === 1 ? "" : "s"} for ${c.pips} pip${c.pips === 1 ? "" : "s"}.`);
  return { colors, notes, unknown };
}

/* Roles */

export interface RolesInsight {
  readonly counts: Readonly<Record<RoleTag, number>>;
  /** Non-land cards with no curated role metadata. */
  readonly unknown: number;
  readonly unknownNames: readonly string[];
  /** Non-land cards curated with no role at all. */
  readonly untagged: number;
  /** Non-land cards counted in more than one role. */
  readonly multiRole: number;
  /** Sum of all bar segments (role counts + Unknown); can exceed card count because of multi-role cards. */
  readonly segmentTotal: number;
}

export function computeRoles(entries: readonly DeckCopyEntry[]): RolesInsight {
  const counts = Object.fromEntries(ROLE_TAGS.map((tag) => [tag, 0])) as Record<RoleTag, number>;
  let unknown = 0;
  let untagged = 0;
  let multiRole = 0;
  const unknownNames = new Set<string>();
  for (const entry of entries) {
    if (entry.isLand) continue;
    const roles = entry.record?.roles;
    if (!roles) {
      unknown += 1;
      unknownNames.add(entry.name);
      continue;
    }
    if (roles.length === 0) untagged += 1;
    if (roles.length > 1) multiRole += 1;
    for (const role of new Set(roles)) counts[role] += 1;
  }
  const segmentTotal = ROLE_TAGS.reduce((sum, tag) => sum + counts[tag], unknown);
  return { counts, unknown, unknownNames: [...unknownNames], untagged, multiRole, segmentTotal };
}

export interface DeckInsights {
  readonly curve: CurveInsight;
  readonly pips: PipsInsight;
  readonly roles: RolesInsight;
  readonly landCount: number;
  readonly nonLandCount: number;
}

export function computeDeckInsights(draft: DeckDraft, catalog: CardCatalog): DeckInsights {
  const entries = expandDeckCopies(draft, catalog);
  const landCount = entries.filter((e) => e.isLand).length;
  return {
    curve: computeCurve(entries),
    pips: computePips(entries),
    roles: computeRoles(entries),
    landCount,
    nonLandCount: entries.length - landCount,
  };
}

/* Goldfish */

export type RandomSource = () => number;

/** Small deterministic PRNG (mulberry32) for seeded Goldfish draws and tests. */
export function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GoldfishCard {
  readonly gameplayId: string;
  readonly name: string;
  readonly isLand: boolean;
}

export interface GoldfishHand {
  readonly cards: readonly GoldfishCard[];
  readonly lands: number;
  readonly nonLands: number;
  readonly librarySize: number;
}

/** Draws without replacement from the library (commanders stay in the command zone). Nothing is recorded. */
export function drawGoldfishHand(draft: DeckDraft, catalog: CardCatalog, random: RandomSource, size = 7): GoldfishHand {
  const library: GoldfishCard[] = expandDeckCopies(draft, catalog)
    .filter((entry) => !entry.commander)
    .map(({ gameplayId, name, isLand }) => ({ gameplayId, name, isLand }));
  const n = Math.min(size, library.length);
  for (let i = 0; i < n; i += 1) {
    const j = i + Math.min(Math.floor(random() * (library.length - i)), library.length - i - 1);
    [library[i], library[j]] = [library[j]!, library[i]!];
  }
  const cards = library.slice(0, n);
  const lands = cards.filter((c) => c.isLand).length;
  return { cards, lands, nonLands: cards.length - lands, librarySize: library.length };
}
