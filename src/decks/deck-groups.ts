// Archidekt-style grouping for the deck editor: commanders first, the main deck split
// by card type, mana value, or role, then sideboard and maybeboard. Pure and testable.

import type { CardCatalog, CardRecord } from "./catalog.ts";
import type { DeckDraft, DeckDraftCard, DeckSection } from "./import.ts";

export type GroupMode = "type" | "mana" | "role";

export interface DeckCardGroup {
  readonly key: string;
  readonly label: string;
  /** Copies in the group (sum of quantities). */
  readonly count: number;
  readonly cards: readonly DeckDraftCard[];
}

/** Precedence when a type line has several types ("Artifact Creature" → Creature). */
const TYPE_ORDER = ["Creature", "Planeswalker", "Battle", "Land", "Instant", "Sorcery", "Artifact", "Enchantment"] as const;
const TYPE_LABELS: Readonly<Record<(typeof TYPE_ORDER)[number] | "Other", string>> = {
  Creature: "Creatures",
  Planeswalker: "Planeswalkers",
  Battle: "Battles",
  Land: "Lands",
  Instant: "Instants",
  Sorcery: "Sorceries",
  Artifact: "Artifacts",
  Enchantment: "Enchantments",
  Other: "Other",
};
const ROLE_ORDER = ["Ramp", "Card draw", "Interaction", "Tutor", "Win con"] as const;

/** Primary card type from the front face, or "Other" when the card is not in the catalog. */
export function primaryType(record: CardRecord | undefined): (typeof TYPE_ORDER)[number] | "Other" {
  if (!record) return "Other";
  const front = record.typeLine.split(" // ")[0];
  return TYPE_ORDER.find((type) => new RegExp(`\\b${type}\\b`).test(front)) ?? "Other";
}

function isLand(record: CardRecord | undefined): boolean {
  return primaryType(record) === "Land";
}

function groupKeyFor(record: CardRecord | undefined, mode: GroupMode): { key: string; label: string; order: number } {
  if (mode === "type") {
    const type = primaryType(record);
    const order = type === "Other" ? TYPE_ORDER.length : TYPE_ORDER.indexOf(type);
    return { key: `type-${type}`, label: TYPE_LABELS[type], order };
  }
  if (mode === "mana") {
    if (isLand(record)) return { key: "mana-land", label: "Lands", order: 100 };
    if (!record?.mana) return { key: "mana-unknown", label: "Unknown cost", order: 101 };
    const value = Math.min(7, Math.floor(record.mana.manaValue));
    return { key: `mana-${value}`, label: value === 7 ? "7+ mana" : `${value} mana`, order: value };
  }
  if (isLand(record)) return { key: "role-land", label: "Lands", order: 50 };
  const role = ROLE_ORDER.find((candidate) => record?.roles?.includes(candidate));
  if (role) return { key: `role-${role}`, label: role, order: ROLE_ORDER.indexOf(role) };
  return { key: "role-none", label: record?.roles ? "No role" : "Untagged", order: 60 };
}

const SECTION_GROUPS: ReadonlyArray<readonly [DeckSection, string]> = [
  ["sideboard", "Sideboard"],
  ["maybeboard", "Maybeboard"],
];

function sortCards(cards: DeckDraftCard[], catalog: CardCatalog, mode: GroupMode): DeckDraftCard[] {
  const manaValue = (card: DeckDraftCard) => catalog.getByGameplayId(card.gameplayId)?.mana?.manaValue ?? 99;
  return cards.sort((a, b) => (mode === "mana" ? 0 : manaValue(a) - manaValue(b)) || a.name.localeCompare(b.name));
}

function copies(cards: readonly DeckDraftCard[]): number {
  return cards.reduce((sum, card) => sum + card.copies.length, 0);
}

/** Groups a draft's cards for the editor. Empty groups are left out. */
export function groupDraftCards(draft: DeckDraft, catalog: CardCatalog, mode: GroupMode): readonly DeckCardGroup[] {
  const groups: DeckCardGroup[] = [];
  const commanders = draft.cards.filter((card) => card.commander || card.section === "commander");
  if (commanders.length > 0) {
    groups.push({ key: "commander", label: commanders.length === 1 ? "Commander" : "Commanders", count: copies(commanders), cards: sortCards([...commanders], catalog, "type") });
  }

  const main = new Map<string, { label: string; order: number; cards: DeckDraftCard[] }>();
  for (const card of draft.cards) {
    if (card.commander || card.section !== "mainboard") continue;
    const { key, label, order } = groupKeyFor(catalog.getByGameplayId(card.gameplayId), mode);
    const bucket = main.get(key) ?? { label, order, cards: [] };
    bucket.cards.push(card);
    main.set(key, bucket);
  }
  for (const [key, bucket] of [...main.entries()].sort((a, b) => a[1].order - b[1].order)) {
    groups.push({ key, label: bucket.label, count: copies(bucket.cards), cards: sortCards(bucket.cards, catalog, mode) });
  }

  for (const [section, label] of SECTION_GROUPS) {
    const cards = draft.cards.filter((card) => !card.commander && card.section === section);
    if (cards.length > 0) groups.push({ key: section, label, count: copies(cards), cards: sortCards(cards, catalog, mode) });
  }
  return groups;
}

/**
 * Moves one card row to another section (commander, mainboard, sideboard, maybeboard),
 * merging copies when that section already holds the card.
 */
export function moveDraftCard(
  draft: DeckDraft,
  gameplayId: string,
  section: DeckSection,
  commander: boolean,
  toSection: DeckSection,
  now = new Date().toISOString(),
): DeckDraft {
  const toCommander = toSection === "commander";
  const source = draft.cards.find((card) => card.gameplayId === gameplayId && card.section === section && card.commander === commander);
  if (!source || (toCommander === commander && toSection === section)) return draft;
  const moved: DeckDraftCard = { ...source, section: toSection, commander: toCommander };
  const cards: DeckDraftCard[] = [];
  let merged = false;
  for (const card of draft.cards) {
    if (card === source) continue;
    if (card.gameplayId === gameplayId && card.section === toSection && card.commander === toCommander) {
      cards.push({ ...card, copies: [...card.copies, ...moved.copies] });
      merged = true;
    } else {
      cards.push(card);
    }
  }
  if (!merged) cards.push(moved);
  return { ...draft, updatedAt: now, cards };
}
